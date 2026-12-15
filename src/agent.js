import { readFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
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
  codexExec(codex, checkout, 'workspace-write', [], [
    'Implement the chosen behavior under the current detached checkout.',
    'The harness independently imports the requested JS module and calls its named export solve(input).',
    'Expose a JSON-in/JSON-out adapter if the feature already has a different entry point.',
    'Preserve behavior outside this decision. Leave edits in the worktree and do not commit or push.',
    JSON.stringify({ modulePath, request: contract.request, selections: contract.selections,
      examples: contract.cases.map(({ input, expected }) => ({ input, expected })) }, null, 2),
  ].join('\n'))
}

export function build({ repo, contract, modulePath, edit = editWithCodex }) {
  const rel = relative(repo, resolve(repo, modulePath))
  if (isAbsolute(modulePath) || isAbsolute(rel) || !rel || rel === '..' || rel.startsWith('..' + sep)) {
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
