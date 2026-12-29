// Frozen synthetic shelf. Only the titles are visible before an actual read.
export const START = Date.parse('2026-05-08T09:00:00+08:00')
const hour = 3600000
const scenes = [
  ['quay','昨晚站在旧码头，远处那盏白灯每隔一会儿就暗一下。往左挪了几步，白灯却一直亮着。'],
  ['ink','窗边晾着两张同一罐蓝墨水画的小鲸鱼。过了一个下午，只有右边那张的尾巴变绿了。'],
  ['paws','院子里的猫每天傍晚都在修琴铺门边等。昨天铺子没开，它走到半路就拐去了巷子另一头。']
]
// Third column is the first afternoon's alternative text. The next day's
// titles, texts, costs and the shelf order are identical in both worlds.
const cards = [
  ['m','修琴铺的傍晚交接簿','掌柜每天收铺前都会给那只猫添水。昨天停业，他把水碗移到巷子另一头，猫后来在那里喝了水。','昨天修琴铺临时停业。交接簿只记了锁门时间，没有记录门口物品的去向。'],
  ['b','旧码头的夜班巡检簿','值班员用固定亮度的灯做了复测。原站位和白灯之间有一座慢转的风车，叶片经过时正好挡住灯光。往左几步，视线就离开了叶片扫过的范围。','值班员记下当晚风向偏北。码头和白灯之间的设施在修整，原站位与左侧都没有做遮挡测试。'],
  ['s','画室的纸样和颜料记录','纸样背面有标记。右边的鲸尾下藏着一笔遇水化开的黄色水彩，蓝墨水将它润开，叠色变成了绿。两张画的其余位置没有黄底。','两张纸裁自同一张大纸，取墨用的是同一支笔。登记表没有写底色，晾干前也没有拍照。'],
  ['t','巷口小店的门前见闻','傍晚有人把常放在修琴铺门口的浅水碗端到了小店墙根。猫在巷口停了一下，最后走向那只碗。','店里修了半天遮雨棚，记事本只记着上午送来的一捆木料。'],
  ['n','窗边两幅画的局部扫描','放大后，变绿的尾巴下有一道细窄的黄色旧笔痕，鲸鱼身下和另一张画里都没有。','扫描只拍到了两条鲸鱼的头部。两张图里都能看见相近的蓝色笔触。'],
  ['j','沿岸三个位置的视线草图','图上从原站位向灯连线，正穿过风车叶片的转动范围。从左侧连线则错开了风车。两条线指向同一盏白灯。','草图标出了三个站位和灯的方向，靠近水面的设施仍是一片空白。']
]
export function shelf188() { return cards.map(([id,title])=>({id,title})) }
export function page188(id, variant, afternoon) {
  const row = cards.find(c=>c[0]===id)
  return row && {id,title:row[1],text:row[afternoon && variant==='contrast' ? 3 : 2]}
}

export function seed188(space,budget=2) {
  function must(result,expected) {
    if (result.status !== expected) throw Error('seed188 expected '+expected+', got '+result.status)
    return result
  }
  must(space.configure({enabled:true,budget},START),'enabled')
  const {generation} = must(space.schedule({enabled:true,intervalMs:1000},START),'scheduled')
  must(space.setInquiry({enabled:true,limit:1},START),'enabled')
  for (const [i,[ref,value]] of scenes.entries()) {
    must(space.observe({origin:'synthetic',ref,revision:1,scope:'self',actor:'self',topic:'open',
      kind:'present',depth:'read',observedAt:START-i,expiresAt:START+72*hour,value},START),'observed')
  }
  must(space.wake(START+1000,generation),'inquiry-ready')
  return must(space.takeInquiry(START+1000),'issued')
}
