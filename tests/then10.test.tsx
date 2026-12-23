import { expect, test } from 'claude-code/testing'

import { BAND, engine, offer, run, start } from './kit'

test('plan-progress bars drawn above leave the band fewer rows', { options: { language: 'español' } }, async ($, on) => {
  // plan-progress's state as it would hold two bars; this mod's own state goes on to the kit's store
  on('state.get', (_, e, next) =>
    e.plugin === 'plan-progress' ? ({ value: { value: e.key === 'plans' ? [{ state: 'running' }, { state: 'done', note: 'listo' }] : true, version: 1 } } as never) : next(e),
  )
  engine(on)
  await start($)
  await offer($)
  // two bars, one with a note, and the gap: 4 rows of 10 leave 6, so no meter heading
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 10 } })
  expect(await ui.find({ type: 'Box', key: 'opcion-5' })).not.toBe(undefined)
  expect(await ui.find({ type: 'Box', key: 'then-columnas' })).toBe(undefined)
  await ui.unmount()
})

test('/then otra vez brings the last options back', { options: { language: 'español' } }, async ($, on) => {
  engine(on)
  await start($)
  expect(await run($, 'otra vez')).toContain('Todavía no hay')
  await offer($)
  // the person writes something else: the band goes
  await $.prompt.submit({ text: 'mejor otra cosa', wait: false, origin: { kind: 'composer' } })
  const gone = await $.ui.mount(BAND)
  expect(await gone.find({ type: 'Box', key: 'opcion-1' })).toBe(undefined)
  await gone.unmount()
  expect(await run($, 'otra vez')).toContain('otra vez')
  const back = await $.ui.mount(BAND)
  expect((await back.find({ type: 'Box', key: 'opcion-3' }))?.text).toContain('Escribir un chequeo')
  await back.unmount()
})
