import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createSpace } from '../packages/autonomy/space.mjs'
import { START, seed188 } from '../packages/autonomy/curiosity-cards.mjs'
import { parse188 } from '../packages/autonomy/curiosity.mjs'
import { history189 } from './recall_histories.mjs'

const hour = 3_600_000, day = START + 24*hour
const note = '{"id":"note"}', read = '{"id":"harbor"}'

function setup(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'soul-189-state-'))
  const directory = join(root, 'space')
  const space = createSpace({directory, soulId:'synthetic-recall-state', now:START})
  let db
  t.after(() => {
    db?.close()
    space.close()
    rmSync(root, {recursive:true, force:true, maxRetries:3})
  })
  const answers = history189('lamp')
  const {token} = seed188(space)
  assert.equal(space.finishInquiry(token, parse188(answers.morning), START+1001).status, 'asked')
  assert.equal(space.start189('baseline', START+1002).status, 'ready')
  for (const [phase, h] of [['afternoon',4], ['evening',11]]) {
    const at = START + h*hour
    const invite = space.prepare188(at)
    const result = space.finish188(invite.token, answers[phase], at+1)
    assert.equal(result.status, phase==='evening' ? 'noted' : 'read')
  }
  db = new DatabaseSync(join(directory, 'personal.sqlite'))
  const free = space.prepare189(day)
  assert.equal(free.request.phase, 'free')
  assert.equal(Object.hasOwn(free.request,'record'), false)
  return {s:space, db, ticket:free.token, impression:JSON.parse(answers.evening).impression}
}

test('aborted lookup rolls back the chosen field and the event together', t => {
  const {s, db, ticket, impression} = setup(t)
  db.exec("CREATE TRIGGER break_recall AFTER UPDATE OF outcome ON shelf_steps WHEN NEW.outcome='recalled' BEGIN SELECT RAISE(ABORT,'abort_lookup'); END")
  assert.throws(() => s.finish189(ticket, note, day+1), /abort_lookup/)
  assert.equal(db.prepare('SELECT kind FROM shelf_recall').get().kind, null)
  assert.equal(s.prepare189(day+2).status, 'empty')
  assert.equal(s.state188(day+2).spent, 1)
  db.exec('DROP TRIGGER break_recall')
  assert.deepEqual(s.finish189(ticket, note, day+3), {status:'recalled',kind:'note'})
  assert.equal(s.finish189(ticket, read, day+4).status, 'stale')
  const after = s.prepare189(day+5)
  assert.deepEqual(after.request.record, {kind:'note',text:impression})
  assert.equal(s.finish189(after.token, note, day+6).status, 'rejected')
  assert.equal(s.prepare189(day+7).status, 'empty')
  assert.equal(s.state188(day+8).spent, 1)
})

test('aborted second read does not charge, consume its ticket, or add a live page', t => {
  const {s, db, ticket} = setup(t)
  assert.equal(s.finish189(ticket, note, day+1).status, 'recalled')
  const after = s.prepare189(day+2)
  db.exec("CREATE TRIGGER break_page AFTER UPDATE OF page ON shelf_steps WHEN NEW.stage='after' AND NEW.page IS NOT NULL BEGIN SELECT RAISE(ABORT,'abort_page'); END")
  assert.throws(() => s.finish189(after.token, read, day+3), /abort_page/)
  const before = s.state188(day+4)
  assert.equal(before.spent, 1)
  assert.equal(before.reads.length, 1)
  db.exec('DROP TRIGGER break_page')
  assert.equal(s.finish189(after.token, read, day+5).page.id, 'harbor')
  assert.equal(s.finish189(after.token, read, day+6).status, 'stale')
  const state = s.state188(day+7)
  assert.equal(state.spent, 2)
  assert.equal(state.reads.length, 2)
  assert.deepEqual(state.events.slice(-2), [{stage:'free',outcome:'recalled'},{stage:'after',outcome:'read'}])
})

test('a direct choice closes the day without a lookup or a second invitation', t => {
  const {s, db, ticket} = setup(t)
  assert.equal(s.finish189(ticket, read, day+1).status, 'read')
  assert.equal(s.finish189(ticket, note, day+2).status, 'stale')
  assert.equal(db.prepare('SELECT kind FROM shelf_recall').get().kind, null)
  assert.equal(s.prepare189(day+3).status, 'empty')
  assert.equal(s.prepare188(day+4).status, 'empty')
  assert.equal(s.state188(day+5).spent, 2)
})
