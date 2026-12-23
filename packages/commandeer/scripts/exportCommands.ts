// the loader has to finish first: main/commands.ts imports it back
import '../loaders/commands'
import { join } from 'node:path'

const { publicHelp } = await import('../commands/main/commands')
const out = join(import.meta.dir, '../../../website/src/lib/commands.json')
await Bun.write(out, JSON.stringify(publicHelp(), null, 2) + '\n')
console.log(`Wrote ${out}`)
process.exit(0)
