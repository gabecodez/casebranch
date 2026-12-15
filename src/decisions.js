import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const isId = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value)
const isText = value => typeof value === 'string' && Boolean(value.trim())
const isList = (value, min = 1, max = 30) => Array.isArray(value) && value.length >= min && value.length <= max
const has = (object, key) => object != null && Object.hasOwn(object, key)
const equal = isDeepStrictEqual

function unique(values) {
  return new Set(values).size === values.length
}

function assertProposal(proposal) {
  if (proposal?.version !== 1 || !isText(proposal.request) || !isList(proposal.decisions, 0, 10)) {
    throw new Error('Expected version 1, a request, and at most ten decisions.')
  }
  const decisionIds = []
  for (const decision of proposal.decisions) {
    if (!isId(decision?.id) || !isText(decision.question) ||
        !isList(decision.options, 2, 5) || !isList(decision.examples, 1, 10)) {
      throw new Error('Each decision needs an ID, a question, two to five options, and one to ten examples.')
    }
    decisionIds.push(decision.id)
    if (decision.options.some(option => !isId(option?.id) || !isText(option.label))) {
      throw new Error('Every option needs an ID and a label in ' + decision.id)
    }
    const ids = decision.options.map(option => option.id)
    if (!unique(ids)) throw new Error('Duplicate option ID in ' + decision.id)
    for (const example of decision.examples) {
      if (!has(example, 'input') || !example.outputs || Array.isArray(example.outputs) ||
          Object.keys(example.outputs).length !== ids.length ||
          ids.some(id => !has(example.outputs, id))) {
        throw new Error('Each example in ' + decision.id + ' needs input and one output per option.')
      }
    }
    for (const [i, left] of ids.entries()) {
      for (const right of ids.slice(i + 1)) {
        if (decision.examples.every(({ outputs }) => equal(outputs[left], outputs[right]))) {
          throw new Error('Examples in ' + decision.id + ' cannot distinguish ' + left + ' from ' + right)
        }
      }
    }
  }
  if (!unique(decisionIds)) throw new Error('Duplicate decision ID.')
  return proposal
}

export function loadProposal(path) {
  const bytes = readFileSync(path)
  return { proposal: assertProposal(JSON.parse(bytes)), sha256: createHash('sha256').update(bytes).digest('hex') }
}

export function decodeDraft(draft) {
  const proposal = {
    version: 1,
    request: draft.request,
    decisions: draft.decisions.map(decision => ({
      id: decision.id,
      question: decision.question,
      options: decision.options,
      examples: decision.examples.map(example => {
        const ids = example.outputs.map(value => value.option)
        if (!unique(ids)) throw new Error('Duplicate output option in generated example.')
        return {
          input: JSON.parse(example.inputJson),
          outputs: Object.fromEntries(example.outputs.map(value => [value.option, JSON.parse(value.outputJson)])),
        }
      }),
    })),
  }
  return assertProposal(proposal)
}

export function choose({ proposal, sha256 }, picks) {
  if (!proposal.decisions.length) throw new Error('There are no unresolved decisions in this proposal.')
  const choices = new Map()
  for (const pick of picks) {
    const match = /^([a-z][a-z0-9-]*)=([a-z][a-z0-9-]*)$/.exec(pick)
    if (!match || choices.has(match[1])) throw new Error('Use one --pick DECISION=OPTION per decision.')
    choices.set(match[1], match[2])
  }
  const selections = []
  const cases = []
  for (const { id, question, options, examples } of proposal.decisions) {
    const selected = options.find(option => option.id === choices.get(id))
    if (!selected) throw new Error('Choose an option for ' + id + ': ' + options.map(x => x.id).join(', '))
    choices.delete(id)
    selections.push({ decision: id, question, option: selected.id, label: selected.label })
    for (const [index, { input, outputs }] of examples.entries()) {
      const expected = outputs[selected.id]
      if (cases.some(existing => equal(existing.input, input) && !equal(existing.expected, expected))) {
        throw new Error('The selected options disagree for input ' + JSON.stringify(input) + '.')
      }
      const excludes = options.filter(option => option.id !== selected.id &&
        !equal(outputs[option.id], expected)).map(option => option.id)
      cases.push({ id: id + '-' + (index + 1), input, expected, excludes })
    }
  }
  if (choices.size > 0) throw new Error('Unknown decision: ' + [...choices.keys()].join(', '))
  return { version: 1, proposalSha256: sha256, request: proposal.request, selections, cases }
}

export function loadContract(path) {
  const contract = JSON.parse(readFileSync(path, 'utf8'))
  if (contract?.version !== 1 || !isText(contract.request) ||
      !/^[a-f0-9]{64}$/.test(contract.proposalSha256) || !isList(contract.selections, 1, 10) ||
      !isList(contract.cases, 1, 100) || contract.selections.some(selection =>
        !isId(selection?.decision) || !isId(selection.option) || !isText(selection.question) || !isText(selection.label)) ||
      contract.cases.some(example => !isText(example?.id) || !has(example, 'input') ||
        !has(example, 'expected') || !Array.isArray(example.excludes) || example.excludes.some(id => !isId(id))) ||
      !unique(contract.cases.map(example => example.id))) {
    throw new Error('Invalid CaseBranch contract. Generate one with casebranch choose.')
  }
  return contract
}

export function formatProposal(proposal) {
  const lines = [proposal.request]
  if (!proposal.decisions.length) lines.push('', 'No unresolved decisions.')
  for (const { id, question, options, examples } of proposal.decisions) {
    lines.push('', question + ' [' + id + ']')
    for (const option of options) lines.push('  ' + option.id + '  ' + option.label)
    for (const example of examples) {
      lines.push('  Input: ' + JSON.stringify(example.input))
      for (const option of options) lines.push('    ' + option.id + ': ' + JSON.stringify(example.outputs[option.id]))
    }
  }
  return lines.join('\n')
}
