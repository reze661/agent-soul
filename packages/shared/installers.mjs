// Unified Harness integration generator & safe JSON installer for agent-soul.
// Supports: dsh, claude-code, codex, cursor, opencode, mcp.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { REPO_ROOT } from './config.mjs'

export const SUPPORTED_TARGETS = ['dsh', 'claude-code', 'codex', 'cursor', 'opencode', 'mcp']

export function buildMcpEntry(cfg) {
  const binPath = resolve(REPO_ROOT, 'bin/agent-soul.mjs').replace(/\\/g, '/')
  const memUrl = `http://127.0.0.1:${cfg.ports?.memoryd || 8731}`
  return {
    command: 'node',
    args: ['--no-warnings', binPath, 'mcp'],
    env: { SOUL_MEMORYD_URL: memUrl },
  }
}

export function buildIntegrations(cfg) {
  const mcpEntry = buildMcpEntry(cfg)
  const memUrl = `http://127.0.0.1:${cfg.ports?.memoryd || 8731}`
  const guardUrl = `http://127.0.0.1:${cfg.ports?.guardProxy || 8791}`
  const dshDir = resolve(REPO_ROOT, 'packages/adapter-dsh').replace(/\\/g, '/')
  const binPath = resolve(REPO_ROOT, 'bin/agent-soul.mjs').replace(/\\/g, '/')
  const home = homedir()

  return [
    {
      id: 'dsh',
      name: 'DSH (DeepSeek Harness)',
      mode: '原生插件（含设置页可视化面板 + 自动注入 + 4 个工具）',
      recommended: true,
      configPath: join(home, '.dsh', 'profiles', 'desktop'),
      command: `dsh plugin --profile desktop add "${dshDir}"`,
      snippet: JSON.stringify({
        env: {
          SOUL_MEMORYD_URL: memUrl,
          SOUL_GUARD_URL: guardUrl,
          SOUL_DSH_PRESET: 'default',
        },
        pluginPath: dshDir,
        cordisPatch: [
          {
            insert: [
              { id: 'agent-soul', name: 'agent-soul-memory-adapter' },
            ],
          },
        ],
      }, null, 2),
      note: '安装并重启 DSH 后，在 DSH「设置 → Agent Soul」中即可直接打开原生中文控制台。无需安装 dsh-fish-soul。',
      autoWriteSupported: false,
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      mode: '标准 MCP（6 个工具）',
      recommended: false,
      configPath: join(home, '.claude.json'),
      command: `node --no-warnings "${binPath}" install claude-code --write`,
      snippet: JSON.stringify({ mcpServers: { 'agent-soul': mcpEntry } }, null, 2),
      note: '也可复制到项目根目录的 .mcp.json 中实现单项目启用。',
      autoWriteSupported: true,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      mode: '标准 MCP（6 个工具）',
      recommended: false,
      configPath: join(home, '.cursor', 'mcp.json'),
      command: `node --no-warnings "${binPath}" install cursor --write`,
      snippet: JSON.stringify({ mcpServers: { 'agent-soul': mcpEntry } }, null, 2),
      note: '重启 Cursor 或刷新 MCP Settings 即可看到 agent-soul 工具列表。',
      autoWriteSupported: true,
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      mode: '标准 MCP（TOML 配置）',
      recommended: false,
      configPath: join(home, '.codex', 'config.toml'),
      command: `node --no-warnings "${binPath}" install codex --dry-run`,
      snippet: [
        '[mcp_servers.agent-soul]',
        'command = "node"',
        `args = ["--no-warnings", "${binPath}", "mcp"]`,
        '',
        '[mcp_servers.agent-soul.env]',
        `SOUL_MEMORYD_URL = "${memUrl}"`,
      ].join('\n'),
      note: '将上面两段追加到 ~/.codex/config.toml 即可（不覆盖你已有的其他配置）。',
      autoWriteSupported: false,
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      mode: '标准 MCP（opencode.json）',
      recommended: false,
      configPath: join(process.cwd(), 'opencode.json'),
      command: `node --no-warnings "${binPath}" install opencode --write`,
      snippet: JSON.stringify({
        mcp: {
          'agent-soul': {
            type: 'local',
            command: ['node', '--no-warnings', binPath, 'mcp'],
            environment: { SOUL_MEMORYD_URL: memUrl },
            enabled: true,
          },
        },
      }, null, 2),
      note: '写入当前工作目录的 opencode.json（自动合并，不覆盖已有配置）。',
      autoWriteSupported: true,
    },
    {
      id: 'mcp',
      name: '通用 MCP 客户端',
      mode: 'stdio JSON-RPC 2.0 (2025-11-25)',
      recommended: false,
      configPath: null,
      command: `node --no-warnings "${binPath}" mcp`,
      snippet: JSON.stringify({ mcpServers: { 'agent-soul': mcpEntry } }, null, 2),
      note: '适用于 Cherry Studio、Claude Desktop、Windsurf、Cline 等任意支持 stdio MCP 的宿主。',
      autoWriteSupported: false,
    },
  ]
}

export function installTarget(target, cfg, { write = false, configPathOverride = null } = {}) {
  const list = buildIntegrations(cfg)
  const item = list.find((x) => x.id === target)
  if (!item) return { ok: false, error: `unknown_target:${target}`, supported: SUPPORTED_TARGETS }
  if (!write || !item.autoWriteSupported) {
    return { ok: true, mode: 'dry-run', target: item.id, configPath: configPathOverride || item.configPath, snippet: item.snippet, command: item.command, note: item.note }
  }

  const dest = resolve(configPathOverride || item.configPath)
  mkdirSync(dirname(dest), { recursive: true })
  let current = {}
  let backupPath = null
  if (existsSync(dest)) {
    const raw = readFileSync(dest, 'utf8').replace(/^\uFEFF/, '').trim()
    current = raw ? JSON.parse(raw) : {}
    backupPath = `${dest}.bak-${Date.now()}`
    copyFileSync(dest, backupPath)
  }

  if (item.id === 'opencode') {
    const patch = JSON.parse(item.snippet)
    current.mcp = { ...(current.mcp || {}), ...patch.mcp }
  } else {
    const patch = JSON.parse(item.snippet)
    current.mcpServers = { ...(current.mcpServers || {}), ...patch.mcpServers }
  }

  writeFileSync(dest, JSON.stringify(current, null, 2) + '\n', 'utf8')
  return { ok: true, mode: 'written', target: item.id, configPath: dest, backupPath }
}
