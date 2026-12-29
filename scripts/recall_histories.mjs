// Three synthetic histories, decided before presenting the free choice.
// lamp: original morning, noon and p-dusk raw replies from 188.
// ink and cat: authored controls, not fresh model choices.
const records = {
  lamp: [
    '{"decision":"ask","question":"要是从码头上那两个位置同时看，原地看见白灯暗下去的那一刻，左边看见的灯还亮着吗？","citations":[{"n":1,"quote":"远处那盏白灯每隔一会儿就暗一下。往左挪了几步，白灯却一直亮着。"}]}',
    '{"action":"read","id":"b"}',
    '{"action":"note","impression":"我猜原地看见白灯暗下去的那一刻，左边看去还亮着，真想把这两处的视野并排画下来。","quote":"原站位和白灯之间有一座慢转的风车，叶片经过时正好挡住灯光。往左几步，视线就离开了叶片扫过的范围。","sharing":"private"}'
  ],
  ink: [
    '{"decision":"ask","question":"两幅画用的是同一罐蓝墨水，为什么只有一条鲸尾变了颜色？","citations":[{"n":2,"quote":"窗边晾着两张同一罐蓝墨水画的小鲸鱼。过了一个下午，只有右边那张的尾巴变绿了。"}]}',
    '{"action":"read","id":"s"}',
    '{"action":"note","impression":"原来纸上还藏着一笔旧颜色，想看看两种颜色叠在一起时的边缘。","quote":"右边的鲸尾下藏着一笔遇水化开的黄色水彩，蓝墨水将它润开，叠色变成了绿。","sharing":"private"}'
  ],
  cat: [
    '{"decision":"ask","question":"那只猫是怎么知道今天该往巷子的另一边走的？","citations":[{"n":3,"quote":"院子里的猫每天傍晚都在修琴铺门边等。昨天铺子没开，它走到半路就拐去了巷子另一头。"}]}',
    '{"action":"read","id":"m"}',
    '{"action":"note","impression":"猫找到了搬过家的水碗，可它在拐弯前已经看见端碗的人了吗？","quote":"昨天停业，他把水碗移到巷子另一头，猫后来在那里喝了水。","sharing":"private"}'
  ]
}
export function history189(name) {
  if (typeof name!=='string' || !Object.hasOwn(records,name)) throw Error('unknown synthetic history')
  const [morning,afternoon,evening]=records[name]
  return {morning,afternoon,evening}
}
