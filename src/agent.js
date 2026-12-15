import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeDraft } from './decisions.js'
import { gitPatch, gitText, output, run, temporaryDirectory, withWorktree } from './process.js'
import { moduleIn, verify } from './verify.js'

const schema = fileURLToPath(new URL('./proposal-schema.json', import.meta.url))

function codexExec(codex, cwd, mode, extra, prompt) {
  const result = run(codex,
    ['exec', '--ephemeral', '--sandbox', mode, '--json', ...extra, '-'],
    cwd, { input: prompt, timeout: 600_000 })
  if (result.status !== 0) throw new Error('Codex could not complete the task: ' + output(result))
}

export function propose({ cwd, request, codex }) {
  return temporaryDirectory('casebranch-propose-', directory => {
    const response = join(directory, 'response.json')
    codexExec(codex, cwd, 'read-only',
      ['--skip-git-repo-check', '--output-schema', schema, '--output-last-message', response], [
        'Identify up to three unresolved decisions in the request that change user-visible behavior.',
        'If the request already specifies the observable behavior, leave the decisions array empty.',
        'Read relevant code if a repository is available. Ask only questions whose answers would change the implementation.',
        'For each decision, give two or three plausible options and small shared inputs with distinct expected JSON outputs.',
        'Inputs and outputs must be JSON values encoded as strings. Use lowercase hyphenated IDs.',
        'Draft options only. Do not choose an option or implement anything.',
        'User request:',
        request,
      ].join('\n'))
    return { ...decodeDraft(JSON.parse(readFileSync(response, 'utf8'))), request }
  })
}

export function editWithCodex({ checkout, modulePath, contract, codex = 'codex' }) {
  return temporaryDirectory('casebranch-implementation-', directory => {
    const response = join(directory, 'response.json')
    const specification = fileURLToPath(new URL('./implementation-schema.json', import.meta.url))
    const full = resolve(checkout, modulePath)
    let currentSource = null
    let existing = full
    while (true) {
      try {
        const stat = lstatSync(existing)
        const location = relative(realpathSync(checkout), realpathSync(existing))
        if (isAbsolute(location) || location === '..' || location.startsWith('..' + sep) ||
            stat.isSymbolicLink() || (existing === full ? !stat.isFile() : !stat.isDirectory())) {
          throw new Error('Module must be a regular file inside the checkout.')
        }
        if (existing === full) {
          const bytes = readFileSync(moduleIn(checkout, modulePath))
          if (bytes.length > 40_000 || bytes.includes(0)) throw new Error('Module must be UTF-8 text under 40 KB.')
          currentSource = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        }
        break
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        existing = dirname(existing)
      }
    }
    codexExec(codex, checkout, 'read-only',
      ['--output-schema', specification, '--output-last-message', response], [
        'Draft the complete JavaScript module for this selected behavior. No tools are needed.',
        'The harness independently imports the module and calls its named export solve(input).',
        'Preserve existing unrelated behavior when currentSource is present.',
        'Return plain source code for this single module in the source field.',
        JSON.stringify({ modulePath, currentSource, request: contract.request, selections: contract.selections,
          examples: contract.cases.map(({ input, expected }) => ({ input, expected })) }, null, 2),
      ].join('\n'))
    const { source } = JSON.parse(readFileSync(response, 'utf8'))
    if (typeof source !== 'string' || Buffer.byteLength(source) > 60_000 || source.includes('\0')) {
      throw new Error('Expected a UTF-8 module under 60 KB.')
    }
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, source)
  })
}



export function build({ repo, contract, modulePath, edit = editWithCodex }) {
  const rel = relative(repo, resolve(repo, modulePath))
  if (isAbsolute(modulePath) || isAbsolute(rel) || !rel || rel === '..' || rel.startsWith('..' + sep) || rel.split(sep).some(part => part.toLowerCase() === '.git')) {
    throw new Error('Module must be inside the repository.')
  }
  const base = gitText(repo, 'rev-parse', 'HEAD')
  return withWorktree(repo, base, checkout => {
    edit({ checkout, modulePath, contract })
    gitText(checkout, 'add', '-A')
    const tree = gitText(checkout, 'write-tree')
    if (tree === gitText(repo, 'rev-parse', base + '^{tree}')) return { status: 'no-changes', base }
    const candidate = gitText(repo, '-c', 'user.name=CaseBranch', '-c',
      'user.email=casebranch@users.noreply.github.com', 'commit-tree', tree, '-p', base, '-m', 'CaseBranch candidate')
    const verification = withWorktree(repo, candidate, checked => {
      try {
        return verify(contract, moduleIn(checked, modulePath), checked)
      } catch (error) {
        return { status: 'inconclusive', error: error.message, cases: [] }
      }
    })
    if (verification.status !== 'pass') return { status: 'failed-verification', base, candidate, verification }
    if (gitText(repo, 'rev-parse', 'HEAD') !== base) return { status: 'base-moved', base, candidate, verification }
    const diff = gitPatch(repo, base, candidate)
    if (diff.status !== 0) throw new Error('Cannot export patch: ' + output(diff))
    return { status: 'verified', base, candidate, verification, patch: diff.stdout }
  })
}
