// every check this repo has, at once: node scripts/verificar.mjs
// Then hangs from an engine that changes with each Claude Code release, so it is run before a push and after each update
// of Claude Code, even with nothing changed here. It ends with 1 if anything fails
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// one line for the shell, which on Windows is what finds `claude` when it is a .cmd; the folder goes as `cwd`, so a
// path with spaces needs no quotes
const run = command =>
  new Promise(resolve => {
    const child = spawn(command, { cwd: ROOT, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (out += chunk))
    child.on('error', error => resolve({ isOk: false, out: String(error) }))
    child.on('close', code => resolve({ isOk: code === 0, out }))
  })

// a version nobody can read about: it went out twice with no notes
const changelog = async () => {
  const { version } = JSON.parse(readFileSync(`${ROOT}/.claude-plugin/plugin.json`, 'utf8'))
  const isOk = readFileSync(`${ROOT}/CHANGELOG.md`, 'utf8').split(/\r?\n/).some(line => line === `## ${version}` || line.startsWith(`## ${version} `))
  return { isOk, out: isOk ? '' : `CHANGELOG.md no tiene una sección «## ${version}», la versión de plugin.json.` }
}

const CHECKS = {
  'manifiesto y tipos': () => run('claude plugin validate . --strict'),
  pruebas: () => run('claude plugin test .'),
  'hook de Codex': () => run('node --test codex/hook.check.mjs'),
  'notas de la versión': changelog,
}

const results = await Promise.all(
  Object.entries(CHECKS).map(async ([name, check]) => {
    const { isOk, out } = await check().catch(error => ({ isOk: false, out: String(error) }))
    console.log(`${isOk ? '✓' : '✗'} ${name}`)
    return { name, isOk, out }
  }),
)
const failed = results.filter(r => !r.isOk)
for (const { name, out } of failed) console.log(`\n--- ${name} ---\n${out.split(/\r?\n/).filter(line => !line.startsWith('(pass)')).join('\n').trim()}`)
console.log(failed.length === 0 ? '\nTodo bien.' : `\nFalló: ${failed.map(r => r.name).join(', ')}.`)
process.exitCode = failed.length === 0 ? 0 : 1
