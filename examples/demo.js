import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from '../src/agent.js'
import { choose, formatProposal, loadProposal } from '../src/decisions.js'
import { gitText, temporaryDirectory } from '../src/process.js'
import { verify } from '../src/verify.js'

const proposal = loadProposal(fileURLToPath(new URL('./discount.json', import.meta.url)))
const option = process.argv.includes('--nearest') ? 'nearest' : 'floor'
const live = process.argv.includes('--live-codex')
const implementations = {
  nearest: 'export const solve = ({ cents, percentOff }) => Math.round(cents * (100 - percentOff) / 100)\n',
  floor: 'export const solve = ({ cents, percentOff }) => Math.floor(cents * (100 - percentOff) / 100)\n',
}

temporaryDirectory('casebranch-demo-', directory => {
  const modulePath = 'pricing.mjs'
  const contract = choose(proposal, ['fractional-cent=' + option])
  console.log(formatProposal(proposal.proposal))
  console.log('\nDeveloper selected: ' + option)

  const alternative = option === 'floor' ? 'nearest' : 'floor'
  const alternatePath = join(directory, 'alternate.mjs')
  writeFileSync(alternatePath, implementations[alternative])
  const rejected = verify(contract, alternatePath, directory)
  for (const check of rejected.cases.filter(check => check.status === 'fail')) {
    console.log('Rejected alternative: ' + JSON.stringify(check.input) +
      ' returned ' + check.actual + ', expected ' + check.expected)
  }

  gitText(directory, 'init', '-q', '-b', 'main')
  gitText(directory, '-c', 'user.name=CaseBranch Demo',
    '-c', 'user.email=demo@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'Start pricing project')
  const result = build({
    repo: directory, contract, modulePath,
    edit: live ? undefined : ({ checkout }) => writeFileSync(join(checkout, modulePath), implementations[option]),
  })
  console.log('\nBuild backend: ' + (live ? 'Codex' : 'scripted demo'))
  console.log('Build: ' + result.status)
  console.log('Passing cases: ' + (result.verification?.cases.filter(check => check.status === 'pass').length ?? 0))
  if (result.patch) console.log(result.patch.toString('utf8'))
  else {
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = 1
  }
})
