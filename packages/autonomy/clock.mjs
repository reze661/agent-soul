// An opt-in driver for one synthetic space. No global registration, no
// implicit enable, and no timers at import time. Run only in a local worker.
import { timestamp } from './choice.mjs'

const MAX_WAIT = 60_000

export function startClock(space, {
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  onTick = () => {}, onError = () => {}
} = {}) {
  const scheduled = space.clockState()
  const generation = scheduled.generation
  let active = scheduled.status === 'scheduled', handle, serial = 0
  let reason = active ? null : 'off'

  function stop(why = 'stopped') {
    if (!active) return
    active = false
    serial++
    reason = why
    if (handle !== undefined) clearTimer(handle)
    handle = undefined
  }

  function arm(deadline, recheck = false) {
    const delay = Math.max(1, Math.min(MAX_WAIT, timestamp(deadline) - timestamp(now())))
    const own = ++serial
    handle = setTimer(() => {
      if (!active || own !== serial) return
      serial++
      handle = undefined
      try {
        const result = space.wake(timestamp(now()), generation)
        // Another writer may have advanced the persisted clock while this
        // callback waited for SQLite. Allow one bounded recheck, never a spin.
        if (result.status === 'clock-rollback' && !recheck) {
          const current = space.clockState()
          if (current.status !== 'scheduled' || current.generation !== generation) {
            stop(current.status === 'scheduled' ? 'stale' : 'off')
            return
          }
          arm(timestamp(now()) + 1000, true)
          return
        }
        if (result.nextAt === undefined) {
          stop(result.status)
          return
        }
        // Only report completed wake decisions. Early clock checks stay local.
        if (result.status !== 'early') onTick(result)
        if (active) arm(result.nextAt)
      } catch (error) {
        stop('error')
        onError(error)
      }
    }, delay)
  }

  if (active) arm(scheduled.nextAt)
  return Object.freeze({
    stop: () => stop(),
    get active() { return active },
    get reason() { return reason }
  })
}
