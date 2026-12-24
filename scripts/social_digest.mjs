// Usage: node scripts/social_digest.mjs DRAFT GROUP_ID CARD_ID
// Offline only. No runtime config, history, state, write or approval step.
import { cardDigest, readDraft } from '../packages/channels/onebot-qq/social-policy.mjs'

try {
  const [file, groupId, cardId] = process.argv.slice(2)
  if (process.argv.length !== 5) throw Error()
  const policy = readDraft(file)
  const group = policy.groups.find(g => g.id === groupId)
  const card = group?.cards.find(c => c.id === cardId)
  if (!card) throw Error()
  const participants = new Set(card.sources.map(s => s.userId)).size
  console.log(JSON.stringify({ digest: cardDigest(policy, group, card), participants }))
} catch {
  console.error('Unable to review draft. Usage: node scripts/social_digest.mjs DRAFT GROUP_ID CARD_ID')
  process.exitCode = 1
}
