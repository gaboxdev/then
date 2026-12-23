import type { ConfigRow, On, RenderSurface } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'

// the engine a test puts beneath the mod, for new tests: everything Then calls answers as a session would, and what it
// did is written down in the world `engine` returns. Not named `.test`, so it is no test of its own

const ROWS = ['1|Correr las pruebas|que nada falle|low', '2*|Subir mis cambios|solo lo mío|med', '3|Escribir un chequeo|en cada push|high', '4|Dejarlo así|no falta nada|none']
export const REPLY = `Listo.\n\n<then>\n${ROWS.join('\n')}\n</then>`

export const BAND = {
  plugin: 'then',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'terminal',
  viewport: { columns: 105, rows: 40, isFullscreen: true },
  props: { hasSurvey: false, isWorking: false, isCollapsed: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

export type World = {
  // what a test may set: the main loop's reply, the rows of /config, what the plugin's store holds, what draws the session
  reply: string
  config: Pick<ConfigRow, 'key' | 'value'>[]
  store: Record<string, unknown>
  surfaces: RenderSurface[]
  // what the mod did
  sent: { text: string; context: string }[]
  rang: number
  stops: number
  clock: MockClock
}

export function engine(on: On, given: Partial<Pick<World, 'config' | 'store'>> = {}): World {
  const w: World = { reply: REPLY, config: [], store: {}, surfaces: ['terminal'], sent: [], rang: 0, stops: 0, clock: mock.clock(on, { now: 1000 }), ...given }
  let box = ''
  on('command.register', () => ({ value: { command: 'then' } }))
  on('command.run', () => ({ text: 'engine' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: w.surfaces }))
  on('config.list', () => ({ value: w.config as ConfigRow[] }))
  on('config.set', (_, e) => ({ value: e.value }))
  on('store.get', (_, e) => ({ value: w.store[e.key] }))
  on('store.set', (_, e) => {
    w.store[e.key] = e.value
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    delete w.store[e.key]
    return { value: undefined }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: w.reply, toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', () => ({ result: 'engine' }))
  on('classic.Stop', () => {
    w.stops += 1
    return {}
  })
  // the chime: the engine's player, or on Windows the one program Then runs
  on('audio.play', () => {
    w.rang += 1
    return { value: undefined }
  })
  on('process.run', () => {
    w.rang += 1
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.compose', () => ({ sections: [] }))
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: box, cursor: box.length }
  })
  on('prompt.submit', (_, e) => {
    w.sent.push({ text: e.text, context: (e.context ?? []).join(' ') })
    return { text: e.text, context: e.context }
  })
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)

    return <Box />
  })
  return w
}

export const run = async ($: Engine, args: string) =>
  (await $.command.run({ command: 'then', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 105 } })).text

export const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

// one step of the main loop, or of a subagent's, read through as the engine reads it
export async function offer($: Engine, agentId?: string) {
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1, ...(agentId ? { agentId } : {}) })
  for await (const chunk of stream) void chunk
  await stream.result
}
