// A dry ceramic rim tapping a wooden tabletop. All times are relative to
// the start of the eight-second synthetic clip. No samples or audio device.
const rate = 16_000
const frames = rate * 8
const header = 44
const samplesPerMs = rate / 1000
const dataBytes = frames * 2

// Frequency (Hz), amplitude, decay time (s), initial phase (radians).
// The wood absorbs the low thump quickly. The thin rim rings briefly in
// several inharmonic modes, including a pair split by its uneven profile.
const modes = [
  [246, 0.34, 0.010, 0.2], [437, 0.19, 0.016, 1.0],
  [913, 0.11, 0.011, 0.4], [1867, 0.22, 0.031, 0.0],
  [1904, 0.10, 0.024, 1.7], [3182, 0.16, 0.019, 0.5],
  [4913, 0.10, 0.012, 0.8], [6127, 0.05, 0.006, 2.2]
]

function impact(wav, at, strength, rebound) {
  const start = at * samplesPerMs
  let seed = rebound ? 0x269f37 : 0xb5ad41
  let low = 0
  for (let i = 0; i < rate * 0.2; i++) {
    const t = i / rate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const grain = seed / 0x80000000 - 1
    low += 0.46 * (grain - low)
    let sound = (grain - low) * 0.53 * Math.exp(-t / 0.0015)
    for (const [hz, amplitude, decay, phase] of modes) {
      // The second contact loads the wood less and damps the rim sooner.
      const level = rebound && hz < 1000 ? 0.68 : 1
      const envelope = Math.exp(-t / (decay * (rebound ? 0.8 : 1)))
      sound += level * amplitude * envelope * Math.sin(2 * Math.PI * hz * t + phase)
    }
    const attack = 1 - Math.exp(-t / 0.00019)
    const fade = Math.min(1, (0.2 - t) / 0.009)
    wav.writeInt16LE(Math.round(32767 * strength * attack * fade * sound), header + (start + i) * 2)
  }
}

export function makeFoley() {
  const wav = Buffer.alloc(header + dataBytes)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // uncompressed PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(dataBytes, 40)
  impact(wav, 3917, 0.255, false)
  impact(wav, 4167, 0.091, true)
  return wav
}

// This reader deliberately accepts only the clip's canonical PCM layout.
// 'at' is the onset window in ms. 'peak' is the largest absolute sample in
// that event, relative to full scale. Neither value uses the synthesis times.
export function transients(wav) {
  if (!Buffer.isBuffer(wav) || wav.length !== header + dataBytes ||
      wav.toString('latin1', 0, 4) !== 'RIFF' || wav.readUInt32LE(4) !== wav.length - 8 ||
      wav.toString('latin1', 8, 16) !== 'WAVEfmt ' || wav.readUInt32LE(16) !== 16 ||
      wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 ||
      wav.readUInt32LE(24) !== rate || wav.readUInt32LE(28) !== rate * 2 ||
      wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
      wav.toString('latin1', 36, 40) !== 'data' || wav.readUInt32LE(40) !== dataBytes)
    throw Error('invalid WAV: expected 8 seconds of mono 16 kHz PCM16')

  const hits = []
  let active = null, quiet = 0
  for (let i = 0; i < frames; i += samplesPerMs) {
    let peak = 0, energy = 0
    for (let j = 0; j < samplesPerMs; j++) {
      const value = wav.readInt16LE(header + 2 * (i + j)) / 32768
      peak = Math.max(peak, Math.abs(value))
      energy += value * value
    }
    const rms = Math.sqrt(energy / samplesPerMs)
    if (!active && peak >= 0.015 && rms >= 0.006) {
      active = { at: i / samplesPerMs, peak }
      hits.push(active)
      quiet = 0
    }
    if (active) {
      active.peak = Math.max(active.peak, peak)
      quiet = rms < 0.003 ? quiet + 1 : 0
      if (quiet >= 15) active = null
    }
  }
  return hits
}
