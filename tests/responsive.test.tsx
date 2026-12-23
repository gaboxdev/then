import { expect, test } from 'claude-code/testing'

// a band of real length: long titles, a suggested one, a meter on each
const REPLY = `Listo.

<then>
1|Correr toda la suite de pruebas|que nada se rompa en ningún lado|low
2*|Subir mis cambios al repositorio|solo mis archivos, sin lo ajeno|med
3|Escribir un chequeo automático|revisar cada push en la integración|high
4|Dejarlo así por ahora|no falta nada|none
</then>`

const WIDTHS = [34, 50, 70, 100, 140]

for (const surface of ['terminal', 'desktop'] as const) {
  test(`every row fits the band and lines up, from 34 to 140 columns (${surface})`, { options: { language: 'español' } }, async ($, on) => {
    on('command.register', () => ({ value: { command: 'then' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('turn.step', async function* (_, e) {
      return { turnId: e.turnId, index: e.index, answer: REPLY, toolUses: [], stopReason: 'end_turn', usage: null }
    })
    on('store.get', () => ({ value: undefined }))
    on('clock.now', () => ({ value: 1000 }))
    on('config.list', () => ({ value: [] }))
    on('ui.render', ($, e) => {
      const { Box } = $.ui.resolve(e)

      return <Box />
    })

    await $.session.start({ cwd: '/', surface, isInteractive: true })
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as never)
    for await (const chunk of stream) void chunk
    await stream.result

    for (const cols of WIDTHS) {
      const ui = await $.ui.mount({ plugin: 'then', component: 'AbovePrompt', requestId: `band-${cols}`, surface, props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: cols } } as never)
      const widths: number[] = []
      for (const n of [1, 2, 3, 4, 5]) {
        const row = await ui.find({ type: 'Box', key: `opcion-${n}` })
        const client = await ui.find({ type: 'Client', key: `detalle-1000-${n}` })
        const star = await ui.find({ type: 'Client', key: `estrella-1000-${n}` })
        const title = await ui.find({ type: 'Client', key: `titulo-1000-${n}` })
        const width = (c: unknown) => Number((c as { props?: { width?: number } } | undefined)?.props?.width ?? 0)
        // a Client draws its own text, so its cells count by the width it was given
        widths.push([...(row?.text ?? '')].length + width(client) + width(star) + width(title))
      }
      // two columns of margin on the left, the engine's five on the right are outside bodyColumns already
      expect({ cols, same: new Set(widths).size === 1, fits: Math.max(...widths) <= cols - 2 }).toEqual({ cols, same: true, fits: true })
      await ui.unmount()
    }
  })
}

test('a detail as short as the rule asks is read whole from 100 columns up, before any dots', { options: { language: 'español' } }, async ($, on) => {
  let answer = REPLY
  on('command.register', () => ({ value: { command: 'then' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer, toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('store.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('config.list', () => ({ value: [] }))
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)

    return <Box />
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // six words; a longer one where the strip has grown past 110 cells
  for (const [cols, detail] of [
    [100, 'solo mis archivos, sin nada ajeno'],
    [120, 'solo mis archivos, dejando fuera la otra sesión'],
    [160, 'solo mis archivos, dejando fuera lo de la otra sesión abierta'],
  ] as const) {
    answer = REPLY.replace('solo mis archivos, sin lo ajeno', detail)
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'm', messageCount: 1 } as never)
    for await (const chunk of stream) void chunk
    await stream.result
    const ui = await $.ui.mount({ plugin: 'then', component: 'AbovePrompt', requestId: `corto-${cols}`, surface: 'terminal', props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: cols } } as never)
    const client = (await ui.find({ type: 'Client', key: 'detalle-1000-2' })) as unknown as { props?: { width?: number } } | undefined
    expect({ cols, isWhole: Number(client?.props?.width ?? 0) >= detail.length }).toEqual({ cols, isWhole: true })
    await ui.unmount()
  }
})
