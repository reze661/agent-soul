// Offline fixture only. For an explicit provider use the runDay187 API.
import { runDay187 } from '../packages/autonomy/day187.mjs'

const args = process.argv.slice(2)
if (args.length > 1 || (args.length && !['baseline','contrast'].includes(args[0]))) {
  throw Error('Usage: node scripts/day187_experiment.mjs [baseline|contrast]')
}
const report = await runDay187({variant:args[0]})
process.stdout.write(JSON.stringify(report, null, 2) + '\n')
