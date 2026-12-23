import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { BAND, REPLY, engine, offer, run, start } from './kit'

// when Then steps in and when it stays out: the rule it adds, the turn it sends back (a whole model call), what it takes
// for the person's answer, and the choices it has to remember
const ES = { options: { language: 'español' } } as const

const turn = ($: Engine, agentId?: string) => $.turn.start({ turnId: 't1', text: 'hola', ...(agentId ? { agentId } : {}) })
// what the tool is asked does not matter here, only that it was called
const work = ($: Engine, tool = 'Bash', agentId?: string) => $.tool.call({ tool, ...(agentId ? { agentId } : {}) } as never)
const done = ($: Engine, agentId?: string) => $.turn.complete({ turnId: 't1', reason: 'answer', answer: REPLY, durationMs: 1, isAborted: false, ...(agentId ? { agentId } : {}) })
const stop = ($: Engine, said: string, isAgain = false) => $.classic.Stop({ stop_hook_active: isAgain, last_assistant_message: said })
const write = ($: Engine, text: string, more: object = {}) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...more })
const compose = async ($: Engine) =>
  (await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })).sections.map(s => s.id)

// the band as it is drawn right now: its first option's text and pill colours, or null when it is not up
async function band($: Engine, props: object = {}) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props } })
  const title = await ui.find({ type: 'Text', text: /Correr las pruebas/ })
  const pill = await ui.find({ type: 'Text', text: /^ 1 $/ })
  await ui.unmount()
  return title ? { ink: title.props.color, pill: pill?.props.backgroundColor } : null
}
// a turn that ends with its options up, chime included
async function offered($: Engine) {
  await turn($)
  await offer($)
  await stop($, REPLY)
  await done($)
}

// ---------- on and off ----------

test('off means off: no rule, no band, no reminder, no sound; and on brings all of it back', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  const all = async () => {
    w.rang = 0
    await offered($)
    const isUp = (await band($)) !== null
    await turn($)
    await work($)
    return { rule: await compose($), isUp, rang: w.rang, isSentBack: (await stop($, 'Hecho.')).block !== undefined }
  }
  const ON = { rule: ['then:rules'], isUp: true, rang: 1, isSentBack: true }
  expect(await all()).toEqual(ON)
  await run($, 'off')
  expect(await all()).toEqual({ rule: [], isUp: false, rang: 0, isSentBack: false })
  await run($, 'on')
  // a block Claude still wrote while it was off is not kept for later
  expect(await band($)).toBeNull()
  expect(await all()).toEqual(ON)
})

test('turning it off takes the band down for good, not only while it is off', ES, async ($, on) => {
  engine(on)
  await start($)
  await offered($)
  await run($, 'off')
  await run($, 'on')
  expect(await band($)).toBeNull()
  // they are set aside, not lost
  await run($, 'otra vez')
  expect(await band($)).not.toBeNull()
})

// ---------- what a new session remembers ----------

test('what the person chose is saved, and a new session honours it', { options: { language: 'español', theme: 'usage' } }, async ($, on) => {
  const w = engine(on)
  await start($)
  await run($, 'color violeta')
  await run($, 'tema color')
  await run($, 'sonido off')
  await run($, 'off')
  expect(w.store).toEqual({ color: 'violet', theme: 'color', sound: false, isOn: false })
  await run($, 'color normal')
  expect('color' in w.store).toBe(false)
})

test('a session that starts with choices saved is drawn and heard as chosen', ES, async ($, on) => {
  const w = engine(on, { store: { color: 'violet', theme: 'color', sound: false } })
  await start($)
  await offered($)
  expect(w.rang).toBe(0)
  expect((await band($))?.pill).toBe('#7858ca')
  expect(await run($, 'estado')).toContain('prendido · tema color · color violeta · sonido apagado')
})

test('a session that starts with Then saved as off stays off', ES, async ($, on) => {
  engine(on, { store: { isOn: false } })
  await start($)
  await offered($)
  expect(await compose($)).toEqual([])
  expect(await band($)).toBeNull()
})

test('options that come back with a session are not drawn if Then was turned off in another one', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  await offered($)
  w.store.isOn = false
  await start($)
  expect(await band($)).toBeNull()
})

test('a saved choice it cannot read is as if there were none', ES, async ($, on) => {
  engine(on, { store: { color: 'fucsia', theme: 'arcoíris', sound: 'sí', isOn: null } })
  await start($)
  expect(await run($, 'estado')).toContain('prendido · tema consumo · color azul · sonido prendido')
})

test('the band follows the language and the light or dark theme of Claude Code', async ($, on) => {
  const w = engine(on, { config: [{ key: 'language', value: 'spanish' }, { key: 'theme', value: 'light' }] })
  await start($)
  expect(await run($, 'estado')).toContain('Then está prendido')
  await offered($)
  expect((await band($))?.ink).toBe('#222226')
  // a theme changed in the middle of a session
  await $.config.set({ key: 'theme', value: 'dark', previous: 'light', provider: { plugin: 'engine' }, origin: { kind: 'composer' } } as never)
  expect((await band($))?.ink).toBe('#F0EEFC')

  w.config = []
  await start($)
  expect(await run($, 'status')).toContain('Then is on')
})

// ---------- the turn that forgot its options ----------

test('a turn is sent back only when it worked or answered something, forgot its options, and was not asking', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  const isSentBack = async (said: string, before: () => Promise<unknown> = async () => {}, isAgain = false) => {
    await turn($)
    await before()
    const heard = w.stops
    const { block } = await stop($, said, isAgain)
    // the hooks beneath hear every stop but the one that is no end
    expect(w.stops - heard).toBe(block === undefined ? 1 : 0)
    return block !== undefined
  }
  expect(await isSentBack('Hecho.')).toBe(true)
  expect(await isSentBack('', () => work($))).toBe(true)
  // nothing done and nothing said
  expect(await isSentBack('')).toBe(false)
  // the reply already is one that was sent back
  expect(await isSentBack('Hecho.', () => work($), true)).toBe(false)
  // it waits for the person's own answer
  expect(await isSentBack('Dos caminos. ¿Cuál prefieres? ', () => work($))).toBe(false)
  // bold, a bracket or a quote may close the question
  for (const said of ['**¿Cuál prefieres?**', 'Falta algo (¿lo subo?)', '«¿Lo subo?»']) expect({ said, isSentBack: await isSentBack(said, () => work($)) }).toEqual({ said, isSentBack: false })
  expect(await isSentBack('Listo con lo que elegiste.', () => work($, 'AskUserQuestion'))).toBe(false)
  // the options came with an earlier step of the turn
  expect(await isSentBack('Listo.', () => offer($))).toBe(false)
  // and none of that carries over to the next turn
  expect(await isSentBack('Hecho.')).toBe(true)
})

test('a turn is sent back once, even if the engine does not say it is coming back', ES, async ($, on) => {
  engine(on)
  await start($)
  await turn($)
  await work($)
  expect((await stop($, 'Hecho.')).block).not.toBeUndefined()
  expect((await stop($, 'Hecho.')).block).toBeUndefined()
})

test('a subagent is not the turn: its reply, its tools, its start and its end change nothing', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  await turn($)
  await offer($, 'a1')
  expect(await band($)).toBeNull()
  await work($, 'Bash', 'a1')
  expect((await stop($, '')).block).toBeUndefined()

  await offer($)
  await turn($, 'a1')
  await done($, 'a1')
  expect(w.rang).toBe(0)
  // the turn still knows it offered
  expect((await stop($, 'Listo.')).block).toBeUndefined()
  await done($)
  expect(w.rang).toBe(1)
})

// ---------- when the band is up ----------

test('the band leaves the room to a turn that runs and to a survey, and comes back after', ES, async ($, on) => {
  engine(on)
  await start($)
  await offered($)
  expect(await band($, { isWorking: true })).toBeNull()
  expect(await band($, { hasSurvey: true })).toBeNull()
  expect(await band($)).not.toBeNull()
})

test('the ✕ takes the band down', ES, async ($, on) => {
  engine(on)
  await start($)
  await offered($)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'then-cerrar' })
  await ui.unmount()
  expect(await band($)).toBeNull()
})

test('a command and a message the person did not write leave the options up; their own ends them', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  await offered($)
  await write($, '3', { command: { name: 'compact', args: '3' } })
  await write($, '3', { isMeta: true })
  await write($, '3', { origin: { kind: 'scheduled-trigger' } })
  expect(w.sent.map(s => s.context)).toEqual(['', '', ''])
  expect(await band($)).not.toBeNull()
  await write($, 'gracias')
  expect(await band($)).toBeNull()
})

test('a 5 with nothing after it goes as it was typed', ES, async ($, on) => {
  const w = engine(on)
  await start($)
  await offered($)
  await write($, '5')
  await offered($)
  await write($, '5 mejor revisa los logs')
  expect(w.sent.map(s => s.context.includes('asked for this instead: «mejor revisa los logs»'))).toEqual([false, true])
  expect(w.sent[0]).toEqual({ text: '5', context: '' })
})

test('a turn sent back names the plan-progress bars still open, which that stop kept from being asked about', ES, async ($, on) => {
  let plans: unknown = []
  on('state.get', (_, e, next) => (e.plugin === 'plan-progress' && e.key === 'plans' ? ({ value: { value: plans, version: 1 } } as never) : next(e)))
  engine(on)
  await start($)
  const sentBack = async (bars: unknown) => {
    plans = bars
    await turn($)
    await work($)
    return (await stop($, 'Hecho.')).block
  }
  const plain = await sentBack([])
  expect(plain).toContain('and nothing else')
  // closed, waiting on the person, a subagent's or the mod's own: none of them is Claude's to move now
  expect(await sentBack([{ id: 'a', state: 'done' }, { id: 'b', state: 'needs_input' }, { id: 'c', state: 'running', byAgent: 'x' }, { id: 'agents:auto', state: 'running' }])).toBe(plain)
  const named = await sentBack([{ id: 'login', state: 'running' }, { id: 'docs', state: 'running' }])
  expect(named).toContain('up to date if that work is over: login, docs.')
  expect(named).toContain('<then> block of 4 options')
  // the bars are a call to make, so the options are not all there is to do
  expect(named).not.toContain('nothing else')
  // a state it cannot read is no reason to keep the reminder
  expect(await sentBack(7)).toBe(plain)
})
