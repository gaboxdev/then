import { expect, mock, test } from 'claude-code/testing'

import { cellsOf, clustersOf, fitCells, windowOf } from '../hooks/cells'
import { planRows, rowsOf, stripRows } from '../hooks/register'
import { ratio, rowsDrawn, textOf, widthOf } from './drawing'

// how the band is drawn: that it lines up and reads at every width, on every surface, in both themes and modes
const block = (rows: string[]) => `Listo.\n\n<then>\n${rows.join('\n')}\n</then>`
const USUAL = block([
  '1|Correr las pruebas del panel de Git|verifica que nada se rompa antes de subir los cambios|low',
  '2*|Subir mis cambios|commit y push solo de lo mío, sin lo ajeno|med',
  '3!|Publicar la versión en producción|sale a todos los usuarios de una vez|high',
  '4|Dejarlo así por ahora|no falta nada para seguir|none',
])
const SHORT = block(['1|Correr las pruebas|que nada falle|low', '2*|Subir mis cambios|solo lo mío|med', '3|Escribir un chequeo|en cada push|high', '4|Dejarlo así|no falta nada|none'])
const MIXED = block(['1|🚀 Publicar la versión 2.0|arreglar el 日本語 en la vista|low', '2*|修正をテストする|日本語の詳細をここに書く|med', '3!|👨‍👩‍👧 Probar emojis ✅|café ☕ y 👍🏽 en la fila, con un texto que no cabe entero ni en la columna más ancha|high', '4|Plain ASCII title|plain detail|none'])
const ES = { options: { language: 'español' } } as const
// the tests that draw a whole table of bands: a second on a free machine, more than the kit's five on a busy one
const SLOW = { ...ES, timeoutMs: 30_000 } as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

type World = { reply: string; box: { text: string; cursor: number }; mode: string; plan: Record<string, unknown>; clock: ReturnType<typeof mock.clock> }
function engine(on: any): World {
  const w: World = { reply: USUAL, box: { text: '', cursor: 0 }, mode: 'dark', plan: {}, clock: mock.clock(on, { now: 1000 }) }
  on('command.register', () => ({ value: { command: 'then' } }))
  on('command.run', () => ({ text: 'engine' }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('config.list', () => ({ value: [{ key: 'theme', value: w.mode }] }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: w.reply, toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('classic.Stop', () => ({}))
  on('prompt.read', () => ({ value: w.box }))
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    w.box = { text: e.text, cursor: e.text.length }
    return { isFilled: true, ...w.box }
  })
  on('prompt.edit', (_: unknown, e: { text: string; start: number; end: number; inputText: string }) => ({ text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('state.get', (_: unknown, e: { plugin: string; key: string }, next: (e: unknown) => unknown) => (e.plugin === 'plan-progress' && e.key in w.plan ? { value: { value: w.plan[e.key], version: 1 } } : next(e)))
  return w
}
const start = ($: any) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
async function step($: any) {
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 })
  for await (const chunk of stream) void chunk
  await stream.result
}
let mounts = 0
const mount = ($: any, bodyColumns: number, how: { surface?: string; maxRows?: number; isFullscreen?: boolean } = {}) =>
  $.ui.mount({
    plugin: 'then',
    component: 'AbovePrompt',
    requestId: `band-${(mounts += 1)}`,
    surface: how.surface ?? 'terminal',
    viewport: { columns: bodyColumns + 5, rows: 40, isFullscreen: how.isFullscreen ?? true },
    props: { hasSurvey: false, isWorking: false, maxRows: how.maxRows ?? 24, bodyColumns },
  })
async function type($: any, w: World, text: string) {
  for (const key of text) {
    const { text: was, cursor } = w.box
    w.box = await $.prompt.edit({ origin: { kind: 'composer' }, text: was, cursor, start: cursor, end: cursor, inputText: key, key: { key } })
  }
}
// the same offer up again, with nothing typed and nothing ticked
async function fresh($: any, w: World) {
  w.box = { text: '', cursor: 0 }
  await $.prompt.submit({ text: 'otra cosa', wait: false, origin: { kind: 'composer' } })
  await step($)
  await (await mount($, 100)).unmount()
}
const options = (rows: { key: string; runs: any[] }[]) => rows.filter(r => /^opcion-\d$/.test(r.key))
const headline = (rows: { key: string; runs: any[] }[]) => textOf(rows.find(r => r.key === 'then-encabezado'))
const DOTS = /[\u2800-\u28FF]/

// ---------- widths ----------

for (const surface of SURFACES) {
  test(`every row lines up and fits from 28 to 200 columns, whatever is ticked (${surface})`, SLOW, async ($: any, on: any) => {
    const w = engine(on)
    await start($)
    for (const [reply, drafts] of [[USUAL, ['', '+1 3', '2 pero', '5']], [SHORT, ['']], [MIXED, ['']]] as const) {
      w.reply = reply
      for (const typed of drafts) {
        await fresh($, w)
        await type($, w, typed)
        for (const cols of [28, 34, 44, 60, 80, 100, 120, 160, 200]) {
          const ui = await mount($, cols, { surface })
          const rows = await rowsDrawn(ui)
          const five = options(rows)
          const widest = Math.max(...five.map(widthOf))
          // the header is as wide as the strips and what it says fits in it
          expect({ cols, typed, rows: five.length, widths: new Set(five.map(widthOf)).size, isInside: widest <= cols, isHeaderInside: cellsOf(headline(rows)) <= widest }).toEqual({ cols, typed, rows: 5, widths: 1, isInside: true, isHeaderInside: true })
          // no title is lost: whole, or cut and saying so
          const titles = [...reply.matchAll(/^\d[*!]*\|([^|]+)/gm)].map(m => m[1] ?? '')
          for (const [i, title] of titles.entries()) {
            const line = textOf(five[i])
            expect({ cols, line, has: line.includes(title) || (line.includes(clustersOf(title).slice(0, 3).join('').trim()) && line.includes('…')) }).toEqual({ cols, line, has: true })
          }
          expect(textOf(five[1])).toContain('★')
          await ui.unmount()
        }
      }
    }
  })
}

test('no word of a detail is cut while a dot or the word of the star is drawn', SLOW, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  for (const reply of [USUAL, SHORT]) {
    w.reply = reply
    await fresh($, w)
    for (let cols = 40; cols <= 200; cols += 8) {
      const ui = await mount($, cols)
      const text = options(await rowsDrawn(ui)).slice(0, 4).map(textOf).join('\n')
      const adorned = DOTS.test(text) || text.includes('sugerida')
      expect({ cols, isCutBesideAdornment: adorned && text.includes('…') }).toEqual({ cols, isCutBesideAdornment: false })
      await ui.unmount()
    }
  }
})

test('a wide terminal reads every word, and short texts do not stretch the band', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  for (const cols of [120, 160, 200]) {
    const ui = await mount($, cols)
    expect({ cols, isCut: options(await rowsDrawn(ui)).map(textOf).join('').includes('…') }).toEqual({ cols, isCut: false })
    await ui.unmount()
  }
  w.reply = SHORT
  await fresh($, w)
  const ui = await mount($, 200)
  // 110 cells and the two of margin
  expect(widthOf(options(await rowsDrawn(ui))[0] as never)).toBe(112)
})

test('the header says what a lone star and a «!» mean where it has room, and never at the cost of the keys', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  const at = async (cols: number) => {
    const ui = await mount($, cols)
    const line = headline(await rowsDrawn(ui))
    await ui.unmount()
    return line
  }
  expect(await at(100)).toContain('3 = elegir · +1 3 = varias + Enter · ! = pide Enter · ★ sugerida')
  // the star has its word on the row itself
  expect(await at(160)).not.toContain('★')
  expect(await at(60)).toContain('3 = elegir · +1 3 = varias + Enter')
  expect(await at(60)).not.toContain('pide Enter')
  expect(await at(44)).toContain('3 = elegir')
  w.reply = SHORT
  await fresh($, w)
  expect(await at(100)).not.toContain('! =')
})

// ---------- wide characters ----------

test('a text is measured and cut by terminal cells, never through a character', () => {
  for (const [text, cells] of [['Correr las pruebas', 18], ['«año» · cañón…', 14], ['修正', 4], ['🚀', 2], ['👨‍👩‍👧', 2], ['👍🏽', 2], ['🇨🇴', 2], ['⚠️', 2], ['⚠', 1], ['✅', 2], ['★ ✓ ☐ ▮', 7], ['cafe\u0301', 4], ['1️⃣', 2]] as const) expect({ text, cells: cellsOf(text) }).toEqual({ text, cells })
  expect(fitCells('hola', 6)).toBe('hola  ')
  expect(fitCells('hola mundo', 6)).toBe('hola… ')
  expect(fitCells('日本語', 4)).toBe('日… ')
  expect(fitCells('👨‍👩‍👧👨‍👩‍👧', 3)).toBe('👨‍👩‍👧…')
  expect(windowOf(clustersOf('a🚀b'), 1, 4)).toBe('🚀ba')
  expect(windowOf(clustersOf('a🚀b'), 0, 2)).toBe('a ')
})

test('a detail with emojis scrolls whole characters, always as wide as its column', ES, async ($: any, on: any) => {
  const w = engine(on)
  w.reply = MIXED
  await start($)
  await step($)
  const ui = await mount($, 80)
  const shown = async () => String((await ui.find({ type: 'Text', in: 'detalle-1000-3' })).text)
  const width = cellsOf(await shown())
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'detalle-1000-3' })
  const seen = new Set<string>()
  for (let i = 0; i < 60; i++) {
    await ui.advance(140)
    const text = await shown()
    seen.add(text)
    expect({ text, width: cellsOf(text), isWhole: !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\uFFFD/.test(text) }).toEqual({ text, width, isWhole: true })
  }
  expect(seen.size).toBeGreaterThan(40)
})

// ---------- colours ----------

for (const mode of ['dark', 'light']) {
  test(`everything written on the band reads at 4.5:1, ticked or not, in either theme and any colour (${mode})`, SLOW, async ($: any, on: any) => {
    const w = engine(on)
    // what fails, each once: [theme, colour, what is typed, the text, its ink, its strip]
    const faint = new Set<string>()
    w.mode = mode
    await start($)
    for (const [theme, colors] of [['consumo', ['azul', '#FFCC00']], ['color', ['azul', 'violeta', 'verde', 'ámbar', 'rosa', 'cian', '#D97757', '#FFCC00', '#202020']]] as const) {
      await $.command.run({ command: 'then', args: `tema ${theme}` })
      for (const color of colors) {
        await $.command.run({ command: 'then', args: `color ${color}` })
        for (const typed of ['', '+1 2 3 4', '5']) {
          await fresh($, w)
          await type($, w, typed)
          // the surface with no Client: the same colours, all of them in the band's own tree
          const ui = await mount($, 160, { surface: 'vscode' })
          for (const row of options(await rowsDrawn(ui)))
            for (const run of row.runs) {
              if (!run.text.trim() || !run.color || !run.bg || run.color === run.bg || DOTS.test(run.text)) continue
              // the empty box is a mark, not text
              if (ratio(run.color, run.bg) < (run.text.includes('☐') ? 3 : 4.5)) faint.add([theme, color, typed, run.text.trim(), run.color, run.bg, ratio(run.color, run.bg).toFixed(2)].join(' | '))
            }
          await ui.unmount()
        }
      }
    }
    expect([...faint]).toEqual([])
  })
}

test('every shade the star goes through reads on its strip, dark and light', ES, async ($: any, on: any) => {
  const w = engine(on)
  for (const mode of ['dark', 'light']) {
    w.mode = mode
    await start($)
    for (const usage of ['none', 'low', 'med', 'high']) {
      w.reply = SHORT.replace('|med', `|${usage}`)
      await fresh($, w)
      const ui = await mount($, 100)
      for (let i = 0; i < 4; i++) {
        const { props } = await ui.find({ type: 'Text', in: 'estrella-1000-2' })
        expect({ mode, usage, i, isRead: ratio(props.color, props.backgroundColor) >= 4.5 }).toEqual({ mode, usage, i, isRead: true })
        await ui.advance(420)
      }
      await ui.unmount()
    }
  }
})

test('a box says it can be ticked, and a ticked one that it is', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  const ui = await mount($, 100)
  expect((await ui.find({ type: 'Button', key: 'casilla-1' })).text).toContain('☐')
  await type($, w, '+1')
  expect((await ui.find({ type: 'Button', key: 'casilla-1' })).text).toContain('✓')
})

// ---------- quiet ----------

test('the star rests on its plain gold with less motion asked for, or in a window nobody is looking at', ES, async ($: any, on: any) => {
  engine(on)
  await start($)
  await step($)
  const ui = await mount($, 100)
  const shades = async () => {
    const seen: string[] = []
    for (let i = 0; i < 12; i++) {
      seen.push((await ui.find({ type: 'Text', in: 'estrella-1000-2' })).props.color)
      await ui.advance(420)
    }
    return [...new Set(seen)]
  }
  expect((await shades()).length).toBe(3)
  // stopped halfway, in the dim shade: it does not stay there
  await ui.advance(420 * 2)
  await ui.setWindowFocused(false)
  expect(await shades()).toEqual(['#F2C14E'])
  await ui.setWindowFocused(true)
  await ui.setMotionReduced(true)
  expect(await shades()).toEqual(['#F2C14E'])
  await ui.setMotionReduced(false)
  expect((await shades()).length).toBe(3)
})

test('a detail that no longer fits after a resize scrolls too', ES, async ($: any, on: any) => {
  engine(on)
  await start($)
  await step($)
  const band = (bodyColumns: number) => ({ plugin: 'then', component: 'AbovePrompt', requestId: 'fija', surface: 'terminal', props: { hasSurvey: false, isWorking: false, maxRows: 24, bodyColumns } })
  const ui = await $.ui.mount(band(120))
  const shown = async () => String((await ui.find({ type: 'Text', in: 'detalle-1000-1' })).text)
  expect(await shown()).not.toContain('…')
  await ui.redraw(band(80).props)
  const cut = await shown()
  expect(cut).toContain('…')
  await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'detalle-1000-1' })
  await ui.advance(140 * 12)
  expect(await shown()).not.toBe(cut)
})

test('a digit on its way lights its row and leaves the header alone; words after it say what Enter does', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  const ui = await mount($, 100)
  const before = headline(await rowsDrawn(ui))
  await type($, w, '2')
  expect((await ui.find({ type: 'Button', key: 'casilla-2' })).text).toContain('✓')
  expect(headline(await rowsDrawn(ui))).toBe(before)
  await type($, w, ' pero')
  expect(headline(await rowsDrawn(ui))).toContain('Enter manda la 2 con lo que escribas')
})

// ---------- rows ----------

test('the engine\'s stand-in for a row takes none', () => {
  expect(rowsOf({ type: 'engine', ref: 1 })).toBe(0)
})

test('the rows of agents under a bar are counted as plan-progress draws them', () => {
  const agents = (...states: string[]) => states.map(state => ({ state }))
  const four = agents('done', 'done', 'running', 'waiting')
  const now = 100_000
  // [the bar, the rows it may take, its rows of agents]
  for (const [bar, budget, rows] of [
    [{}, 5, 0],
    [{ agents: four }, 5, 4],
    [{ agents: four, isFolded: true }, 5, 0],
    [{ agents: [...four, ...four] }, 5, 5],
    [{ agents: [...four, ...four] }, 4, 4],
    [{ agents: four }, 3, 3],
    [{ agents: four }, 0, 0],
    [{ agents: agents('done', 'done'), agentsDoneAt: now - 4000 }, 5, 2],
    [{ agents: agents('done', 'done'), agentsDoneAt: now - 6000 }, 5, 0],
    [{ agents: agents('done', 'error', 'done'), agentsDoneAt: now - 6000 }, 5, 1],
    [{ agents: agents('error', 'error', 'error', 'error'), agentsDoneAt: now - 6000 }, 5, 3],
    [{ agents: agents('error', 'error', 'error', 'error'), agentsDoneAt: now - 6000 }, 2, 2],
  ] as const) expect({ bar, budget, rows: stripRows(bar as never, budget, now) }).toEqual({ bar, budget, rows })
  // [the bars, the rows of the terminal, those left to this band, all the rows they take]
  const six = { agents: [...four, ...agents('done', 'done')] }
  for (const [bars, maxRows, own, rows] of [
    [[six], undefined, 4, 6],
    [[six, six], undefined, 4, 10],
    [[six, six, six], undefined, 4, 12],
    [[six], 24, 4, 6],
    // a short terminal: the agents share what the bars, a note and this band leave, and may get nothing
    [[six], 8, 4, 4],
    [[six, six], 12, 4, 8],
    [[six, { state: 'error', note: 'falló' }], 9, 4, 5],
    [[six, six, six], 8, 4, 3],
    [[six], 8, 1, 6],
    [[{ state: 'needs_input', note: 'falta tu OK' }], 4, 4, 2],
    [[{ state: 'needs_input', note: 'falta tu OK' }], 3, 4, 1],
  ] as const) expect({ bars: bars.length, maxRows, own, rows: planRows(bars as never, now, maxRows, own) }).toEqual({ bars: bars.length, maxRows, own, rows })
})

test('with plan-progress above, bars, gap and options fit the rows there are', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  for (const [bars, above] of [
    [[{ state: 'running' }], 1],
    [[{ state: 'running' }, { state: 'running' }, { state: 'running' }], 3],
    [[{ state: 'needs_input', note: 'falta tu OK', agents: [{ state: 'running' }, { state: 'done' }] }], 4],
  ] as const) {
    w.plan = { plans: bars, isOpen: true }
    for (let maxRows = above + 4; maxRows <= 14; maxRows++) {
      const ui = await mount($, 100, { maxRows })
      const rows = await rowsDrawn(ui)
      const free = maxRows - above - rows.length
      expect({ above, maxRows, fits: free >= 0, options: options(rows).length >= 4 }).toEqual({ above, maxRows, fits: true, options: true })
      // a blank row between the two as soon as there is one to spare, and none wasted before the band is whole: the
      // gap, header, heading and five rows are 8
      expect({ above, maxRows, hasGap: rows[0]?.key === 'gap', free }).toEqual({ above, maxRows, hasGap: maxRows > above + 4, free: Math.max(0, maxRows - above - 8) })
      await ui.unmount()
    }
  }
  // under 100 columns the pet of the terminal has a row of the band too: one is left for it, and no option goes out of view
  w.plan = { plans: [{ state: 'done' }], isOpen: true }
  for (const maxRows of [5, 6, 7, 9, 12]) {
    const ui = await mount($, 85, { maxRows })
    for (const n of [1, 2, 3, 4]) expect(await ui.find({ type: 'Box', key: `opcion-${n}` })).not.toBe(undefined)
    const used = 1 + (await rowsDrawn(ui)).length
    expect({ maxRows, used, fits: used <= maxRows - 1 }).toEqual({ maxRows, used, fits: true })
    await ui.unmount()
  }
  w.plan = {}
  const alone = await mount($, 100, { maxRows: 7 })
  expect((await rowsDrawn(alone)).map(r => r.key)).toEqual(['then-encabezado', 'then-columnas', 'opcion-1', 'opcion-2', 'opcion-3', 'opcion-4', 'opcion-5'])
})

test('going to write on the free row moves no column', ES, async ($: any, on: any) => {
  const w = engine(on)
  w.reply = SHORT
  await start($)
  await step($)
  const ui = await mount($, 80)
  const first = async () => textOf(options(await rowsDrawn(ui))[0])
  const before = await first()
  await type($, w, '5')
  expect(textOf(options(await rowsDrawn(ui))[4])).toContain('Escribiendo lo tuyo')
  expect(await first()).toBe(before)
})

test('writing on the free row keeps that row in a short terminal, not the header', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await step($)
  await (await mount($, 100)).unmount()
  await type($, w, '5')
  // under a bar the blank row goes too, before the row being written on is pushed out
  w.plan = { plans: [{ state: 'running' }], isOpen: true }
  const under = await mount($, 100, { maxRows: 6 })
  expect((await rowsDrawn(under)).map(r => r.key)).toEqual(['opcion-1', 'opcion-2', 'opcion-3', 'opcion-4', 'opcion-5'])
  await under.unmount()
  w.plan = {}
  const ui = await mount($, 100, { maxRows: 5 })
  expect((await rowsDrawn(ui)).map(r => r.key)).toEqual(['opcion-1', 'opcion-2', 'opcion-3', 'opcion-4', 'opcion-5'])
})

// ---------- the wait ----------

const TASKS = [{ id: 'w', type: 'workflow', status: 'running', name: 'review-changes', description: 'revisión' }, { id: 'b', type: 'shell', status: 'running', description: 'Correr el typecheck y las pruebas', command: 'npm run typecheck' }]
test('the wait says for how long after its first minute, on one line at any width, and stops counting with the next turn', ES, async ($: any, on: any) => {
  const w = engine(on)
  await start($)
  await $.turn.start({ turnId: 't1', text: 'hola' })
  await $.classic.Stop({ stop_hook_active: false, last_assistant_message: 'Sigue corriendo.', background_tasks: TASKS })
  const line = async (cols: number, surface = 'terminal') => {
    const ui = await mount($, cols, { surface })
    const rows = await rowsDrawn(ui)
    await ui.unmount()
    expect({ cols, rows: rows.length, isInside: widthOf(rows[0] as never) <= cols }).toEqual({ cols, rows: 1, isInside: true })
    return textOf(rows[0])
  }
  expect(await line(160)).toBe('   Esperando  review-changes · Correr el typecheck y las pruebas · sigo solo al terminar; escribe si quieres otra cosa')
  await w.clock.advance(59_000)
  expect(await line(160)).not.toContain('desde hace')
  await w.clock.advance(4 * 60_000)
  for (const surface of SURFACES) expect(await line(120, surface)).toContain('· desde hace 4 min · sigo solo al terminar')
  for (const cols of [28, 34, 44, 60, 80, 100, 160, 200]) expect(await line(cols)).toContain('Esperando  review-')
  expect(await line(60)).toContain('desde hace 4 min')
  await w.clock.advance(60 * 60_000)
  expect(await line(120)).toContain('desde hace 1 h 4 min')
  // the next turn takes the line down and the count with it
  await $.turn.start({ turnId: 't2', text: 'hola' })
  await w.clock.advance(5 * 60_000)
  await $.classic.Stop({ stop_hook_active: false, last_assistant_message: 'Sigue corriendo.', background_tasks: TASKS })
  expect(await line(160)).not.toContain('desde hace')
})
