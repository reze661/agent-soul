// Native DSH Settings Panel for agent-soul (zero-build __ModuleLoader__ bundle).
// Registers slot `settings.section` -> "Agent Soul", talking same-origin to /api/agent-soul/*.
// Adapts automatically to DSH light/dark themes using inherit colors and subtle translucent borders.

window.__ModuleLoader__.load({
  id: 'agent-soul-memory-adapter',
  factory: function (require) {
    var module = { exports: {} }
    var React = require('react')
    var h = React.createElement
    var Component = React.Component
    var useEffect = React.useEffect
    var useState = React.useState
    var useCallback = React.useCallback

    var API = '/api/agent-soul'

    function readJson(res) {
      return res.text().then(function (txt) {
        var data = null
        try { data = txt ? JSON.parse(txt) : null } catch (e) { data = null }
        if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status))
        return data
      })
    }
    function apiGet(path) { return fetch(API + path, { cache: 'no-store' }).then(readJson) }
    function apiPost(path, body) {
      return fetch(API + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      }).then(readJson)
    }

    var CSS = [
      '.as-root{display:flex;flex-direction:column;gap:12px;padding:4px 2px 24px;font-size:13px;min-width:0}',
      '.as-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid rgba(127,127,127,.24);padding-bottom:8px}',
      '.as-tab{padding:6px 12px;border-radius:8px;border:1px solid rgba(127,127,127,.26);background:transparent;color:inherit;font:inherit;cursor:pointer;opacity:.78}',
      '.as-tab:hover{opacity:1;background:rgba(127,127,127,.1)}',
      '.as-tab.active{opacity:1;font-weight:600;border-color:rgba(88,166,255,.7);background:rgba(88,166,255,.15)}',
      '.as-grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}',
      '.as-grid2{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}',
      '.as-card{border:1px solid rgba(127,127,127,.24);border-radius:10px;padding:12px;background:rgba(127,127,127,.04);display:flex;flex-direction:column;gap:8px}',
      '.as-h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:600}',
      '.as-big{font-size:22px;font-weight:700}',
      '.as-sub{font-size:12px;opacity:.68}',
      '.as-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '.as-input,.as-area,.as-sel{flex:1;min-width:0;padding:7px 9px;border-radius:8px;border:1px solid rgba(127,127,127,.32);background:transparent;color:inherit;font:inherit;outline:none}',
      '.as-area{width:100%;min-height:68px;resize:vertical;line-height:1.45}',
      '.as-btn{padding:6px 11px;border-radius:8px;border:1px solid rgba(127,127,127,.34);background:transparent;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}',
      '.as-btn:hover{background:rgba(127,127,127,.12)}',
      '.as-btn.pri{border-color:rgba(88,166,255,.75);background:rgba(88,166,255,.16);font-weight:600}',
      '.as-btn.dng{border-color:rgba(248,81,73,.55);color:rgba(248,110,100,.95)}',
      '.as-badge{font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid rgba(127,127,127,.3);opacity:.9}',
      '.as-badge.ok{border-color:rgba(63,185,80,.5);background:rgba(63,185,80,.14)}',
      '.as-badge.bad{border-color:rgba(248,81,73,.5);background:rgba(248,81,73,.14)}',
      '.as-bar{height:7px;border-radius:999px;background:rgba(127,127,127,.18);overflow:hidden}',
      '.as-bar>i{display:block;height:100%;background:rgba(88,166,255,.85)}',
      '.as-pre{margin:0;padding:9px;border-radius:8px;background:rgba(127,127,127,.08);font-size:11px;white-space:pre-wrap;word-break:break-word;max-height:200px;overflow:auto}',
      '.as-item{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:8px 0;border-bottom:1px solid rgba(127,127,127,.16)}',
      '.as-item:last-child{border-bottom:none}',
      '.as-note{padding:8px 10px;border-radius:8px;border:1px solid rgba(88,166,255,.35);background:rgba(88,166,255,.1);font-size:12px}',
      '.as-note.err{border-color:rgba(248,81,73,.45);background:rgba(248,81,73,.1)}',
    ].join('\n')

    function Section() {
      var _tab = useState('overview'), tab = _tab[0], setTab = _tab[1]
      var _msg = useState(null), msg = _msg[0], setMsg = _msg[1]
      var _status = useState(null), status = _status[0], setStatus = _status[1]
      var _mems = useState([]), mems = _mems[0], setMems = _mems[1]
      var _memQ = useState(''), memQ = _memQ[0], setMemQ = _memQ[1]
      var _newMem = useState(''), newMem = _newMem[0], setNewMem = _newMem[1]
      var _newVis = useState('normal'), newVis = _newVis[0], setNewVis = _newVis[1]
      var _core = useState([]), core = _core[0], setCore = _core[1]
      var _coreDraft = useState({}), coreDraft = _coreDraft[0], setCoreDraft = _coreDraft[1]
      var _coreReason = useState({}), coreReason = _coreReason[0], setCoreReason = _coreReason[1]
      var _loops = useState([]), loops = _loops[0], setLoops = _loops[1]
      var _loopTxt = useState(''), loopTxt = _loopTxt[0], setLoopTxt = _loopTxt[1]
      var _p2Stats = useState(null), p2Stats = _p2Stats[0], setP2Stats = _p2Stats[1]
      var _p2Q = useState(''), p2Q = _p2Q[0], setP2Q = _p2Q[1]
      var _p2Out = useState(null), p2Out = _p2Out[0], setP2Out = _p2Out[1]
      var _p2Jsonl = useState(''), p2Jsonl = _p2Jsonl[0], setP2Jsonl = _p2Jsonl[1]
      var _ints = useState([]), ints = _ints[0], setInts = _ints[1]
      var _baks = useState([]), baks = _baks[0], setBaks = _baks[1]
      var _probe = useState(null), probe = _probe[0], setProbe = _probe[1]

      var flash = function (text, err) { setMsg({ text: text, err: Boolean(err) }) }

      var loadStatus = useCallback(function () {
        return apiGet('/status').then(setStatus).catch(function (e) { flash('读取状态失败：' + e.message, true) })
      }, [])
      var loadMems = useCallback(function (q) {
        return apiGet('/memories?limit=60&q=' + encodeURIComponent(q !== undefined ? q : memQ))
          .then(function (r) { setMems(r.items || []) }).catch(function (e) { flash(e.message, true) })
      }, [memQ])
      var loadCore = useCallback(function () {
        return apiGet('/core').then(function (r) {
          var list = r.blocks || []
          setCore(list)
          var d = {}
          list.forEach(function (b) { d[b.id] = b.content })
          setCoreDraft(d)
        }).catch(function (e) { flash(e.message, true) })
      }, [])
      var loadLoops = useCallback(function () {
        return apiGet('/open_loops?status=open').then(function (r) { setLoops(r.items || []) }).catch(function () {})
      }, [])
      var loadP2 = useCallback(function () {
        return apiGet('/p2/stats').then(setP2Stats).catch(function (e) { flash(e.message, true) })
      }, [])
      var loadInts = useCallback(function () {
        return apiGet('/integrations').then(function (r) { setInts(r.items || []) }).catch(function () {})
      }, [])
      var loadBaks = useCallback(function () {
        return apiGet('/backups').then(function (r) { setBaks(r.items || []) }).catch(function () {})
      }, [])

      useEffect(function () { loadStatus() }, [loadStatus])
      useEffect(function () {
        if (tab === 'memories') loadMems()
        if (tab === 'core') loadCore()
        if (tab === 'state') { loadStatus(); loadLoops() }
        if (tab === 'p2') loadP2()
        if (tab === 'more') { loadInts(); loadBaks() }
      }, [tab])

      var tabs = [
        ['overview', '总览'],
        ['memories', '记忆'],
        ['core', '人格'],
        ['state', '状态与心境'],
        ['p2', 'P2 语料'],
        ['more', '接入与备份'],
      ]

      var body = null
      if (tab === 'overview') {
        var mdOk = Boolean(status && status.memoryd && status.memoryd.ok)
        var stopped = Boolean(status && status.stop && status.stop.stopped)
        var used = (status && status.budget && status.budget.used) || 0
        var cap = Math.max(1, (status && status.budget && status.budget.cap) || 1)
        var pct = Math.min(100, Math.round(used / cap * 100))
        body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'as-grid' },
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, 'core-memoryd'), h('div', { className: 'as-big' }, mdOk ? '在线' : '离线'), h('div', { className: 'as-sub' }, (status && status.memorydUrl) || '')),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, '长期记忆'), h('div', { className: 'as-big' }, String((status && status.stats && status.stats.memories) || 0)), h('div', { className: 'as-sub' }, '生效中条目')),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, 'Open Loops'), h('div', { className: 'as-big' }, String((status && status.stats && status.stats.mind && status.stats.mind.openLoops) || 0)), h('div', { className: 'as-sub' }, '未完结惦记')),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, '急停 STOP'), h('div', { className: 'as-big' }, stopped ? '已急停' : '正常'), h('div', { className: 'as-sub' }, stopped ? '需手动删除 STOP 文件' : '放行中')),
          ),
          h('div', { className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, '今日 Token 预算'), h('span', { className: 'as-badge ' + (stopped ? 'bad' : 'ok') }, pct + '%')),
            h('div', { className: 'as-sub' }, '已用 ' + used + ' / ' + cap + '（扣除缓存 token：' + (status && status.budget && !status.budget.countCachedTokens ? '是' : '否') + '）'),
            h('div', { className: 'as-bar' }, h('i', { style: { width: pct + '%' } })),
            h('div', { className: 'as-row' },
              h('button', { className: 'as-btn', onClick: loadStatus }, '刷新'),
              h('button', { className: 'as-btn pri', onClick: function () { apiPost('/guard/test').then(function (r) { setProbe(r); flash(r.ok ? 'LLM 连通正常' : ('未连通：' + r.error), !r.ok) }) } }, '测试 LLM 连通'),
              h('button', { className: 'as-btn dng', onClick: function () { if (window.confirm('确认触发急停 STOP？恢复需人工删除 data/STOP 文件。')) apiPost('/guard/stop', { reason: 'dsh_panel' }).then(function () { flash('已触发急停'); loadStatus() }) } }, '触发急停'),
              status && status.consoleUrl ? h('a', { className: 'as-btn', href: status.consoleUrl, target: '_blank', rel: 'noreferrer', style: { textDecoration: 'none' } }, '打开独立控制台') : null,
            ),
            probe ? h('pre', { className: 'as-pre' }, JSON.stringify(probe, null, 2)) : null,
          ),
        )
      } else if (tab === 'memories') {
        body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'as-card' },
            h('div', { className: 'as-row' },
              h('input', { className: 'as-input', placeholder: '新增一条记忆…', value: newMem, onChange: function (e) { setNewMem(e.target.value) } }),
              h('select', { className: 'as-sel', style: { flex: '0 0 auto' }, value: newVis, onChange: function (e) { setNewVis(e.target.value) } },
                h('option', { value: 'normal' }, '普通'),
                h('option', { value: 'private' }, '私密'),
              ),
              h('button', { className: 'as-btn pri', onClick: function () {
                if (!newMem.trim()) return
                apiPost('/remember', { content: newMem.trim(), visibility: newVis }).then(function () { setNewMem(''); flash('已保存记忆'); loadMems() }).catch(function (e) { flash(e.message, true) })
              } }, '保存'),
            ),
          ),
          h('div', { className: 'as-card' },
            h('div', { className: 'as-row' },
              h('input', { className: 'as-input', placeholder: '搜索记忆关键词…', value: memQ, onChange: function (e) { setMemQ(e.target.value) } }),
              h('button', { className: 'as-btn', onClick: function () { loadMems(memQ) } }, '查询'),
            ),
            mems.length === 0 ? h('div', { className: 'as-sub' }, '暂无记忆') : mems.map(function (m) {
              return h('div', { key: m.id, className: 'as-item' },
                h('div', null,
                  h('div', null, m.content),
                  h('div', { className: 'as-sub' }, m.kind + ' · ' + m.visibility + ' · ' + m.ownerId),
                ),
                h('button', { className: 'as-btn dng', onClick: function () { apiPost('/forget', { id: m.id, reason: 'dsh_panel' }).then(function () { flash('已软遗忘'); loadMems() }) } }, '遗忘'),
              )
            }),
          ),
        )
      } else if (tab === 'core') {
        body = h('div', { className: 'as-grid2' }, core.map(function (b) {
          return h('div', { key: b.id, className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, b.title), h('span', { className: 'as-badge' }, b.id + ' v' + b.version + (b.pinned ? ' 锁定' : ''))),
            h('textarea', {
              className: 'as-area',
              disabled: Boolean(b.pinned),
              value: coreDraft[b.id] !== undefined ? coreDraft[b.id] : b.content,
              onChange: function (e) { var next = Object.assign({}, coreDraft); next[b.id] = e.target.value; setCoreDraft(next) },
            }),
            b.pinned ? h('div', { className: 'as-sub' }, '底线块锁定，防止自动改写。') : h('div', { className: 'as-row' },
              h('input', { className: 'as-input', placeholder: '修改原因（必填）', value: coreReason[b.id] || '', onChange: function (e) { var next = Object.assign({}, coreReason); next[b.id] = e.target.value; setCoreReason(next) } }),
              h('button', { className: 'as-btn', onClick: function () { apiPost('/core/' + b.id + '/revert', { version: Math.max(1, b.version - 1) }).then(function () { flash('已回滚 ' + b.id); loadCore() }).catch(function (e) { flash(e.message, true) }) } }, '回滚'),
              h('button', { className: 'as-btn pri', onClick: function () {
                apiPost('/core/' + b.id, { content: coreDraft[b.id] || '', reason: coreReason[b.id] || '' }).then(function () { flash('已更新 ' + b.id); loadCore() }).catch(function (e) { flash(e.message, true) })
              } }, '保存'),
            ),
          )
        }))
      } else if (tab === 'state') {
        var cur = (status && status.stateRaw && status.stateRaw.current) || {}
        var dims = [['energy', '精力'], ['valence', '效价'], ['arousal', '唤醒'], ['social', '社交'], ['curiosity', '好奇'], ['tension', '紧张']]
        body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, '当前状态与心境')),
            h('div', { className: 'as-sub' }, (status && status.state && status.state.text) || '(暂无状态提示)'),
            h('div', { className: 'as-grid' }, dims.map(function (d) {
              var raw = Number(cur[d[0]] || 0)
              var pct = d[0] === 'valence' ? Math.round((raw + 1) * 50) : Math.round(Math.max(0, Math.min(1, raw)) * 100)
              return h('div', { key: d[0] }, h('div', { className: 'as-sub' }, d[1] + '：' + raw.toFixed(2)), h('div', { className: 'as-bar' }, h('i', { style: { width: pct + '%' } })))
            })),
            h('pre', { className: 'as-pre' }, (status && status.mind && status.mind.text) || '(暂无 working_mind)'),
          ),
          h('div', { className: 'as-card' },
            h('div', { className: 'as-row' },
              h('input', { className: 'as-input', placeholder: '添加未完结事项（open_loop）…', value: loopTxt, onChange: function (e) { setLoopTxt(e.target.value) } }),
              h('button', { className: 'as-btn pri', onClick: function () {
                if (!loopTxt.trim()) return
                apiPost('/open_loops', { title: loopTxt.trim(), kind: 'followup' }).then(function () { setLoopTxt(''); flash('已添加'); loadLoops() }).catch(function (e) { flash(e.message, true) })
              } }, '添加'),
            ),
            loops.map(function (l) {
              return h('div', { key: l.id, className: 'as-item' },
                h('span', null, l.title),
                h('button', { className: 'as-btn', onClick: function () { apiPost('/open_loops/' + l.id + '/close', { reason: 'done' }).then(function () { flash('已关闭'); loadLoops() }) } }, '完成'),
              )
            }),
          ),
        )
      } else if (tab === 'p2') {
        var counts = {}
        if (p2Stats && p2Stats.byStatus) p2Stats.byStatus.forEach(function (x) { counts[x.status] = x.c })
        body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'as-grid' },
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, '语料总数'), h('div', { className: 'as-big' }, String((p2Stats && p2Stats.totalItems) || 0))),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, 'accepted_style'), h('div', { className: 'as-big' }, String(counts.accepted_style || 0))),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, 'knowledge_only'), h('div', { className: 'as-big' }, String(counts.knowledge_only || 0))),
            h('div', { className: 'as-card' }, h('div', { className: 'as-sub' }, 'rejected'), h('div', { className: 'as-big' }, String(counts.rejected || 0))),
          ),
          h('div', { className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, '测试查梗与严肃门禁')),
            h('div', { className: 'as-row' },
              h('input', { className: 'as-input', placeholder: '输入句子测命中（如：典中典 / 下雨忘带伞 / 好难受崩溃）', value: p2Q, onChange: function (e) { setP2Q(e.target.value) } }),
              h('button', { className: 'as-btn pri', onClick: function () { apiGet('/p2/hint?q=' + encodeURIComponent(p2Q)).then(setP2Out).catch(function (e) { flash(e.message, true) }) } }, '测试'),
            ),
            p2Out ? h('pre', { className: 'as-pre' }, JSON.stringify({ skipped: p2Out.skipped, styleCount: p2Out.styleCount, memeCount: p2Out.memeCount, text: p2Out.text }, null, 2)) : null,
          ),
          h('div', { className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, '粘贴导入 JSONL 语料')),
            h('textarea', { className: 'as-area', placeholder: '{"kind":"post","content":"词条 | 释义：…","tone_tier":"knowledge_only"}', value: p2Jsonl, onChange: function (e) { setP2Jsonl(e.target.value) } }),
            h('div', { className: 'as-row' },
              h('button', { className: 'as-btn pri', onClick: function () {
                if (!p2Jsonl.trim()) return
                apiPost('/p2/import', { sourceId: 'dsh-import', jsonl: p2Jsonl }).then(function (r) { setP2Jsonl(''); flash('导入完成：新增 ' + (r.inserted || 0) + ' 条'); loadP2() }).catch(function (e) { flash(e.message, true) })
              } }, '导入并自动分级'),
            ),
          ),
        )
      } else {
        body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'as-card' },
            h('div', { className: 'as-h' }, h('span', null, 'SQLite 校验备份'), h('button', { className: 'as-btn pri', onClick: function () { apiPost('/backups').then(function (r) { flash('备份校验通过：' + r.files + ' 个文件'); loadBaks() }).catch(function (e) { flash(e.message, true) }) } }, '立即备份')),
            baks.length === 0 ? h('div', { className: 'as-sub' }, '暂无快照') : baks.map(function (b) {
              return h('div', { key: b.name, className: 'as-item' }, h('span', null, b.name), h('span', { className: 'as-sub' }, b.createdAt || ''))
            }),
          ),
          h('div', { className: 'as-grid2' }, ints.map(function (it) {
            return h('div', { key: it.id, className: 'as-card' },
              h('div', { className: 'as-h' }, h('span', null, it.name), it.recommended ? h('span', { className: 'as-badge ok' }, '当前宿主') : null),
              h('div', { className: 'as-sub' }, it.mode),
              h('pre', { className: 'as-pre' }, it.command),
            )
          })),
        )
      }

      return h('div', { className: 'as-root' },
        h('div', { className: 'as-tabs' }, tabs.map(function (t) {
          return h('button', { key: t[0], className: 'as-tab' + (tab === t[0] ? ' active' : ''), onClick: function () { setTab(t[0]) } }, t[1])
        })),
        msg ? h('div', { className: 'as-note' + (msg.err ? ' err' : '') }, msg.text) : null,
        body,
      )
    }

    class ErrorBoundary extends Component {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error: error } }
      render() {
        if (this.state.error) {
          return h('div', { className: 'as-root' }, h('div', { className: 'as-note err' }, 'Agent Soul 设置页渲染出错：' + String(this.state.error.message || this.state.error)))
        }
        return this.props.children
      }
    }

    function apply(ctx) {
      ctx.effect(function () {
        var id = 'agent-soul-dsh-styles'
        if (!document.getElementById(id)) {
          var style = document.createElement('style')
          style.id = id
          style.textContent = CSS
          document.head.appendChild(style)
        }
        return function () {
          var el = document.getElementById(id)
          if (el && el.parentNode) el.parentNode.removeChild(el)
        }
      }, 'agent-soul: styles')

      ctx.slots.inject('settings.section', function () {
        return ctx.slots.register({
          name: 'settings.section',
          id: 'agent-soul',
          order: 46,
          label: function () { return 'Agent Soul' },
        }, function () {
          return h(ErrorBoundary, null, h(Section))
        })
      })
    }

    module.exports = {
      name: 'agent-soul-memory-adapter',
      inject: ['slots'],
      apply: apply,
    }
    return module.exports
  },
})
