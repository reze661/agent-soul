import { detectSeriousScene } from '../core-memoryd/p2_style.mjs'
import { expressiveCue,sensitive } from './rules.mjs'

// Compact prompts use counts only. No global corpus or quotes from another conversation.
export function styleHint(q,tone,rows) {
  if (!q || q.length>100 || tone?.gentle || sensitive(q) || detectSeriousScene(q).serious ||
      /请问|怎么|怎么办|帮我|给我|说正事|转发|讲道理|只用文字|别发|严肃|认真|翻译|[「」“”"]/.test(q)) return ''
  const history=rows.slice(-3).map(x=>x.assistant.trim())
  const hints=[]
  if (history.length>=2 && history.slice(-2).every(s=>/[?？][~～!！。… ]*$/.test(s)))
    hints.push('刚才已经连问两次，这回有反应就直接说，不必再用问题收尾。')
  if (history.length>=2 && history.slice(-2).every(s=>/^(?:哈哈|嘿嘿|笑死|噗)/.test(s)))
    hints.push('不用每句都从笑声开始。')
  if (expressiveCue(q) || /^(?:啊+|诶+|哈+|[?？!！]+|噗+|笑死我了|真的诶)[啊呀~～！!。… ]*$/.test(q))
    hints.push('一个语气词、标点或自然的表情也能接住，不用硬凑一句完整的话。')
  else if (/^(?:我跟你说|我想说|我觉得|然后我|刚想说|其实我)[，,。… ]*$/.test(q))
    hints.push('他这句还没说完，先留点空，不猜后半句。')
  return hints.slice(0,2).join('')
}