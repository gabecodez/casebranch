import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from '../src/agent.js'
import { choose, loadProposal } from '../src/decisions.js'
import { gitText, temporaryDirectory } from '../src/process.js'
import { verify } from '../src/verify.js'

const proposalPath = fileURLToPath(new URL('../examples/discount.json', import.meta.url))
const proposal = loadProposal(proposalPath)
const floor = choose(proposal, ['fractional-cent=floor'])

test('the same input verifies differently for different decisions', () =>
  temporaryDirectory('casebranch-test-', directory => {
    const module = join(directory, 'example.mjs')
    writeFileSync(module, 'export const solve = ({ cents, percentOff }) => Math.floor(cents * (100 - percentOff) / 100)')
    assert.equal(verify(floor, module, directory).status, 'pass')
    const contrary = choose(proposal, ['fractional-cent=nearest'])
    assert.deepEqual(verify(contrary, module, directory).cases.map(check => check.status),
      ['fail', 'fail', 'pass'])
    writeFileSync(module, 'export const solve = () => undefined')
    assert.equal(verify(floor, module, directory).status, 'inconclusive')
  }))

test('ambiguous examples and contradictory selections are rejected', () =>
  temporaryDirectory('casebranch-test-', directory => {
    const data = JSON.parse(readFileSync(proposalPath, 'utf8'))
    const file = join(directory, 'bad.json')
    assert.throws(() => choose(proposal, []), /Choose an option/)
    const second = structuredClone(data.decisions[0])
    second.id = 'second'
    data.decisions.push(second)
    writeFileSync(file, JSON.stringify(data))
    assert.throws(() => choose(loadProposal(file), ['fractional-cent=nearest', 'second=floor']), /disagree/)
    for (const example of data.decisions[0].examples) example.outputs.floor = example.outputs.nearest
    writeFileSync(file, JSON.stringify(data))
    assert.throws(() => loadProposal(file), /cannot distinguish/)
  }))

test('the builder verifies committed bytes and leaves the original checkout untouched', () =>
  temporaryDirectory('casebranch-test-', repo => {
    gitText(repo, 'init', '-q', '-b', 'main')
    gitText(repo, '-c', 'user.name=CaseBranch Test', '-c', 'user.email=test@example.invalid',
      'commit', '-q', '--allow-empty', '-m', 'Base')
    const base = gitText(repo, 'rev-parse', 'HEAD')
    const modulePath = 'pricing.mjs'
    const bad = build({
      repo, contract: floor, modulePath,
      edit: ({ checkout }) => writeFileSync(join(checkout, modulePath), 'export const solve = () => 0'),
    })
    assert.equal(bad.status, 'failed-verification')
    assert.equal(bad.patch, undefined)
    const good = build({
      repo, contract: floor, modulePath,
      edit: ({ checkout }) => writeFileSync(join(checkout, modulePath),
        'export const solve = ({ cents, percentOff }) => Math.floor(cents * (100 - percentOff) / 100)'),
    })
    assert.equal(good.status, 'verified')
    assert.match(good.patch.toString('utf8'), /new file mode/)
    assert.equal(gitText(repo, 'rev-parse', 'HEAD'), base)
    assert.equal(gitText(repo, 'status', '--porcelain'), '')
  }))
