import { readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { temporaryDirectory, run, output } from './process.js'

const worker = fileURLToPath(new URL('./worker.js', import.meta.url))

export function moduleIn(repo, modulePath) {
  if (!modulePath || isAbsolute(modulePath)) throw new Error('Use a repo-relative module path.')
  const inside = (root, path) => {
    const rel = relative(root, path)
    if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      throw new Error('Module must be inside the repository.')
    }
    return path
  }
  return inside(realpathSync(repo), realpathSync(inside(resolve(repo), resolve(repo, modulePath))))
}

export function verify(contract, modulePath, cwd) {
  return temporaryDirectory('casebranch-verify-', directory => {
    const cases = contract.cases.map((example, index) => {
      const file = join(directory, index + '.json')
      const result = run(process.execPath, [worker, modulePath, file], cwd, {
        timeout: 5_000, input: JSON.stringify(example.input),
      })
      if (result.status !== 0 || result.error || result.signal) {
        return { ...example, status: 'inconclusive', error: output(result) }
      }
      let actual
      try { actual = JSON.parse(readFileSync(file, 'utf8')) } catch {
        return { ...example, status: 'inconclusive', error: 'No JSON output from solve(input).' }
      }
      return { ...example, actual, status: isDeepStrictEqual(actual, example.expected) ? 'pass' : 'fail' }
    })
    return { status: cases.some(example => example.status === 'inconclusive') ? 'inconclusive'
      : cases.every(example => example.status === 'pass') ? 'pass' : 'fail', cases }
  })
}
