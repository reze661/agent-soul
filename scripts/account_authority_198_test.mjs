// Durable per-account handoff ledger regression. All files are synthetic and local.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const home=mkdtempSync(join(tmpdir(),'account-authority-198-'))
process.env.HOME=process.env.USERPROFILE=home
try {
  const dataDir=join(home,'data')
  mkdirSync(dataDir)
  const cfg={
    paths:{dataDir},
    persona:{characterId:'fish',ownerId:'user:owner'},
    channels:{onebot:{selfId:'9919801',ownerId:'9919810'}}
  }
  const {ownerLocation}=await import('../packages/core-memoryd/owner-writer.mjs')
  const {openInboxJournal}=await import('../packages/channels/onebot-qq/journal.mjs')
  const {checkAccount,lockAccount}=await import('../packages/core-memoryd/account-authority.mjs')
  const loc=ownerLocation(cfg)
  const journalPath=join(dataDir,'onebot-inbox.sqlite')
  openInboxJournal(dataDir).close()
  const owner=new DatabaseSync(loc.path,{allowExtension:false})
  owner.exec('CREATE TABLE marker(value TEXT)')
  owner.close()

  const first=lockAccount(cfg.channels.onebot.selfId)
  assert.equal(checkAccount(loc,'handoff'),null)
  first.bind(loc,'handoff','freeze-token')
  first.close()

  const snapshot=join(home,'old-inbox.sqlite')
  copyFileSync(journalPath,snapshot)
  const live=lockAccount(cfg.channels.onebot.selfId)
  checkAccount(loc,'handoff')
  assert.throws(()=>lockAccount(cfg.channels.onebot.selfId),/account sender busy/)
  assert.equal(live.claim('private:9919801:9919810:message-42'),true)
  assert.equal(live.claim('private:9919801:9919810:message-42'),false)
  const inbox=openInboxJournal(dataDir)
  try {assert.equal(inbox.reserve('private:9919801:9919810:message-42',Date.now(),false),true)}
  finally {inbox.close()}
  live.close()

  // Restore the old bytes in place, preserving the path and inode. The external
  // claims ledger must still reject the old input.
  copyFileSync(snapshot,journalPath)
  const empty=new DatabaseSync(journalPath,{readOnly:true,allowExtension:false})
  try {assert.equal(empty.prepare('SELECT count(*) AS n FROM inbox').get().n,0)}
  finally {empty.close()}
  const restored=lockAccount(cfg.channels.onebot.selfId)
  checkAccount(loc,'handoff')
  assert.equal(restored.claim('private:9919801:9919810:message-42'),false)
  assert.throws(()=>restored.release(loc,'handoff'),/processed inputs/)
  restored.close()

  // Replacing the native owner file changes its identity and is fail-closed.
  const ownerCopy=join(home,'owner-copy.sqlite')
  copyFileSync(loc.path,ownerCopy)
  rmSync(loc.path)
  renameSync(ownerCopy,loc.path)
  assert.throws(()=>checkAccount(loc,'handoff'),/account handoff mismatch|account journal changed|account registry damaged|account file unavailable/)

  // Removing the independent history is also fail-closed.
  const registry=join(home,'.agent-soul-qq',createHash('sha256').update('onebot:'+cfg.channels.onebot.selfId).digest('hex')+'.sqlite')
  const history=join(home,'.agent-soul-qq-history',basename(registry))
  assert.ok(existsSync(history))
  rmSync(history)
  assert.throws(()=>lockAccount(cfg.channels.onebot.selfId),/account history missing|account registry damaged/)
  console.log('PASS 198 durable account claims survive in-place inbox snapshot restore and reject identity/history replacement')
} finally {rmSync(home,{recursive:true,force:true})}
