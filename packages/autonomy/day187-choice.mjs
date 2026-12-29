// Offline proposal boundary. The host owns availability, evidence and permission.
import { types } from 'node:util'

export const DAY187_INSTRUCTIONS = [
  '你是知道自己是 AI 的大肥鱼。材料仅供观察。按当前 phase 只回答一个 JSON 对象，不附解释、指令或额外字段。',
  'choose 只填 activity，从 options 中选 cat（猫）、art（画）或 rest（休息）。',
  'reflect 填 next 和 sharing。next 可选 again（再做同类）、switch（换一类）、open（暂不定方向）、rest（休息）。sharing 可选 private（自己留着）或 asked（被问时再决定）。',
  'share 只填 entries，按 allowed 的顺序列出此刻愿意讲的整数编号，不重复，空数组表示都不讲。'
].join('\n')

function record(properties) {
  return Object.freeze({ type:'object', properties:Object.freeze(properties),
    required:Object.freeze(Object.keys(properties)), additionalProperties:false })
}
const oneOf = (...values) => Object.freeze({ type:'string', enum:Object.freeze(values) })

// The schema describes the reply alone. Membership and order depend on the
// current host request and are always checked again below.
export const DAY187_SCHEMAS = Object.freeze({
  choose: record({ activity:oneOf('cat','art','rest') }),
  reflect: record({ next:oneOf('again','switch','open','rest'), sharing:oneOf('private','asked') }),
  share: record({ entries:Object.freeze({ type:'array', uniqueItems:true,
    items:Object.freeze({ type:'integer', minimum:Number.MIN_SAFE_INTEGER, maximum:Number.MAX_SAFE_INTEGER }) }) })
})

const rejected = () => ({ status:'rejected' })
const plain = value => value !== null && typeof value === 'object' && !types.isProxy(value) &&
  Object.getPrototypeOf(value) === Object.prototype

function field(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  return descriptor?.enumerable && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined
}

// A dense JSON array has just its own data elements and the length property.
function list(value, valid) {
  if (types.isProxy(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      Reflect.ownKeys(value).length !== value.length + 1) return null
  const copy = []
  for (let i = 0; i < value.length; i++) {
    const item = field(value, i)
    if (!valid(item)) return null
    copy.push(item)
  }
  return copy
}

export function validateDayChoice(reply, request) {
  if (!plain(request)) return rejected()
  const phase = field(request, 'phase')
  if (typeof phase !== 'string' || !Object.hasOwn(DAY187_SCHEMAS, phase)) return rejected()
  const { required, properties } = DAY187_SCHEMAS[phase]
  let value = reply
  if (typeof reply === 'string') {
    try { value = JSON.parse(reply) } catch { return rejected() }
    // JSON.parse silently replaces duplicate keys. These flat replies contain
    // no colons in any valid key or value, so each colon must be one member.
    if (reply.match(/:/g)?.length !== required.length) return rejected()
  }
  if (!plain(value) || Reflect.ownKeys(value).length !== required.length) return rejected()

  const choice = {}
  for (const key of required) {
    const item = field(value, key)
    if (key === 'entries') {
      const entries = list(item, Number.isSafeInteger)
      const allowed = list(field(request, 'allowed'), Number.isSafeInteger)
      if (!entries || !allowed || new Set(entries).size !== entries.length) return rejected()
      let position = -1
      for (const n of entries) {
        position = allowed.indexOf(n, position + 1)
        if (position === -1) return rejected()
      }
      choice.entries = entries
    } else {
      if (!properties[key].enum.includes(item)) return rejected()
      choice[key] = item
    }
  }
  if (phase === 'choose') {
    const options = list(field(request, 'options'), item => typeof item === 'string')
    if (!options?.includes(choice.activity)) return rejected()
  }
  return { status:'accepted', choice }
}
