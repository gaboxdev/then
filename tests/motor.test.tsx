import { expect, mock, test } from 'claude-code/testing'

import { escapeBand, typedPicks } from '../hooks/register'

// what happens around an offer: how a key, a click, a phone or another app picks from it, and what clears it
const block = (rows: string[]) => `Listo.\n\n<then>\n${rows.join('\n')}\n</then>`
const REPLY = block(['1|Correr las pruebas|que nada falle|low', '2*|Subir mis cambios|solo lo mío|med', '3|Escribir un chequeo|en cada push|high', '4|Dejarlo así|no falta nada|none'])
const RISKY = block(['1|Correr las pruebas|que nada falle|low', '2*|Subir mis cambios|solo lo mío|med', '3!|Publicar en producción|sale a todos|high', '4|Dejarlo así|no falta nada|none'])
const BAND = { plugin: 'then', component: 'AbovePrompt', requestId: 'band', surface: 'terminal', props: { hasSurvey: false, isWorking: false, maxRows: 24, bodyColumns: 120 } }
const TRANSCRIPT = '/Users/ana/.claude/projects/-Users-ana-app/abc-123.jsonl'
const OFFER = '/Users/ana/.claude/then/abc-123.offer.json'
const PICK = '/Users/ana/.claude/then/abc-123.pick.json'
const ES = { options: { language: 'español' } } as const

type Sent = { text: string; context: string; origin: string }
type World = {
  reply: string
  box: { text: string; cursor: number }
  sent: Sent[]
  files: Record<string, string>
  stored: string[]
  rang: number
  surfaces: string[]
  // how the engine answers a submit: `drop` refuses it, `throw` fails it
  door: 'open' | 'drop' | 'throw'
  isFillable: boolean
  plan: Record<string, unknown>
  // the offer the engine put back by itself, as a rewind does: what the mod reads until it writes another
  rewound: { value: unknown; version?: number } | null
  clock: ReturnType<typeof mock.clock>
}

// the engine beneath the mod, with a prompt box, a disk and a clock that move only as the test says
function engine(on: any, env: Record<string, string> = {}): World {
  // on Windows the engine hands these hooks the path resolved there (`C:\Users\ana\…`)
  const key = (p: string) => p.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/')
  const w: World = { reply: REPLY, box: { text: '', cursor: 0 }, sent: [], files: {}, stored: [], rang: 0, surfaces: ['terminal'], door: 'open', isFillable: true, plan: {}, rewound: null, clock: mock.clock(on, { now: 1000 }) }
  mock.env(on, env)
  on('command.register', () => ({ value: { command: 'then' } }))
  on('command.run', () => ({ text: 'engine' }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.end', (_: unknown, e: { sessionId: string }) => ({ sessionId: e.sessionId }))
  on('session.info', () => ({ value: { transcriptPath: TRANSCRIPT } }))
  on('session.id', () => ({ value: 'abc-123' }))
  on('session.surfaces', () => ({ value: w.surfaces }))
  on('config.list', () => ({ value: [] }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', (_: unknown, e: { key: string }) => {
    w.stored.push(e.key)
    return { value: undefined }
  })
  on('tool.call', () => ({ result: 'engine' }))
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: w.reply, toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', () => ({ text: '' }))
  on('classic.Stop', () => ({}))
  on('audio.play', () => {
    w.rang += 1
    return { value: undefined }
  })
  on('process.run', () => {
    w.rang += 1
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    w.files[key(e.path)] = e.text
    return { value: undefined }
  })
  on('fs.read', (_: unknown, e: { path: string }) => {
    if (!(key(e.path) in w.files)) throw new Error('ENOENT')
    return { value: w.files[key(e.path)] }
  })
  on('fs.remove', (_: unknown, e: { path: string }) => {
    if (!(key(e.path) in w.files)) throw new Error('ENOENT')
    delete w.files[key(e.path)]
    return { value: undefined }
  })
  on('prompt.read', () => ({ value: w.box }))
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    if (!w.isFillable) return { isFilled: false, refusal: 'dialog' }
    w.box = { text: e.text, cursor: e.text.length }
    return { isFilled: true, ...w.box }
  })
  on('prompt.edit', (_: unknown, e: { text: string; start: number; end: number; inputText: string }) => ({ text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length }))
  on('prompt.change', (_: unknown, e: { text: string; cursor: number }) => ({ text: e.text, cursor: e.cursor }))
  on('prompt.submit', (_: unknown, e: { text: string; context?: readonly string[]; origin: { kind: string } }) => {
    if (w.door === 'throw') throw new Error('no')
    if (w.door === 'drop') return { drop: 'a limit' }
    w.sent.push({ text: e.text, context: (e.context ?? []).join(' '), origin: e.origin.kind })
    return { text: e.text, context: e.context }
  })
  on('prompt.compose', () => ({ sections: [] }))
  on('ui.key', () => ({}))
  // plan-progress's state as a test holds it; the mod's own goes on to the kit's store
  on('state.get', async (_: unknown, e: { plugin: string; key: string }, next: (e: unknown) => any) => {
    if (e.plugin === 'plan-progress' && e.key in w.plan) return { value: { value: w.plan[e.key], version: 1 } }
    const held = await next(e)
    if (!w.rewound || e.plugin !== 'then' || e.key !== 'offer') return held
    w.rewound.version ??= held.value.version
    return w.rewound.version === held.value.version ? { value: { ...held.value, value: w.rewound.value } } : held
  })
  on('ui.render', ($: any, e: any) => {
    const { Box } = $.ui.resolve(e)

    return <Box />
  })
  return w
}

const start = ($: any, how: object = {}) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true, ...how })
async function step($: any) {
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 })
  for await (const chunk of stream) void chunk
  await stream.result
}
const stop = ($: any, said: string, more: object = {}) => $.classic.Stop({ stop_hook_active: false, transcript_path: TRANSCRIPT, session_id: 'abc-123', last_assistant_message: said, ...more })
// a session with the four options up
async function offered($: any, w: World) {
  await start($)
  await $.turn.start({ turnId: 't1', text: 'hola' })
  await step($)
  await stop($, w.reply)
  return $.ui.mount(BAND)
}
// one key at the prompt, as the editor raises it: `key` says which one it was, and a paste has none
async function type($: any, w: World, text: string, isPaste = false) {
  const { text: was, cursor } = w.box
  w.box = await $.prompt.edit({ origin: { kind: 'composer' }, text: was, cursor, start: cursor, end: cursor, inputText: text, ...(isPaste ? {} : { key: { key: text } }) })
}
async function backspace($: any, w: World) {
  const { text, cursor } = w.box
  w.box = await $.prompt.edit({ origin: { kind: 'composer' }, text, cursor, start: cursor - 1, end: cursor, inputText: '', key: { key: 'backspace' } })
}
async function enter($: any, w: World, kind = 'composer') {
  const { text } = w.box
  w.box = { text: '', cursor: 0 }
  await $.prompt.submit({ text, wait: false, origin: { kind } })
}
const isUp = async (ui: any) => (await ui.find({ type: 'Box', key: 'opcion-1' })) !== undefined
const isTicked = async (ui: any, n: number) => String((await ui.find({ type: 'Button', key: `casilla-${n}` }))?.text).includes('✓')
const idIn = (w: World) => JSON.parse(w.files[OFFER] ?? '{}').id

// ---------- one key ----------

test('a digit alone goes a moment after it is typed, and its row is ticked meanwhile', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await type($, w, '3')
  expect(w.box.text).toBe('3')
  expect(await isTicked(ui, 3)).toBe(true)
  await w.clock.advance(400)
  expect(w.sent.length).toBe(0)
  await w.clock.advance(100)
  expect(w.sent.map(s => s.text)).toEqual(['Opción 3: Escribir un chequeo — en cada push'])
  expect(w.box.text).toBe('')
  expect(await isUp(ui)).toBe(false)
})

test('words typed after the digit stay with it: nothing goes until Enter', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const ch of '2 pero sin commit') await type($, w, ch)
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)
  expect(w.box.text).toBe('2 pero sin commit')
  expect(await isTicked(ui, 2)).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Enter manda la 2 con lo que escribas/ })).not.toBe(undefined)
  await enter($, w)
  expect(w.sent.length).toBe(1)
  expect(w.sent[0]?.context).toContain('picked option 2')
  expect(w.sent[0]?.context).toContain('pero sin commit')
})

test('Backspace takes a digit back, and Enter does not send it twice', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await type($, w, '3')
  await backspace($, w)
  expect(await isTicked(ui, 3)).toBe(false)
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)
  expect(await isUp(ui)).toBe(true)

  // the box changed with no edit (a recalled entry): the digit is not there to be sent
  await type($, w, '3')
  w.box = { text: 'algo de antes', cursor: 13 }
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)

  w.box = { text: '', cursor: 0 }
  await type($, w, '4')
  await enter($, w)
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(1)
  expect(w.sent[0]?.context).toContain('picked option 4')
})

test('a digit does not land on options that arrived after it, nor under a dialog', ES, async ($: any, on: any) => {
  const w = engine(on)
  await offered($, w)
  await type($, w, '1')
  await w.clock.advance(100)
  await step($)
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)

  // the box cannot be written: the digit stays in it for Enter
  w.box = { text: '', cursor: 0 }
  w.isFillable = false
  await type($, w, '1')
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)
  expect(w.box.text).toBe('1')
})

test('a pasted digit is text, not a pick', ES, async ($: any, on: any) => {
  const w = engine(on)
  await offered($, w)
  await type($, w, '4', true)
  await w.clock.advance(5000)
  expect(w.box.text).toBe('4')
  expect(w.sent.length).toBe(0)
})

test('an option hard to undo never goes on one key or one click: it is ticked, and Enter sends it', ES, async ($: any, on: any) => {
  const w = engine(on)
  w.reply = RISKY
  const ui = await offered($, w)
  expect(await ui.find({ type: 'Text', text: /^ 3!$/ })).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /^ 2 $/ })).not.toBe(undefined)
  await type($, w, '3')
  await w.clock.advance(5000)
  expect(w.sent.length).toBe(0)
  expect(w.box.text).toBe('+3')
  expect(await isTicked(ui, 3)).toBe(true)
  expect(await ui.find({ type: 'Text', text: /difícil de deshacer: Enter lo confirma/ })).not.toBe(undefined)
  await enter($, w)
  expect(w.sent[0]?.context).toContain('go-ahead for that and nothing wider')

  await step($)
  await ui.press({ key: 'opcion-btn-3' })
  expect(w.sent.length).toBe(1)
  expect(w.box.text).toBe('+3')
})

test('the rows a draft would pick are read as Enter reads them', () => {
  expect(typedPicks('2 pero sin commit', 4)).toEqual([2])
  expect(typedPicks('2 y 4', 4)).toEqual([2, 4])
  expect(typedPicks('la 2 y la 4', 4)).toEqual([2, 4])
  expect(typedPicks('2 y 5 sube', 4)).toEqual([2, 5])
  expect(typedPicks('5 haz esto', 4)).toEqual([5])
  for (const draft of ['', 'hola 2', '34', '5', 'la quinta', '100% de acuerdo', '3 archivos fallan', '+2']) expect({ draft, picks: typedPicks(draft, 4) }).toEqual({ draft, picks: null })
})

// ---------- one turn a pick ----------

test('two clicks at once send one option, and options brought back can be picked again', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await Promise.all([ui.press({ key: 'opcion-btn-1' }), ui.press({ key: 'opcion-btn-2' })])
  await w.clock.settle()
  expect(w.sent.length).toBe(1)

  await $.command.run({ command: 'then', args: 'otra vez' })
  await ui.press({ key: 'opcion-btn-2' })
  expect(w.sent.length).toBe(2)
})

test('a pick that does not go in leaves the options up, and is not tried again by itself', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const door of ['drop', 'throw'] as const) {
    w.door = door
    w.files[PICK] = JSON.stringify({ id: idIn(w), pick: 2 })
    await w.clock.advance(600)
    expect({ door, up: await isUp(ui), sent: w.sent.length }).toEqual({ door, up: true, sent: 0 })
    // the same pick, still in the mailbox, was for the offer before: it does not go once the door opens
    w.door = 'open'
    await w.clock.advance(2000)
    expect({ door, sent: w.sent.length }).toEqual({ door, sent: 0 })
    w.door = door
    await ui.press({ key: 'opcion-btn-1' })
    expect({ door, up: await isUp(ui), id: idIn(w) }).toEqual({ door, up: true, id: w.clock.now() })
    w.door = 'open'
  }
  await ui.press({ key: 'opcion-btn-2' })
  expect(w.sent.length).toBe(1)
})

// ---------- who answers, and what it says ----------

test('a pick from the phone, an SDK host or Slack is the person too; a notification is not', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  w.box.text = '3'
  await enter($, w, 'task-notification')
  expect(w.sent.at(-1)?.context).toBe('')
  expect(await isUp(ui)).toBe(true)
  for (const kind of ['composer', 'bridge', 'sdk', 'slack-ping']) {
    await step($)
    expect(await isUp(ui)).toBe(true)
    w.box.text = '3'
    await enter($, w, kind)
    expect({ kind, isPick: w.sent.at(-1)?.context.includes('picked option 3'), up: await isUp(ui) }).toEqual({ kind, isPick: true, up: false })
  }
})

test('after row 5 the words are the person\'s own, whatever number they start with', ES, async ($: any, on: any) => {
  const w = engine(on)
  await offered($, w)
  for (const [text, own] of [
    ['todo el flujo está lento, revísalo', 'todo el flujo está lento, revísalo'],
    ['3 cosas: el logo, el menú y el pie', '3 cosas: el logo, el menú y el pie'],
    ['2 y 4 no me sirven, haz otra', '2 y 4 no me sirven, haz otra'],
    ['5 mejor revisa los logs', 'mejor revisa los logs'],
    ['50 usuarios se quejaron', '50 usuarios se quejaron'],
    ['5 commits atrás funcionaba, búscalo', '5 commits atrás funcionaba, búscalo'],
    ['5.2 rompió el login', '5.2 rompió el login'],
  ] as const) {
    await step($)
    w.box = { text: '', cursor: 0 }
    await type($, w, '5')
    expect(w.box.text).toBe('')
    w.box.text = text
    await enter($, w)
    expect(w.sent.at(-1)?.context).toContain(`passed on the options you offered at the end of your last reply and asked for this instead: «${own}»`)
    expect(w.sent.at(-1)?.context).not.toContain('picked option')
  }
  // numbers alone: they changed their mind. And «5» alone says nothing yet
  for (const [text, says] of [['3', 'picked option 3'], ['+2 4', 'picked options 2 and 4']] as const) {
    await step($)
    await type($, w, '5')
    w.box.text = text
    await enter($, w)
    expect(w.sent.at(-1)?.context).toContain(says)
  }
  await step($)
  await type($, w, '5')
  w.box.text = '5'
  await enter($, w)
  expect(w.sent.at(-1)?.context).toBe('')
})

test('ticking a row while writing on the free one goes back to picking', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await type($, w, '5')
  w.box = { text: 'y sube', cursor: 6 }
  await ui.press({ key: 'casilla-2' })
  expect(w.box.text).toBe('+2 y sube')
  await enter($, w)
  expect(w.sent[0]?.context).toContain('picked option 2')
})

test('clearing the box ends picking several: the next click sends its row', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const ch of '+2') await type($, w, ch)
  expect(await isTicked(ui, 2)).toBe(true)
  // the fill a click makes is still a `+` draft
  await $.prompt.change({ text: '+2 3', cursor: 4, origin: { kind: 'plugin', name: 'then' } })
  expect(await isTicked(ui, 2)).toBe(true)
  w.box = { text: '', cursor: 0 }
  await $.prompt.change({ text: '', cursor: 0, origin: { kind: 'clear' } })
  expect(await isTicked(ui, 2)).toBe(false)
  await ui.press({ key: 'opcion-btn-3' })
  expect(w.sent[0]?.text).toContain('Opción 3')
})

test('a row clicked with something written is ticked beside it, not sent without it', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const [text, then, says] of [
    ['2 pero sin commit', '+2 pero sin commit', 'option 2'],
    ['la 4 sin commit', '+4 2 sin commit', 'options 4 and 2'],
    ['sin commit', '+2 sin commit', 'option 2'],
  ] as const) {
    await step($)
    w.box = { text: '', cursor: 0 }
    const before = w.sent.length
    for (const ch of text) await type($, w, ch)
    await ui.press({ key: 'opcion-btn-2' })
    expect({ text, box: w.box.text, sent: w.sent.length }).toEqual({ text, box: then, sent: before })
    expect(await isTicked(ui, 2)).toBe(true)
    await enter($, w)
    expect(w.sent.at(-1)?.context).toContain(`picked ${says}`)
    expect(w.sent.at(-1)?.context).toContain('sin commit')
  }
})

test('unticking the last row leaves only what the person wrote', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const words of ['', 'revisa el login']) {
    w.box = { text: words, cursor: words.length }
    await ui.press({ key: 'casilla-1' })
    expect(await isTicked(ui, 1)).toBe(true)
    await ui.press({ key: 'casilla-1' })
    expect({ words, box: w.box.text, ticked: await isTicked(ui, 1) }).toEqual({ words, box: words, ticked: false })
    expect(await ui.find({ type: 'Text', text: /marcando varias/ })).toBe(undefined)
  }
})

test('the ticks follow a box that changed with no edit: an undo, a recalled entry', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  const change = async (text: string, origin: object) => {
    w.box = { text, cursor: text.length }
    await $.prompt.change({ text, cursor: text.length, origin })
    return Promise.all([1, 2, 3, 4].map(n => isTicked(ui, n)))
  }
  for (const ch of '+2 3') await type($, w, ch)
  expect(await change('+2', { kind: 'undo' })).toEqual([false, true, false, false])
  expect(await change('+1 3', { kind: 'history' })).toEqual([true, false, true, false])
  expect(await change('la 2 y la 4', { kind: 'history' })).toEqual([false, true, false, true])
  expect(await change('hola', { kind: 'history' })).toEqual([false, false, false, false])
  // Then's own fill lands after the ticks it was made from: a second click may be ahead of it
  await ui.press({ key: 'casilla-1' })
  await ui.press({ key: 'casilla-2' })
  expect(await change('+1 hola', { kind: 'plugin', name: 'then' })).toEqual([true, true, false, false])
})

test('a pick said in words lights its rows too, and a quantity lights none', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  for (const ch of 'la 2 y la 4') await type($, w, ch)
  expect([await isTicked(ui, 2), await isTicked(ui, 4)]).toEqual([true, true])
  w.box = { text: '', cursor: 0 }
  for (const ch of '2 y 5 sube') await type($, w, ch)
  expect(await isTicked(ui, 2)).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Enter manda la 2 con lo que escribas/ })).not.toBe(undefined)
  w.box = { text: '', cursor: 0 }
  w.reply = RISKY
  await step($)
  for (const ch of 'quiero 3 colores en la barra') await type($, w, ch)
  expect(await isTicked(ui, 3)).toBe(false)
  await enter($, w)
  expect(w.sent.at(-1)?.context).toBe('')
})

test('the free row ticked beside others, with nothing written, still sends the others', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await ui.press({ key: 'casilla-1' })
  await ui.press({ key: 'opcion-btn-5' })
  expect(w.box.text).toBe('+1 5')
  await enter($, w)
  expect(w.sent[0]?.context).toContain('picked option 1 ')
})

// ---------- what a turn leaves up ----------

// the engine puts back what stood before the pick, id and all
test('after a rewind to before a pick the same options can be picked again', ES, async ($: any, on: any) => {
  const offerThen = { title: 'x', at: 1000, suggested: 2, options: [1, 2, 3, 4].map(n => ({ title: `Opción ${n}`, detail: '' })) }
  const w = engine(on)
  const ui = await offered($, w)
  await ui.press({ key: 'opcion-btn-2' })
  expect(w.sent.length).toBe(1)
  // the turn it started was interrupted: no new options came
  await $.turn.start({ turnId: 't2', text: 'x' })
  w.rewound = { value: offerThen }
  expect(await isUp(ui)).toBe(true)
  w.box.text = '3 pero sin commit'
  await enter($, w)
  expect(w.sent[1]?.context).toContain('picked option 3')
  expect(await isUp(ui)).toBe(false)
})

test('a turn nobody typed that ends with no options takes the old ones down; one that did nothing leaves them', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  expect(idIn(w)).toBe(1000)
  await $.turn.start({ turnId: 't2' })
  await stop($, '')
  expect(await isUp(ui)).toBe(true)
  expect(idIn(w)).toBe(1000)

  await $.turn.start({ turnId: 't3' })
  await $.tool.call({ tool: 'Read' })
  await stop($, 'Terminó la revisión. ¿Qué rama uso?')
  expect(await isUp(ui)).toBe(false)
  expect(idIn(w)).toBeNull()
  await $.command.run({ command: 'then', args: 'otra vez' })
  expect(await isUp(ui)).toBe(true)
})

test('the options of a turn survive a stop that forgot it offered them, as after a reload', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  // the count of the turn starts over, as in a fresh module; the reply still carries its block
  await $.turn.start({ turnId: 't1' })
  await $.tool.call({ tool: 'Read' })
  expect((await stop($, REPLY)).block).toBeUndefined()
  expect(await isUp(ui)).toBe(true)
})

// ---------- the mailbox ----------

test('/then otra vez puts the options back in the mailbox too, and a pick there is sent', ES, async ($: any, on: any) => {
  const w = engine(on)
  await offered($, w)
  w.box.text = 'otra cosa'
  await enter($, w)
  expect(idIn(w)).toBeNull()
  await w.clock.advance(1000)
  await $.command.run({ command: 'then', args: 'otra vez' })
  expect(idIn(w)).toBe(2000)
  w.files[PICK] = JSON.stringify({ id: 2000, pick: 4 })
  await w.clock.advance(600)
  expect(w.sent.at(-1)?.text).toContain('Opción 4')
})

test('a pick from another app counts as confirmed, and one hard to undo says how far it goes', ES, async ($: any, on: any) => {
  const w = engine(on)
  w.reply = RISKY
  await offered($, w)
  w.files[PICK] = JSON.stringify({ id: 1000, pick: 3 })
  await w.clock.advance(600)
  expect(w.sent.map(s => s.text)).toEqual(['Opción 3: Publicar en producción — sale a todos. Confirmado: haz solo eso y di primero qué toca.'])
})

test('a pick from another app does not land while the person writes on the free row', ES, async ($: any, on: any) => {
  const w = engine(on)
  await offered($, w)
  await type($, w, '5')
  expect(idIn(w)).toBeNull()
  w.files[PICK] = JSON.stringify({ id: 1000, pick: 2 })
  await w.clock.advance(2000)
  expect(w.sent.length).toBe(0)
})

test('an offer that came back with the session is in the mailbox from the start', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  expect(w.files[OFFER]).toBe(undefined)
  // no stop yet in this process: a reload, or a session resumed
  await start($)
  expect(idIn(w)).toBe(1000)
  w.files[PICK] = JSON.stringify({ id: 1000, pick: 1 })
  await w.clock.advance(600)
  expect(w.sent[0]?.text).toContain('Opción 1')
})

test('a session left on the free row comes back as options, unless something is written there', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await type($, w, '5')
  const isWriting = async () => (await ui.find({ type: 'Text', text: /Escribiendo lo tuyo/ })) !== undefined
  // a reload in the middle of writing
  w.box = { text: '3 cosas', cursor: 7 }
  await start($)
  expect(await isWriting()).toBe(true)
  expect(idIn(w)).toBeNull()

  w.box = { text: '', cursor: 0 }
  await start($)
  expect(await isWriting()).toBe(false)
  expect(idIn(w)).toBe(1000)
  await type($, w, '3')
  await w.clock.advance(1000)
  expect(w.sent[0]?.text).toContain('Opción 3')
})

test('the offer is kept with the conversation, by every write of it', ES, async ($: any, on: any) => {
  const writes: { key: string; lasts?: string }[] = []
  on('state.set', (_: unknown, e: any, next: (e: unknown) => unknown) => {
    if (e.key === 'offer' || e.key === 'last') writes.push({ key: e.key, lasts: e.options?.lasts ?? e.lasts })
    return next(e)
  })
  const w = engine(on)
  const ui = await offered($, w)
  await type($, w, '5')
  await ui.press({ key: 'casilla-2' })
  await enter($, w)
  await $.command.run({ command: 'then', args: 'otra vez' })
  expect(writes.length > 5).toBe(true)
  expect(writes.filter(x => x.lasts !== 'transcript')).toEqual([])
})

test('a session that ends removes its own two files and nothing else, and keeps the offer for a resume', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  const other = OFFER.replace('abc-123', 'otra')
  w.files[PICK] = JSON.stringify({ id: 1, pick: 1 })
  w.files[other] = '{}'
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'abc-123', resume: { id: 'abc-123' } })
  expect(Object.keys(w.files)).toEqual([other])
  expect(await isUp(ui)).toBe(true)
  // nothing is watched any more
  w.files[PICK] = JSON.stringify({ id: 1000, pick: 1 })
  await w.clock.advance(2000)
  expect(w.sent.length).toBe(0)
})

// ---------- where nobody sees a band ----------

const compose = ($: any, w: World, traits: string[]) => $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: w.surfaces, tools: [], outputStyle: null, traits })
const HEADLESS = { surface: null, isInteractive: false }

test('a script run gets no rule, no reminder, no sound and no mailbox', ES, async ($: any, on: any) => {
  const w = engine(on, { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' })
  w.surfaces = []
  await start($, HEADLESS)
  expect((await compose($, w, ['print'])).sections).toEqual([])
  await $.turn.start({ turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect((await stop($, 'Hecho.')).block).toBeUndefined()
  await step($)
  await stop($, REPLY)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: REPLY })
  expect(w.rang).toBe(0)
  expect(w.files).toEqual({})
})

test('the desktop app keeps the rule before it draws, and a terminal keeps everything', ES, async ($: any, on: any) => {
  const w = engine(on, { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' })
  w.surfaces = []
  await start($, HEADLESS)
  expect((await compose($, w, ['print'])).sections.length).toBe(1)
  w.surfaces = ['terminal']
  expect((await compose($, w, [])).sections.length).toBe(1)
  await $.turn.start({ turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(String((await stop($, 'Hecho.')).block)).toContain('<then>')
})

// ---------- one sound an ending ----------

test('a turn plan-progress already rang for does not ring twice', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  const bar = (state: string, endedAt: number | null = null) => ({ id: 'b1', state, endedAt })
  const rings = async (before: unknown[], after: unknown[], prefs: unknown = null) => {
    w.rang = 0
    w.plan = { plans: before, prefs }
    await $.turn.start({ turnId: 't1' })
    await step($)
    await stop($, REPLY)
    w.plan.plans = after
    await $.turn.complete({ turnId: 't1', reason: 'answer', answer: REPLY })
    return w.rang
  }
  await w.clock.advance(60_000)
  const now = w.clock.now()
  expect(await rings([], [])).toBe(1)
  expect(await rings([bar('running')], [bar('done', now - 1000)])).toBe(0)
  // long closed, or never dated
  expect(await rings([], [bar('done', now - 11_000)])).toBe(1)
  expect(await rings([], [bar('done')])).toBe(1)
  // plan-progress with its sounds off rang nothing
  expect(await rings([], [bar('done', now - 1000)], { sounds: false })).toBe(1)
  // a bar this stop turned to a question rang; one that was already waiting did not
  expect(await rings([bar('running')], [bar('needs_input')])).toBe(0)
  expect(await rings([bar('needs_input')], [bar('needs_input')])).toBe(1)
  // nor do a subagent's bar and the mod's own of agents, which change without a sound
  expect(await rings([], [{ ...bar('done', now - 1000), byAgent: 'a1' }])).toBe(1)
  expect(await rings([{ ...bar('running'), id: 'agents:auto' }], [{ ...bar('needs_input'), id: 'agents:auto' }])).toBe(1)
})

test('a bar Claude moved just before its closing reply rang for that ending, however long the reply took', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  const bar = (state: string, endedAt: number | null = null) => ({ id: 'b1', state, endedAt })
  // the turn's requests, each with the bar as its calls leave it a moment later
  const rings = async (...states: string[]) => {
    w.rang = 0
    w.plan = { plans: [bar('running')] }
    await $.turn.start({ turnId: 't1' })
    for (const state of states) {
      await step($)
      await w.clock.advance(1000)
      w.plan.plans = [bar(state, state === 'done' ? w.clock.now() : null)]
      await w.clock.advance(30_000)
    }
    await step($)
    await w.clock.advance(30_000)
    await stop($, REPLY)
    await $.turn.complete({ turnId: 't1', reason: 'answer', answer: REPLY })
    return w.rang
  }
  expect(await rings('running')).toBe(1)
  for (const state of ['done', 'needs_input', 'error']) expect({ state, rang: await rings(state) }).toEqual({ state, rang: 0 })
  // one that failed or waited much earlier, with more work after it, is not how the turn ended
  for (const state of ['needs_input', 'error']) expect({ state, rang: await rings(state, state) }).toEqual({ state, rang: 1 })
})

// ---------- commands ----------

test('/then estado tells how it is set and changes nothing', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  const run = async (args: string) => (await $.command.run({ command: 'then', args })).text as string
  expect(await run('estado')).toBe('Then está prendido · tema consumo · color azul · sonido prendido · idioma español. /then off lo apaga.')
  expect(w.stored).toEqual([])
  await run('off')
  await run('tema color')
  await run('color violeta')
  await run('sonido off')
  expect(await run('status')).toBe('Then está apagado · tema color · color violeta · sonido apagado · idioma español. /then on lo prende.')
  // with no word it is still the switch
  await run('')
  expect(await run('estado')).toContain('está prendido')
})

test('/then otra vez keeps the options on screen, and shows none while Then is off', ES, async ($: any, on: any) => {
  const w = engine(on)
  const ui = await offered($, w)
  await ui.press({ key: 'opcion-btn-1' })
  w.reply = RISKY
  await step($)
  const run = async (args: string) => (await $.command.run({ command: 'then', args })).text as string
  for (let i = 0; i < 2; i++) {
    await run('otra vez')
    expect((await ui.find({ type: 'Box', key: 'opcion-3' }))?.text).toContain('Publicar en producción')
  }
  await run('off')
  await stop($, '')
  expect(await run('otra vez')).toContain('Then apagado')
  expect(idIn(w)).toBeNull()
  w.box.text = 'la 3'
  await enter($, w)
  expect(w.sent.at(-1)?.context).toBe('')
})

test('/then sonido changes only with a word that says so', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  const run = async (args: string) => (await $.command.run({ command: 'then', args })).text as string
  for (const [arg, says, rang] of [['', 'suena', 0], ['estado', 'suena', 0], ['apagado', 'ya no suena', 0], ['', 'ya no suena', 0], ['fuerte', 'ya no suena', 0], ['prendido', 'Then suena', 1], ['off', 'ya no suena', 0], ['on', 'Then suena', 1]] as const) {
    w.rang = 0
    expect({ arg, says: (await run(`sonido ${arg}`)).includes(says), rang: w.rang }).toEqual({ arg, says: true, rang })
  }
  expect(w.stored).toEqual(['sound', 'sound', 'sound', 'sound'])
})

// ---------- Esc ----------

// the kit raises no `ui.key` and its `$` holds no state, so this is the hook's own body over a state of the test's: the
// key itself is checked by hand in a terminal
test('Esc puts the band away only with the box empty, and leaves the free row first', async () => {
  const state: Record<string, unknown> = {}
  let text = ''
  let version = 0
  const $: any = {
    state: {
      get: async (ref: { key: string }) => ({ value: state[ref.key], version }),
      set: async (ref: { key: string }, value: unknown) => {
        state[ref.key] = value
        return { isSet: true, version: ++version }
      },
    },
    prompt: { read: async () => ({ text, cursor: text.length }) },
  }
  const esc = async (isShown = true) => {
    const took = await escapeBand($, isShown)
    for (let i = 0; i < 100; i++) await Promise.resolve()
    return took
  }
  const OFFERED = { title: '¿Cómo seguimos?', at: 1, options: [{ title: 'Una', detail: '' }] }
  state.offer = { ...OFFERED, isFree: true }
  // a draft, or no band on screen (a turn is running): the key is not ours
  text = 'hola'
  expect(await esc()).toBe(false)
  text = ''
  expect(await esc(false)).toBe(false)
  expect(state.offer).toEqual({ ...OFFERED, isFree: true })

  expect(await esc()).toBe(true)
  expect(state.offer).toEqual({ ...OFFERED, isFree: false })
  expect(await esc()).toBe(true)
  expect(state.offer).toBeNull()
  // it can come back with /then otra vez, and with nothing up Esc is the prompt's again
  expect(state.last).toEqual({ ...OFFERED, isFree: false })
  expect(await esc()).toBe(false)
})

test('the header says Esc only where it works and fits', ES, async ($: any, on: any) => {
  const w = engine(on)
  await (await offered($, w)).unmount()
  for (const [surface, bodyColumns, says] of [['terminal', 120, true], ['terminal', 50, false], ['desktop', 120, false]] as const) {
    const ui = await $.ui.mount({ ...BAND, surface, props: { ...BAND.props, bodyColumns } })
    expect({ surface, bodyColumns, says: (await ui.find({ type: 'Text', text: /Esc = quitar/ })) !== undefined }).toEqual({ surface, bodyColumns, says })
    await ui.unmount()
  }
})
