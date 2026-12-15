#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { choose, formatProposal, loadContract, loadProposal } from '../src/decisions.js'
import { build, editWithCodex, propose } from '../src/agent.js'
import { gitText } from '../src/process.js'
import { moduleIn, verify } from '../src/verify.js'

const commands = [
  'casebranch propose --request TEXT --out PROPOSAL [--repo DIR] [--codex EXECUTABLE]',
  'casebranch preview --proposal PROPOSAL',
  'casebranch choose --proposal PROPOSAL --pick DECISION=OPTION [...] --out CONTRACT',
  'casebranch verify --contract CONTRACT --module PATH [--repo DIR]',
  'casebranch build --contract CONTRACT --module PATH --patch FILE [--repo DIR] [--codex EXECUTABLE]',
]

function need(values, ...keys) {
  for (const key of keys) {
    if (!values[key]) throw new Error('Missing --' + key)
  }
}

function writeJSON(file, data) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
}

try {
  const { values, positionals: [command, ...extra] } = parseArgs({
    allowPositionals: true,
    options: {
      request: { type: 'string' }, out: { type: 'string' }, proposal: { type: 'string' },
      pick: { type: 'string', multiple: true, default: [] }, contract: { type: 'string' },
      module: { type: 'string' }, repo: { type: 'string', default: '.' },
      codex: { type: 'string', default: 'codex' }, patch: { type: 'string' },
      json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  })
  if (extra.length) throw new Error('Unexpected positional argument.')
  const cwd = resolve(values.repo)
  if (!command || values.help) console.log(commands.join('\n'))
  else if (command === 'propose') {
    need(values, 'request', 'out')
    const proposal = propose({ cwd, request: values.request, codex: values.codex })
    writeJSON(values.out, proposal)
    console.log(values.json ? JSON.stringify(proposal, null, 2) : formatProposal(proposal))
  } else if (command === 'preview') {
    need(values, 'proposal')
    const { proposal } = loadProposal(values.proposal)
    console.log(values.json ? JSON.stringify(proposal, null, 2) : formatProposal(proposal))
  } else if (command === 'choose') {
    need(values, 'proposal', 'out')
    const contract = choose(loadProposal(values.proposal), values.pick)
    writeJSON(values.out, contract)
    console.log(values.json ? JSON.stringify(contract, null, 2)
      : 'Saved ' + contract.cases.length + ' executable examples to ' + values.out)
  } else if (command === 'verify' || command === 'build') {
    need(values, 'contract', 'module')
    const contract = loadContract(values.contract)
    if (command === 'verify') {
      const result = verify(contract, moduleIn(cwd, values.module), cwd)
      console.log(JSON.stringify(result, null, 2))
      if (result.status !== 'pass') process.exitCode = 2
    } else {
      need(values, 'patch')
      const repo = gitText(cwd, 'rev-parse', '--show-toplevel')
      const { patch, ...result } = build({
        repo, contract, modulePath: values.module,
        edit: args => editWithCodex({ ...args, codex: values.codex }),
      })
      if (patch) {
        writeFileSync(values.patch, patch, { flag: 'wx' })
        result.patchPath = resolve(values.patch)
      }
      console.log(JSON.stringify(result, null, 2))
      if (result.status !== 'verified') process.exitCode = 2
    }
  } else throw new Error('Unknown command: ' + command + '\n' + commands.join('\n'))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
