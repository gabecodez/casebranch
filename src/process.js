import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function run(program, args, cwd, { timeout = 30_000, input, encoding = 'utf8' } = {}) {
  return spawnSync(program, args, {
    cwd, input, timeout, encoding, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
  })
}

export function output(result) {
  return [result.error?.message, result.stderr?.toString().trim(), result.stdout?.toString().trim()]
    .filter(Boolean).join('\n').slice(0, 4000)
}

const noHooks = ['-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null')]

export function git(repo, ...args) {
  return run('git', [...noHooks, ...args], repo)
}

export function gitPatch(repo, base, candidate) {
  return run('git', [...noHooks, 'diff', '--binary', '--full-index', '--no-ext-diff', '--no-textconv',
    '--src-prefix=a/', '--dst-prefix=b/', base, candidate], repo, { encoding: null })
}

export function gitText(repo, ...args) {
  const result = git(repo, ...args)
  if (result.status !== 0) throw new Error('git ' + args[0] + ' failed: ' + output(result))
  return result.stdout.trim()
}

export function temporaryDirectory(prefix, use) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), prefix))
  try {
    return use(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export function withWorktree(repo, base, use) {
  return temporaryDirectory('casebranch-tree-', directory => {
    const checkout = join(directory, 'checkout')
    gitText(repo, 'worktree', 'add', '--quiet', '--detach', checkout, base)
    try {
      return use(checkout)
    } finally {
      gitText(repo, 'worktree', 'remove', '--force', checkout)
    }
  })
}
