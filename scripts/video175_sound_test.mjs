import assert from 'node:assert/strict'
import { makeFoley, transients } from './video175_sound.mjs'

const wav = makeFoley()
const offset = ms => 44 + ms * 32
assert(Buffer.isBuffer(wav))
assert.equal(wav.length, offset(8000))
assert.deepEqual(wav, makeFoley())
const original = Buffer.from(wav)
const hits = transients(wav)
assert.deepEqual(hits.map(h => h.at), [3917, 4167])
assert(hits[0].peak < 0.4 && hits[0].peak > hits[1].peak && hits[1].peak > 0.015)
assert.deepEqual(wav, original)

// Damage each structural field separately, including the three sizes.
for (const index of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
  const broken = Buffer.from(wav)
  broken[index] ^= 1
  assert.throws(() => transients(broken), /invalid WAV/, 'header byte ' + index)
}
for (const bad of [null, Buffer.alloc(0), wav.subarray(0, 43), wav.subarray(0, -2),
  Buffer.concat([wav, Buffer.alloc(2)])]) {
  assert.throws(() => transients(bad), /invalid WAV/)
}
const silent = Buffer.from(wav).fill(0, 44)
assert.deepEqual(transients(silent), [])
const moved = Buffer.from(silent)
wav.copy(moved, offset(6521), offset(3917), offset(4117))
wav.copy(moved, offset(807), offset(4167), offset(4367))
assert.deepEqual(transients(moved), [
  { at: 807, peak: hits[1].peak }, { at: 6521, peak: hits[0].peak }
])

// Test an independent pulse at the very last sample, a weak solitary
// spike below the energy threshold, and two pulses in a single event.
const pulses = Buffer.from(silent)
pulses.writeInt16LE(520, offset(100))
pulses.writeInt16LE(4096, offset(201))
pulses.writeInt16LE(-8192, offset(207))
pulses.writeInt16LE(-32768, pulses.length - 2)
assert.deepEqual(transients(pulses), [{ at: 201, peak: 0.25 }, { at: 7999, peak: 1 }])
console.log('PASS PCM16 format, timing, corruption, silence, relocated hits, peak and RMS', hits)
