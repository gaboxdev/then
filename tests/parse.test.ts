import { expect, test } from 'claude-code/testing'

import { COUNT, NUDGE, RULES, RULES_FOR_CODEX, offerBody, pickContext } from '../hooks/protocol'
import { draftPicks, parseBlock, parsePick, rowsOf, stripBlock } from '../hooks/register'

test('what counts as a pick', () => {
  expect(parsePick('3')).toEqual({ picks: [3], rest: '' })
  expect(parsePick('la 3')).toEqual({ picks: [3], rest: '' })
  expect(parsePick('quiero la 2 y la 4')).toEqual({ picks: [2, 4], rest: '' })
  expect(parsePick('1, 3')).toEqual({ picks: [1, 3], rest: '' })
  expect(parsePick('dale con la tercera')).toEqual({ picks: [3], rest: '' })
  expect(parsePick('2 pero sin commit')).toEqual({ picks: [2], rest: 'pero sin commit' })
  expect(parsePick('opción 1.')).toEqual({ picks: [1], rest: '' })
  expect(parsePick('la verdad no me gustó')).toBe(null)
  expect(parsePick('y dos cosas más que quiero cambiar acá')).toBe(null)
  expect(parsePick('10 cosas')).toBe(null)
  expect(parsePick('5 mejor revisa los logs')).toEqual({ picks: [5], rest: 'mejor revisa los logs' })
  expect(parsePick('la quinta')).toEqual({ picks: [5], rest: '' })
  expect(parsePick("lets do 2 and 4")).toEqual({ picks: [2, 4], rest: '' })
  expect(parsePick('the third one')).toEqual({ picks: [3], rest: '' })
  expect(parsePick('no, 3 is wrong')).toBe(null)
  expect(parsePick('+2 4')).toEqual({ picks: [2, 4], rest: '' })
})

// the whole grammar, phrase by phrase: the options a message picks and what travels as the person's own words
const PICKS: [string, number[] | null, string?][] = [
  // all four: first, in a short message, with nothing after it that makes it prose
  ['todas', [1, 2, 3, 4]],
  ['dale todas', [1, 2, 3, 4]],
  ['dale haz todo', [1, 2, 3, 4]],
  ['todas las opciones', [1, 2, 3, 4]],
  ['todas las 4', [1, 2, 3, 4]],
  ['all of them', [1, 2, 3, 4]],
  ['todas ya', [1, 2, 3, 4], 'ya'],
  ['todas por favor', [1, 2, 3, 4], 'por favor'],
  ['todas pero sin commit', [1, 2, 3, 4], 'pero sin commit'],
  ['todas y sube a main', [1, 2, 3, 4], 'y sube a main'],
  ['todas, sube a main', [1, 2, 3, 4], 'sube a main'],
  ['todas menos la 3', [1, 2, 4]],
  ['todas menos la 1 y la 4, sin commit', [2, 3], 'sin commit'],
  ['all but the third', [1, 2, 4]],
  ['todas menos el deploy', null],
  ['todo a producción', null],
  ['Todo a producción.', null],
  ['todo bien', null],
  ['todo listo', null],
  ['ok todo bien', null],
  ['todo mal, revierte', null],
  ['y todo esto?', null],
  ['todos los tests pasan?', null],
  ['all good', null],
  ['all done', null],
  ['todo sin excepción debe quedar en español', null],
  // after a number, "todo" is the person's own word
  ['+1 todo a producción', [1], 'todo a producción'],
  ['+1 2 todo a producción', [1, 2], 'todo a producción'],
  // a list of the person's own
  ['1. arregla X\n2. arregla Y\n3. sube', null],
  ['1. arregla X', null],
  ['1) arregla X', null],
  ['1. con tests\n2. sin commit', null],
  ['1. pero sin commit', [1], 'pero sin commit'],
  ['1. y 3.', [1, 3]],
  ['+2 4. actualiza el README', [2, 4], 'actualiza el README'],
  // taken back, in doubt, asked
  ['3 no', null],
  ['3 no gracias', null],
  ['la 3 no, la 2', null],
  ['3 not', null],
  ['3 no hagas commit', [3], 'no hagas commit'],
  ['2, no toques main', [2], 'no toques main'],
  ['2 o 3', null],
  ['la 2 o la 3?', null],
  ['2 or the third', null],
  ['la 2?', null],
  ['+1 y qué falta?', [1], 'y qué falta?'],
  // ranges in words, and how many rather than which
  ['1 a 3', [1, 2, 3]],
  ['1 al 3', [1, 2, 3]],
  ['de la 1 a la 3', [1, 2, 3]],
  ['2 to 4', [2, 3, 4]],
  ['1-3', [1, 3]],
  ['1 a 3 agentes', [1], 'a 3 agentes'],
  ['haz las 4', null],
  ['las cuatro', null],
  ['las dos primeras', null],
  ['las 3 primeras', null],
  ['las 2 y 4', [2, 4]],
  // number words: alone, after their article, or before a condition or a courtesy
  ['una pregunta', null],
  ['una duda', null],
  ['una cosa más', null],
  ['una y otra vez me sale este error', null],
  ['primero haz commit', null],
  ['primero, haz commit', null],
  ['primero con calma revisa todo el módulo', null],
  ['one question', null],
  ['first fix the bug', null],
  ['segundo intento falló', null],
  ['el constructor', null],
  ['1 segundo', null],
  ['uno, dos', [1, 2]],
  ['quiero la segunda pero sin commit', [2], 'pero sin commit'],
  ['vamos con la primera y la tercera', [1, 3]],
  ['1 y la tercera', [1, 3]],
  ['dale con la segunda opción por favor', [2], 'por favor'],
  ['la segunda por favor', [2], 'por favor'],
  ['la segunda porfa', [2], 'porfa'],
  ['la tercera entonces', [3], 'entonces'],
  ['la segunda, revisa antes el diff', [2], 'revisa antes el diff'],
  ['la primera pero sin tests', [1], 'pero sin tests'],
  ['the first please', [1], 'please'],
  ['the second one please', [2], 'please'],
  ['#2', [2]],
  ['la #3', [3]],
  ['porfa la 2', [2]],
  ['claro la 2', [2]],
  ['go with 2', [2]],
  ['please do 2', [2]],
  // the person's words start at the first one that only they could mean, and none of them is lost
  ['+1 haz 3 commits', [1], 'haz 3 commits'],
  ['+1 con 2 agentes', [1], 'con 2 agentes'],
  ['+2 y arregla el bug 3', [2], 'y arregla el bug 3'],
  ['+1 y después 4 pruebas', [1], 'y después 4 pruebas'],
  ['+1 encuentra fallos de esas 2 nuevas', [1], 'encuentra fallos de esas 2 nuevas'],
  ['2 la rama nueva', [2], 'la rama nueva'],
  ['2 con 4', [2], 'con 4'],
  ['+1 y', [1]],
  ['+2 revisa:\n- a\n- b', [2], 'revisa:\n- a\n- b'],
  // a digit that counts something is not a pick, with a verb before it or opening the message
  ['haz 3 commits', null],
  ['haz 1 commit', null],
  ['quiero 2 botones en la barra', null],
  ['quiero 3 colores en la barra', null],
  ['3 archivos fallan', null],
  ['2 cosas: revisa el login y el pago', null],
  ['3 errores en consola', null],
  ['1 pregunta', null],
  ['3 de los tests fallan', null],
  ['2/3 tests pass', null],
  ['the 3 tests fail', null],
  ['1 y 2 tests', null],
  ['2 más', null],
  ['5 commits atrás funcionaba', null],
  ['haz 3', [3]],
  ['haz 3 y sube', [3], 'y sube'],
  ['haz 3, sin commit', [3], 'sin commit'],
  ['haz 2 y 4', [2, 4]],
  ['haz la 3 con calma', [3], 'con calma'],
  ['quiero 3 por favor', [3], 'por favor'],
  ['ok 3 revisa bien', [3], 'revisa bien'],
  ['2 después sube', [2], 'después sube'],
  // turned down, or already done; a condition is not a refusal, and after a "+" it is a note on a ticked row
  ['la 3 no me gusta', null],
  ['la 2 ya la hice', null],
  ['2 ya lo hice', null],
  ['la 4 no la entiendo', null],
  ['la 2 no sirve, mejor otra', null],
  ['2 no 3', null],
  ['la 2 no la 3', null],
  ['la 3 ya está', null],
  ['3 is wrong', null],
  ['3 doesn’t work', null],
  ['2 ya', [2], 'ya'],
  ['2 ya que estás', [2], 'ya que estás'],
  ['+3 no me gusta el fondo', [3], 'no me gusta el fondo'],
  // an ordinal right before a number says when
  ['primero la 3', [3]],
  ['ok primero la 3', [3]],
  ['segundo la 3', [3]],
  ['primero 2, luego 3', [2], 'luego 3'],
  ['first 2 then 3', [2], 'then 3'],
  ['primero 3 cosas', null],
  ['the first 3', null],
  ['primera y tercera', [1, 3]],
  ['primera, tercera', [1, 3]],
  // a dash keeps a number of the person's own apart from the picks
  ['+2 — 3 archivos fallan', [2], '3 archivos fallan'],
  // run together after a "+"
  ['+24', [2, 4]],
  ['+24 y sube', [2, 4], 'y sube'],
  ['+12 horas', null],
  ['+1también sube', [1], 'también sube'],
  ['+3d', null],
  ['+57 300 1234567', null],
  ['+', null],
  ['', null],
]

test('the grammar of a pick, phrase by phrase', () => {
  for (const [text, picks, rest = ''] of PICKS) expect({ text, pick: parsePick(text) }).toEqual({ text, pick: picks && { picks, rest } })
})

test('the ticks of a draft are what Enter sends', () => {
  for (const [text, picks] of PICKS) expect({ text, ticks: draftPicks(text) }).toEqual({ text, ticks: picks ?? [] })
})

test('a pick of a step that is hard to undo is a go-ahead for that alone', () => {
  const options = [
    { title: 'Subir a producción', detail: 'la web pública', risky: true },
    { title: 'Correr las pruebas', detail: 'toda la suite' },
    { title: 'Borrar la tabla vieja', detail: 'tiene respaldo', risky: true },
    { title: 'Dejarlo así', detail: '' },
  ]
  const plain = pickContext({ options }, [2], 'sin commit')
  expect(plain).toContain('Do that now. They added: «sin commit».')
  const risky = pickContext({ options }, [1], 'y avísame')
  expect(risky).not.toContain('Do that now')
  expect(risky).toContain('This is their go-ahead for that and nothing wider; say first what it touches. They added: «y avísame».')
  expect(pickContext({ options }, [2, 1, 3], '')).toContain('Do that now. Options 1 and 3 are hard to undo: this is their go-ahead')
  expect(pickContext({ options }, [2, 3], '')).toContain('Do that now. Option 3 is hard to undo: this is their go-ahead')
})

test('the rule stays short and says what the parser reads', () => {
  expect(RULES.length).toBeLessThanOrEqual(1100)
  for (const said of ['often several', 'exclude each other', 'passed over twice', '! after a number only for a production deploy', 'detail: at most 6 words']) expect(RULES).toContain(said)
  // the example in it is a block like any other
  expect(parseBlock(RULES)?.options.length).toBe(COUNT)
  expect(NUDGE).toContain('<then>')
  // Codex's copy says nothing of the «!», and is the same rule otherwise
  expect(RULES_FOR_CODEX).not.toContain('!')
  expect(RULES_FOR_CODEX).toContain('Put * after the one number you recommend. usage')
  expect(parseBlock(RULES_FOR_CODEX)).toEqual(parseBlock(RULES))
})

test('the <then> block: read, and cut from what is drawn', () => {
  const reply = 'Hecho.\n\n<then>\n1|Correr las pruebas|que nada se rompa|low\n2*|Subir mis cambios|solo mis archivos|med\n3|Escribir un chequeo|revisar cada push|alto\n4|Dejarlo así||nada\n</then>'
  expect(parseBlock(reply)).toEqual({
    options: [
      { title: 'Correr las pruebas', detail: 'que nada se rompa', usage: 'low' },
      { title: 'Subir mis cambios', detail: 'solo mis archivos', usage: 'medium' },
      { title: 'Escribir un chequeo', detail: 'revisar cada push', usage: 'high' },
      { title: 'Dejarlo así', detail: '', usage: 'none' },
    ],
    suggested: 2,
  })
  // the star is the model's to misplace: wherever it lands on a row, that row is the suggested one, and the field it
  // was stuck to still reads (a `low*` usage is still low)
  const rows = (row2: string) => `<then>\n1|Uno|a|low\n${row2}\n3|Tres|c|high\n4|Cuatro|d|none\n</then>`
  for (const row2 of ['2|Dos|b|low*', '2|Dos|b|low *', '2|Dos*|b|low', '2|Dos|b*|low', '2 *|Dos|b|low', '2|★ Dos|b|low', '*2|Dos|b|low']) {
    const parsed = parseBlock(rows(row2))
    expect(parsed?.suggested).toBe(2)
    expect(parsed?.options[1]).toEqual({ title: 'Dos', detail: 'b', usage: 'low' })
  }
  // a star inside the words is not a mark
  expect(parseBlock(rows('2|Revisar a*b|b|low'))?.suggested).toBe(null)
  // nor is the one that ends a path, which would name another target without it
  for (const [row3, title, detail] of [['3!|Borrar dist/*|sale solo|low', 'Borrar dist/*', 'sale solo'], ['3|Borrar temporales|*.tmp y logs/**|low', 'Borrar temporales', '*.tmp y logs/**']] as const) {
    const parsed = parseBlock(`<then>\n1|Uno|a|low\n2|Dos|b|low\n${row3}\n4|Cuatro|d|none\n</then>`)
    expect({ suggested: parsed?.suggested, title: parsed?.options[2]?.title, detail: parsed?.options[2]?.detail }).toEqual({ suggested: null, title, detail })
  }
  // a star beside a number settles it: one at the edge of another row's words is a character, whatever comes before it
  const placed = parseBlock('<then>\n1*|Correr las pruebas|b|low\n2|Dos|b|low*\n3!|Borrar tmp_*|sale solo|low\n4|Cuatro|d|none\n</then>')
  expect({ suggested: placed?.suggested, title: placed?.options[2]?.title, usage: placed?.options[1]?.usage }).toEqual({ suggested: 1, title: 'Borrar tmp_*', usage: 'low' })
  expect(parseBlock('no block here')).toBe(null)
  expect(parseBlock('<then>\n1|solo una\n</then>')).toBe(null)
  expect(stripBlock(reply)).toBe('Hecho.')
  // while it streams: a block not closed yet, and a tag half typed
  expect(stripBlock('Hecho.\n\n<then>\n1|Correr')).toBe('Hecho.')
  expect(stripBlock('Hecho.\n\n<th')).toBe('Hecho.')
  expect(stripBlock('a <thing> stays')).toBe('a <thing> stays')
})

const ROWS = '1|Uno|a|low\n2*|Dos|b|low\n3|Tres|c|high\n4|Cuatro|d|none'
const REAL = `<then>\n${ROWS}\n</then>`
const titles = (text: string) => parseBlock(text)?.options.map(o => o.title).join(' ')

test('a block is the one that ends the reply, not a mention of its tag', () => {
  const FENCE = '```'
  const cases: [string, string, string | undefined, string][] = [
    ['a mention', 'El bloque `<then>` va al final.\n\n' + REAL, 'Uno Dos Tres Cuatro', 'El bloque `<then>` va al final.'],
    ['a mention and a list', 'Lee `<then>` así:\n1. uno\n2. dos\n\n' + REAL, 'Uno Dos Tres Cuatro', 'Lee `<then>` así:\n1. uno\n2. dos'],
    ['a fenced example', `Formato:\n${FENCE}\n<then>\n1|title|detail|usage\n</then>\n${FENCE}\nListo.\n\n${REAL}`, 'Uno Dos Tres Cuatro', `Formato:\n${FENCE}\n<then>\n1|title|detail|usage\n</then>\n${FENCE}\nListo.`],
    ['an older block', REAL.replace('Uno', 'Viejo') + '\n\nY ahora:\n' + REAL, 'Uno Dos Tres Cuatro', REAL.replace('Uno', 'Viejo') + '\n\nY ahora:'],
    ['the tag at the end of a line', 'Listo. ' + REAL, 'Uno Dos Tres Cuatro', 'Listo.'],
    ['a fence left open above', `${FENCE}js\ncode()\n\n${REAL}`, 'Uno Dos Tres Cuatro', `${FENCE}js\ncode()`],
    ['a block wrapped in a fence', `Listo.\n\n${FENCE}\n${REAL}\n${FENCE}`, 'Uno Dos Tres Cuatro', 'Listo.'],
    ['a line that closes its own fence', `Para probar:\n\n${FENCE}npm test${FENCE}\n\n${REAL}`, 'Uno Dos Tres Cuatro', `Para probar:\n\n${FENCE}npm test${FENCE}`],
    ['only a mention', 'La etiqueta `<then>` abre el bloque.', undefined, 'La etiqueta `<then>` abre el bloque.'],
    ['only a fenced example', `Así:\n${FENCE}\n${REAL}\n${FENCE}\nFin.`, undefined, `Así:\n${FENCE}\n${REAL}\n${FENCE}\nFin.`],
  ]
  for (const [name, text, read, drawn] of cases) expect({ name, read: titles(text), drawn: stripBlock(text) }).toEqual({ name, read, drawn })
  // while it streams nothing of it flashes by
  for (const part of ['<then>', '<then>\n', '<then>\n*', '<then>\n1', '<then>\n1*', '<then>\n3!', '<then>\n1|Cor', '<then>\n1|Uno|a|low\n2']) {
    expect({ part, drawn: stripBlock('Hecho.\n\n' + part) }).toEqual({ part, drawn: 'Hecho.' })
    expect({ part, drawn: stripBlock('Hecho. ' + part) }).toEqual({ part, drawn: 'Hecho.' })
  }
})

test('a row reads through its marks, its formatting and what a terminal leaves in it', () => {
  const block = (row3: string) => `<then>\n1*|Uno|a|low\n2|Dos|b|low\n${row3}\n4|Cuatro|d|none\n</then>`
  // hard to undo, with the star or without it
  for (const [mark, suggested] of [['3!', 1], ['!3', 1], ['3 !', 1], ['3*!', 3], ['3!*', 3], ['*3!', 3]] as const) {
    const parsed = parseBlock(block(`${mark}|Subir a producción|la web|med`))
    expect({ mark, option: parsed?.options[2], suggested: parsed?.suggested }).toEqual({ mark, option: { title: 'Subir a producción', detail: 'la web', usage: 'medium', risky: true }, suggested })
  }
  // an exclamation in the words is no mark, and a row without one carries no field for it
  expect(parseBlock(block('3|¡Listo!|c|low'))?.options[2]).toEqual({ title: '¡Listo!', detail: 'c', usage: 'low' })
  // bold and code are formatting, not the star
  for (const row of ['3|**Tres**|c|low', '**3**|Tres|c|low', '- 3|`Tres`|c|low', '3|Tres|**c**|low']) {
    const parsed = parseBlock(block(row))
    expect({ row, option: parsed?.options[2], suggested: parsed?.suggested }).toEqual({ row, option: { title: 'Tres', detail: 'c', usage: 'low' }, suggested: 1 })
  }
  expect(parseBlock(block('3|Tres|c|low').replace(/\n/g, '\r\n'))?.options.length).toBe(COUNT)
  // one control character would keep the whole band from drawing; a mark that reorders text would show another row
  for (const junk of ['\u001b[31m', '\u001b', '\u0007', '\u009b', '\u202e', '\u200b', '\ufeff']) {
    expect({ junk, title: parseBlock(block(`3|Tr${junk}es|c|low`))?.options[2]?.title }).toEqual({ junk, title: 'Tres' })
  }
  // a joined emoji keeps its joiner, and a title of nothing but control characters is no row
  expect(parseBlock(block('3|👩\u200d💻 Tres|c|low'))?.options[2]?.title).toBe('👩\u200d💻 Tres')
  expect(parseBlock(block('3|\u0007|c|low'))).toBe(null)
  // the mailbox keeps its shape and gains the mark
  const risky = parseBlock(block('3!|Tres|c|low'))
  expect(offerBody('claude', risky && { id: 7, ...risky })).toEqual({
    v: 1, provider: 'claude', id: 7, suggested: 1,
    options: [{ title: 'Uno', detail: 'a', usage: 'low' }, { title: 'Dos', detail: 'b', usage: 'low' }, { title: 'Tres', detail: 'c', usage: 'low', risky: true }, { title: 'Cuatro', detail: 'd', usage: 'none' }],
  })
})

test('rowsOf counts a drawn tree as the terminal lays it out', () => {
  const text = (s: string) => ({ type: 'Text', children: [s] })
  expect(rowsOf(text('a'))).toBe(1)
  expect(rowsOf({ type: 'Box', props: { flexDirection: 'column', gap: 1 }, children: [text('a'), text('b'), text('c')] })).toBe(5)
  expect(rowsOf({ type: 'Box', props: { flexDirection: 'row' }, children: [text('a'), { type: 'Raster', props: { rows: 3 } }] })).toBe(3)
  expect(rowsOf({ type: 'Box', props: { display: 'none' }, children: [text('a')] })).toBe(0)
})
