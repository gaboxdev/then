// what Codex runs, run as Codex runs it: `node codex/hook.ts` with the event on stdin. Not named `.test`, so
// `claude plugin test`, which cannot load Node's own modules, leaves it alone:
//   node --test codex/hook.check.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
if (major < 23 || (major === 23 && minor < 6)) {
  console.error(`codex/hook.ts needs Node 23.6 or newer to run as it is; this is ${process.versions.node}`)
  process.exit(1)
}

const HOOK = fileURLToPath(new URL('./hook.ts', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'then-codex-'))
after(() => rmSync(home, { recursive: true, force: true }))

const run = input => {
  const out = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' })
  assert.equal(out.status, 0, out.stderr)
  return out.stdout
}
// one session's events, and the offer it leaves in the mailbox
const session = id => {
  const file = join(home, 'then', `${id}.offer.json`)
  return {
    send(event) {
      const out = run(JSON.stringify({ session_id: id, transcript_path: join(home, 'sessions', '2026', '12', '23', `rollout-${id}.jsonl`), ...event }))
      return out ? JSON.parse(out) : null
    },
    offer: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null),
  }
}
const REPLY = 'Listo.\n\n<then>\n1|Probar|abrir y revisar|low\n2*|Subir a main|solo lo mío|med\n3!|Publicar|la web de todos|med\n4|Dejarlo así|nada más|none\n</then>'
const stop = said => ({ hook_event_name: 'Stop', last_assistant_message: said })
const prompt = text => ({ hook_event_name: 'UserPromptSubmit', prompt: text })
const context = out => out?.hookSpecificOutput?.additionalContext ?? null

test('the rule goes in when a session starts', () => {
  const rule = context(session('inicio').send({ hook_event_name: 'SessionStart' }))
  assert.match(rule, /^# Then/)
  // Onza Deck hides the raw block only while no row carries the mark
  assert.doesNotMatch(rule, /!/)
})

test('a reply with its block is published, and one pick takes it', () => {
  const s = session('turno')
  assert.equal(s.send(stop(REPLY)), null)
  const offer = s.offer()
  assert.deepEqual([offer.v, offer.provider, offer.suggested, offer.options.length], [1, 'codex', 2, 4])
  assert.deepEqual(offer.options[2], { title: 'Publicar', detail: 'la web de todos', usage: 'medium', risky: true })
  const said = context(s.send(prompt('la 2 pero sin commit')))
  assert.match(said, /picked option 2 .*«Subir a main».*Do that now\. They added: «pero sin commit»/)
  assert.deepEqual(s.offer(), { v: 1, provider: 'codex', id: null })
  assert.equal(s.send(prompt('la 2')), null)
})

test('a step that is hard to undo goes with its own words', () => {
  const s = session('riesgo')
  s.send(stop(REPLY))
  const said = context(s.send(prompt('3')))
  assert.match(said, /go-ahead for that and nothing wider/)
  assert.doesNotMatch(said, /Do that now/)
})

test('the free row with no words adds nothing to the options picked with it', () => {
  const s = session('mezcla')
  s.send(stop(REPLY))
  assert.match(context(s.send(prompt('+1 5'))), /picked option 1 /)
})

test('what is not a pick goes on as it is, and ends the offer', () => {
  for (const text of ['todo a producción', '1. arregla X\n2. arregla Y', '2 o 3', '5']) {
    const s = session('libre')
    s.send(stop(REPLY))
    assert.equal(s.send(prompt(text)), null, text)
    assert.equal(s.offer().id, null, text)
  }
})

test('a turn that forgot its options is sent back once; a question or an empty reply is not', () => {
  const s = session('olvido')
  assert.equal(s.send(stop('Listo.')).decision, 'block')
  assert.equal(s.send({ ...stop('Listo.'), stop_hook_active: true }), null)
  assert.equal(s.send(stop('¿Cuál base uso?')), null)
  assert.equal(s.send(stop('')), null)
  assert.equal(s.offer().id, null)
})

test('what it cannot read does not hold the turn', () => {
  assert.equal(run('{no es json'), '')
})
