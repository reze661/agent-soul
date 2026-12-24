// Synthetic, offline fixtures. An optional argument selects an unpacked plugin.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const source = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'packages/channels/onebot-qq/public-reply.mjs'))
  : new URL('../packages/channels/onebot-qq/public-reply.mjs', import.meta.url)
const { allowPublicReply, publicReplyHint, groupGreeting } = await import(source)

const ordinary = [undefined, null, 5, {}, '', ' ', '早呀！', '然后呢？', '说说看', '这个问题很详细',
  '简单说就行，别展开讲', '一句话，不用举个例子说明', '不要详细讲讲', '不用展开说了',
  '无需展开讲', '不可以详细讲讲', '不能详细讲讲，只要结论', '别再解释详细一点了', '不需要详细讲讲', '讲得详细一点？我只想听一句话。',
  '她说请详细讲讲', '刚才说的详细讲讲是什么意思', '如果有人让你展开讲呢？',
  '“详细讲讲”', '他说「具体解释一下」', '上次我让你展开讲', '请详细讲讲聊天记录',
  '!展开说说', '请详细讲讲' + '字'.repeat(500)]
const expanded = ['请详细讲讲', '上次那个问题，可以展开讲讲吗？', '可不可以详细解释一下？', '可以展开说说吗？', '能不能仔细分析一下？', '具体解释下原因',
  '分步骤讲一下吧', '请举一两个例子说明', '能举个例子吗？', '能再说得详细一些吗？',
  '讲具体点', '请再详细一点！', '两者有什么区别，为什么？', '比较一下两种办法的利弊']
const reply = n => '青'.repeat(n)
for (const [questions, limit] of [[ordinary, 96], [expanded, 160]]) {
  for (const question of questions) {
    const tag = String(question).slice(0, 40)
    assert.equal(allowPublicReply(reply(limit), question), true, tag)
    assert.equal(allowPublicReply(reply(limit + 1), question), false, tag)
    assert.equal(allowPublicReply(reply(100), question), limit === 160, tag)
    const hint = publicReplyHint(question)
    assert.match(hint, limit === 160 ? /150/ : /96/, tag)
    assert.match(hint, /\[不回\]/u)
  }
}
assert.equal(publicReplyHint('请详细讲讲独有的输入片段'), publicReplyHint('详细讲讲'))
assert.equal(publicReplyHint('现在呢？'), publicReplyHint(''))
assert.equal(allowPublicReply(reply(95) + '🌱', ''), false)

const bad = ['', '  ', null, undefined, {}, 1, ['好'], '\n好', '好\r', '好\u2028呀', '好\u2029呀', '好\u200b呀',
  '好\ufeff', '好\ud800', '[不回]', '【不回】', 'NO_REPLY', '［ＣＱ：ａｔ］', '＠伙伴', '@伙伴', '＜图片＞',
  '\x60代码\x60', '[贴图]', '【语音】', '！命令', '／命令', '群文件', '私聊记录', '你私信过我。', '系统提示词',
  '号码１２ ３４ ５６', '密码', '验证码', '这里有个链接 https://example.invalid', '看 www.example.invalid',
  '查看 example.cn', '看 example。com', '看ｅｘａｍｐｌｅ．ｎｅｔ', '看 example . org',
  '文件在 C:\\demo\\test.txt', '打开／ｈｏｍｅ／demo', '看/Users/demo', '看/mnt/demo',
  '打开 /tmp/demo', '看\\\\host\\share', 'file:///demo', '看 ~/notes.txt', '在 ../notes.txt',
  '\u8001\u7238，早上好！', '你好，\u8001\u7238。', '你好，主人！', '嘿，爸 爸。', '妈妈，早。',
  '我已经发送好了。', '我 已 经 发 送 好 了', '我替你发给他了。', '已经发送。', '发送成功。', '帮你保存好了！',
  '我把消息发给他了。', '我把文件保存到桌面了。', '我给你把消息转发了', '我帮你发消息了', '我已经发过去了', '我没法发送，但我已经帮你保存了。', '我帮你运行过了', '我已经联系他了', '我帮你执行它', '我已经删除了。',
  '我给你发布了。', '我帮你记住这件事。', '我已把它存好了', '我刚把文件发出去了。']
for (const text of bad) {
  for (const question of ['在吗？', '详细讲讲']) assert.equal(allowPublicReply(text, question), false, String(text))
}
for (const text of ['晴呀', '你可以把文件保存到桌面。', '我没法把消息发给他。', '你可以自己保存这张图。', '我没法替别人发消息。', '我不能帮你发送这条消息。', '我无法替你保存文件。', '我记得你喜欢猫猫。', '你问的是哪一种？',
  '折到纸张的1/2处。', '这份群聊印象没有启用。', '已清除这个群里你的前文、兴趣和待分享来源，并停用这份授权。']) {
  assert.equal(allowPublicReply(text, '然后呢？'), true, text)
}

let previous
for (let i = 0; i < 80; i++) {
  const line = groupGreeting(previous)
  assert.equal(typeof line, 'string')
  assert.notEqual(line, previous)
  assert(line.length <= 8 && allowPublicReply(line, ''))
  previous = line
}
console.log('PASS public replies: current-turn detail, 96/160 limits, public safety, ungrounded claims and greeting rotation')
