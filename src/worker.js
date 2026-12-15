import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const [modulePath, outputPath] = process.argv.slice(2)
const input = JSON.parse(readFileSync(0, 'utf8'))
const { solve } = await import(pathToFileURL(modulePath))
if (typeof solve !== 'function') throw new Error('Module must export solve(input).')
const actual = await solve(input)
const serialized = JSON.stringify(actual, (key, value) => {
  if (['undefined', 'function', 'symbol'].includes(typeof value) ||
      (typeof value === 'number' && !Number.isFinite(value))) {
    throw new Error('solve must return a JSON value.')
  }
  return value
})
writeFileSync(outputPath, serialized, { flag: 'wx' })
