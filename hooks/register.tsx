import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Offer, PlanBar, Usage, Wait } from '../types'

import { cellsOf, fitCells } from './cells'
import { ASKS, FREE, RULES_WITH_WAKEUPS, awaitedWork, canOutlive, isEmptyFree, mailboxOf, nudge, offerBody, parseBlock, parsePick, pickContext, stripBlock } from './protocol'

export { mailboxOf, parseBlock, parsePick, stripBlock }

const offer = atom({ plugin: 'then', key: 'offer' } as const, null)
// the rows marked while the composer holds a `+` pick («+2 4»); null outside that mode
const selected = atom({ plugin: 'then', key: 'selected' } as const, null)
// the rows a draft with no `+` would pick («2 pero sin commit», «la 2 y la 4»), ticked while it is written; null otherwise.
// `isGoing`: it is a digit alone, about to be sent by itself
const typed = atom({ plugin: 'then', key: 'typed' } as const, null)
const isOn = atom({ plugin: 'then', key: 'isOn' } as const, true)
// the colour `/then color …` picked: a palette name or a #RRGGBB; null keeps the one in /config
const color = atom({ plugin: 'then', key: 'color' } as const, null)
const STORE_COLOR = 'color'
// the last offer the person answered or set aside, for `/then otra vez`. It and the offer are kept with the conversation
// (`lasts`), so a session closed and resumed comes back with its options. The last write decides what a resume brings
// back, so every write of the two says so, the ones that empty them included
const lastOffer = atom({ plugin: 'then', key: 'last' } as const, null)
// what a turn that stopped without options is paused on; the next turn, woken or typed, clears it
const waiting = atom({ plugin: 'then', key: 'waiting' } as const, null)
// plan-progress's bars, read to leave them room when they sit above the band
const planBars = atom({ plugin: 'plan-progress', key: 'plans' } as const, [])
const planOpen = atom({ plugin: 'plan-progress', key: 'isOpen' } as const, true)
const planPrefs = atom({ plugin: 'plan-progress', key: 'prefs' } as const, null)
// the band's theme `/then tema …` picked: «usage» paints each row by what it spends, «color» all in one colour
const bandTheme = atom({ plugin: 'then', key: 'theme' } as const, null)
const STORE_THEME = 'theme'
const THEMES = ['usage', 'color']
const STORE_ON = 'isOn'
const STORE_SOUND = 'sound'

// every word the band draws, in the two languages it speaks; `language` in /config picks one, auto follows the
// session's own language setting. A list is one text from its longest wording to its shortest: the first that fits is drawn
type Words = {
  title: string; hint: string[]; hintStar: string; hintMark: string; hintFree: string[]; hintMulti: string[]; hintRisky: string[]; hintTyped: (picks: number[]) => string[]; esc: string; badge: string; column: string; usage: Record<Usage, string>
  free: string; freeDetail: string[]; writing: string; writingDetail: string[]; option: string; confirmed: string; off: string; on: string; command: string
  argumentHint: string; help: string; colors: Record<string, string>; soundOn: string; soundOff: string
  themes: Record<string, string>; themeSet: (name: string) => string; themeList: (current: string) => string
  again: string; noLast: string; waiting: string; waitingHint: string[]; waitingFor: (minutes: number) => string; wakeup: string
  status: (now: { isOn: boolean; theme: string; color: string; isSoundOn: boolean }) => string
  colorList: (current: string) => string; colorSet: (name: string) => string; colorBad: (arg: string) => string; colorReset: string
}
const WORDS_BY: Record<'es' | 'en', Words> = {
  es: {
    title: '¿Cómo seguimos?', hint: ['3 = elegir · +1 3 = varias + Enter', '3 = elegir · +1 3 = varias', '3 = elegir'], hintStar: '★ sugerida', hintMark: '! = pide Enter', hintFree: ['escribe tu pedido y Enter', 'escribe y Enter'],
    hintMulti: ['marcando varias: sigue con los números · Enter manda', 'sigue con los números · Enter manda', 'Enter manda'],
    hintRisky: ['difícil de deshacer: Enter lo confirma', 'Enter lo confirma'],
    hintTyped: n => [`Enter manda la ${n.join(' y la ')} con lo que escribas`, `Enter manda la ${n.join(' y la ')}`, 'Enter manda'], esc: 'Esc = quitar',
    badge: '★ sugerida', column: 'consumo ▾', usage: { none: 'nada', low: 'bajo', medium: 'medio', high: 'alto' },
    free: 'Otra cosa (libre)', freeDetail: ['ninguna de estas: escribe lo que quieras', 'escribe lo que quieras', 'escribe la tuya'],
    writing: '✎ Escribiendo lo tuyo', writingDetail: ['escribe abajo y Enter; me llega tal cual', 'escribe abajo y Enter', 'Enter lo manda'], option: 'Opción', confirmed: 'Confirmado: haz solo eso y di primero qué toca.',
    waiting: 'Esperando', waitingHint: ['sigo solo al terminar; escribe si quieres otra cosa', 'sigo solo al terminar'], waitingFor: m => `desde hace ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}`, wakeup: 'el próximo aviso programado',
    off: 'Then apagado. /then lo prende de nuevo.', on: 'Then prendido: al final de cada turno vas a ver 4 opciones para elegir con un número.',
    command: 'Prender o apagar las opciones al final de cada turno, o cambiar su color',
    argumentHint: '[otra vez] | estado | color <nombre|#RRGGBB> | tema consumo|color | sonido on|off | on | off',
    help: 'Uso: /then (prende o apaga) · /then estado · /then otra vez · /then color (ver colores) · /then color violeta · /then color #D97757 · /then tema consumo · /then sonido off',
    soundOn: 'Then suena al terminar cada turno con opciones. /then sonido off lo calla.',
    soundOff: 'Then ya no suena. /then sonido on lo vuelve a prender.',
    again: 'Ahí están otra vez las últimas opciones.', noLast: 'Todavía no hay opciones que volver a mostrar.',
    status: s => `Then está ${s.isOn ? 'prendido' : 'apagado'} · tema ${s.theme} · color ${s.color} · sonido ${s.isSoundOn ? 'prendido' : 'apagado'} · idioma español. /then ${s.isOn ? 'off lo apaga' : 'on lo prende'}.`,
    themes: { usage: 'consumo', color: 'color' },
    themeSet: n => (n === 'consumo' ? 'Tema consumo: cada fila toma el color de lo que gasta.' : 'Tema color: todas las filas en el color de /then color.'),
    themeList: c => `Tema de Then: ${c}. /then tema consumo pinta cada fila por lo que gasta; /then tema color las pinta todas en un color.`,
    colors: { blue: 'azul', violet: 'violeta', green: 'verde', amber: 'ámbar', pink: 'rosa', cyan: 'cian' },
    colorList: c => `Color de Then: ${c}. Para cambiarlo: /then color azul | violeta | verde | ámbar | rosa | cian, o /then color #RRGGBB (por ejemplo #D97757). /then color normal vuelve al de /config.`,
    colorSet: c => `Then ahora es ${c}. La banda ya se dibuja con ese color.`,
    colorBad: a => `No conozco el color «${a}». Usa azul, violeta, verde, ámbar, rosa, cian o un #RRGGBB.`,
    colorReset: 'Then vuelve al color de /config.',
  },
  en: {
    title: 'What next?', hint: ['3 = pick · +1 3 = several + Enter', '3 = pick · +1 3 = several', '3 = pick'], hintStar: '★ suggested', hintMark: '! = needs Enter', hintFree: ['type your request and Enter', 'type and Enter'],
    hintMulti: ['picking several: add numbers · Enter sends', 'add numbers · Enter sends', 'Enter sends'],
    hintRisky: ['hard to undo: Enter confirms it', 'Enter confirms it'],
    hintTyped: n => [`Enter sends ${n.join(' and ')} with what you add`, `Enter sends ${n.join(' and ')}`, 'Enter sends'], esc: 'Esc = hide',
    badge: '★ suggested', column: 'usage ▾', usage: { none: 'none', low: 'low', medium: 'med', high: 'high' },
    free: 'Something else', freeDetail: ['none of these: type your own', 'type your own'],
    writing: '✎ Writing your own', writingDetail: ['type below and Enter; sent as is', 'type below, Enter', 'Enter sends'], option: 'Option', confirmed: 'Confirmed: do only that, and say first what it touches.',
    waiting: 'Waiting', waitingHint: ['I continue when it ends; type to do something else', 'I continue when it ends'], waitingFor: m => `for ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}`, wakeup: 'the next scheduled wake-up',
    off: 'Then is off. /then turns it back on.', on: 'Options on: each turn ends with 4 to pick by number.',
    command: 'Turn the options at the end of each turn on or off, or change their color',
    argumentHint: '[again] | status | color <name|#RRGGBB> | theme usage|color | sound on|off | on | off',
    help: 'Usage: /then (on/off) · /then status · /then again · /then color (list colors) · /then color violet · /then color #D97757 · /then theme usage · /then sound off',
    soundOn: 'Then chimes when a turn ends with options. /then sound off mutes it.',
    soundOff: 'Then is muted. /then sound on turns the chime back on.',
    again: 'The last options are back.', noLast: 'No options to bring back yet.',
    status: s => `Then is ${s.isOn ? 'on' : 'off'} · theme ${s.theme} · color ${s.color} · sound ${s.isSoundOn ? 'on' : 'off'} · language English. /then ${s.isOn ? 'off turns it off' : 'on turns it on'}.`,
    themes: { usage: 'usage', color: 'color' },
    themeSet: n => (n === 'usage' ? 'Usage theme: each row takes the color of what it spends.' : 'Color theme: every row in the /then color.'),
    themeList: c => `Then's theme: ${c}. /then theme usage paints each row by what it spends; /then theme color paints them all in one color.`,
    colors: { blue: 'blue', violet: 'violet', green: 'green', amber: 'amber', pink: 'pink', cyan: 'cyan' },
    colorList: c => `Then is ${c}. To change it: /then color blue | violet | green | amber | pink | cyan, or /then color #RRGGBB (e.g. #D97757). /then color default goes back to /config.`,
    colorSet: c => `Then is now ${c}. The band draws in it right away.`,
    colorBad: a => `Unknown color "${a}". Use blue, violet, green, amber, pink, cyan or a #RRGGBB.`,
    colorReset: 'Then is back to the color set in /config.',
  },
}
let T: Words = WORDS_BY.es
let languageSetting = 'auto'
const languageOf = (setting: string, sessionLanguage: unknown) =>
  setting === 'english' ? 'en' : setting === 'español' ? 'es' : /^(es|span|espa)/i.test(String(sessionLanguage ?? '')) ? 'es' : 'en'

// plan-progress's recipe (one lightness, white on the colour at 4.5:1 or better, a tinted strip with pixel dots) in a
// colour of its own, blue by default so a choice never reads as a running plan (violet) or a question (amber). The
// person picks another in /config (the `color` option); every other colour of the band is drawn from it
const PALETTE: Record<string, number[]> = {
  blue: [43, 116, 170],
  violet: [120, 88, 202],
  green: [24, 128, 58],
  amber: [165, 94, 0],
  pink: [180, 56, 118],
  cyan: [13, 118, 134],
}
const DARK_BG = [24, 24, 27]
const LIGHT_BG = [255, 255, 255]
const WHITE = [255, 255, 255]
const NEAR_BLACK = [34, 34, 38]
let ACCENT = PALETTE.blue as number[]
// the pills' text: white where it reads at 4.5:1 on the accent, a near black on a light custom colour
let INK = '#FFFFFF'
let isLight = false

const hex = (c: number[]) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
const mix = (a: number[], b: number[], m: number) => a.map((v, i) => v + ((b[i] ?? 0) - v) * m)
const relLum = (c: number[]) => {
  const l = c.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * (l[0] ?? 0) + 0.7152 * (l[1] ?? 0) + 0.0722 * (l[2] ?? 0)
}
const contrast = (a: number[], b: number[]) => (Math.max(relLum(a), relLum(b)) + 0.05) / (Math.min(relLum(a), relLum(b)) + 0.05)

// what `/then color …` accepts, in either language, to the palette's own names
const COLOR_ALIASES: Record<string, string> = {
  azul: 'blue', violeta: 'violet', morado: 'violet', purple: 'violet', verde: 'green', ámbar: 'amber', ambar: 'amber',
  naranja: 'amber', orange: 'amber', rosa: 'pink', rosado: 'pink', cian: 'cyan', turquesa: 'cyan', teal: 'cyan',
}
// a colour the person typed after `/then color`: a palette name (either language) or a #RRGGBB; null when it is neither
export function parseColor(arg: string): string | null {
  const word = arg.trim().toLowerCase()
  if (/^#?[0-9a-f]{6}$/.test(word)) return `#${word.replace('#', '')}`
  const name = COLOR_ALIASES[word] ?? word
  return PALETTE[name] ? name : null
}
// a stored choice as pickAccent takes it: a #RRGGBB is the custom colour
const accentOf = (chosen: string) => (chosen.startsWith('#') ? pickAccent('custom', chosen) : pickAccent(chosen, null))

// a palette name, or with «custom» the #RRGGBB the person wrote; anything unreadable keeps the blue
export function pickAccent(name: unknown, custom: unknown): { accent: number[]; ink: string } {
  const typed = typeof custom === 'string' ? /^#?([0-9a-f]{6})$/i.exec(custom.trim())?.[1] : undefined
  const fromHex = typed ? [0, 2, 4].map(i => parseInt(typed.slice(i, i + 2), 16)) : undefined
  const accent = (name === 'custom' ? fromHex : PALETTE[String(name)]) ?? (PALETTE.blue as number[])
  return { accent, ink: contrast(accent, [255, 255, 255]) >= 4.5 ? '#FFFFFF' : '#1A1A1A' }
}
const accent = () => hex(ACCENT)
const tint = () => hex(mix(isLight ? LIGHT_BG : DARK_BG, ACCENT, isLight ? 0.12 : 0.2))
const dots = () => hex(mix(isLight ? LIGHT_BG : DARK_BG, ACCENT, isLight ? 0.45 : 0.55))
const hash = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}
// a braille trail that thickens toward the right edge, as plan-progress's fill thickens toward its head
function trail(width: number, row: number): string {
  let s = ''
  for (let col = 0; col < width; col++) {
    const dense = 0.15 + 0.6 * Math.pow((col + 1) / Math.max(1, width), 1.6)
    let bits = 0
    for (let k = 0; k < 8; k++) if (hash(col + row * 97, k) < dense * 0.5) bits |= 1 << k
    s += String.fromCharCode(0x2800 + bits)
  }
  return s
}
// the rows a drawn tree takes as the terminal lays it out: a Text or a Button one, a Raster its rows, a column the sum
// of its children and gaps, a row its tallest child. An estimate (no wrapping counted), enough to budget the band.
// `engine` is what `next(e)` answers above the prompt since every plugin has a row of its own there: a stand-in for
// this plugin's row as the engine would draw it, which is nothing
export function rowsOf(node: unknown): number {
  if (!node || typeof node !== 'object') return 0
  const el = node as { type?: string; props?: Record<string, unknown>; children?: unknown[] }
  const p = el.props ?? {}
  if (el.type === 'engine') return 0
  if (el.type === 'Raster') return Number(p.rows ?? 1)
  if (el.type === 'Client') return Number(p.height ?? 1)
  if (el.type !== 'Box') return 1
  if (p.display === 'none' || p.position === 'absolute') return 0
  const kids = (el.children ?? []).filter(k => k && typeof k === 'object')
  const around = ['marginTop', 'marginBottom', 'paddingTop', 'paddingBottom'].reduce((n, k) => n + Number(p[k] ?? 0), 0)
  if (p.flexDirection === 'column') return kids.reduce((n: number, k) => n + rowsOf(k), 0) + Number(p.gap ?? p.rowGap ?? 0) * Math.max(0, kids.length - 1) + around
  return Math.max(kids.length > 0 ? 1 : 0, ...kids.map(rowsOf)) + around
}

// the longest wording there is room for, if any
const fitting = (wordings: string[], w: number) => wordings.find(s => cellsOf(s) <= w) ?? ''
// the gold of the suggested star, over every strip at 4.5:1 or better: the shades it twinkles through, and the one it
// rests on. A light theme takes dark golds, the bright ones vanish there
const GOLDS = {
  dark: { shades: ['#FFE9A8', '#F2C14E', '#B8923C', '#F2C14E'], still: '#F2C14E' },
  light: { shades: ['#7A5300', '#8A5E00', '#7A5300', '#8A5E00'], still: '#7A5300' },
}
// how much an option would spend: a three-cell meter in plan-progress's done, waiting and error hues, the lighter
// set where they sit on a dark strip
const USAGES: Usage[] = ['none', 'low', 'medium', 'high']
// a row's own colour under the usage theme: plan-progress's grey, done, waiting and error hues at one lightness,
// each with white text at 4.5:1 or better
const USAGE_BASE: Record<Usage, number[]> = { none: [107, 106, 115], low: [24, 136, 58], medium: [173, 100, 0], high: [197, 53, 62] }
const USAGE_COLOR: Record<'dark' | 'light', Record<Usage, string>> = {
  dark: { none: '#A7A5AE', low: '#4FA569', medium: '#C0883B', high: '#D67278' },
  light: { none: '#5B5B5E', low: '#157632', medium: '#905300', high: '#B13038' },
}
const meter = (u: Usage) => {
  const n = USAGES.indexOf(u)
  return `${'▮'.repeat(n)}${'▯'.repeat(3 - n)} ${T.usage[u].padEnd(5)}`
}
const METER_W = 9
// set while the band is on screen: a digit typed into the empty composer picks only then
let isBandShown = false

// the chime a turn with options ends on. macOS plays it through the engine (afplay); a Windows terminal has no
// player of its own, so there it is Windows PowerShell's SoundPlayer: one program, a fixed command, run in the
// plugin's folder so the file is named by a fixed relative path. Nothing else is ever run
function chime($: EngineInterface) {
  if (/^[A-Za-z]:/.test($.plugin.root)) {
    void $.process
      .run(['powershell', '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "(New-Object Media.SoundPlayer 'sounds\\listo.wav').PlaySync()"], {
        cwd: $.plugin.root,
        timeoutMs: 5000,
      })
      .catch(() => undefined)
    return
  }
  void $.audio.play({ asset: 'sounds/listo.wav' }).catch(() => undefined)
}

// ---------- where nobody can see a band ----------

// whether anything draws this session. An answer that fails counts as yes: the mod goes on as in a terminal
async function hasScreen($: EngineInterface): Promise<boolean> {
  try {
    return (await $.session.surfaces()).length > 0
  } catch {
    return true
  }
}

// a run whose reply a program reads (`claude -p`, the SDK). Only asked where nothing draws. The desktop app starts like
// one and draws a moment later, so it is told apart by the name it launches under; a `-p` run that a terminal session
// started can still carry that session's own (`cli`). An unknown name or none keeps the options
async function isScriptRun($: EngineInterface): Promise<boolean> {
  try {
    return /^(?:cli$|sdk-)/.test((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) ?? '')
  } catch {
    return false
  }
}

// how long before a turn's end plan-progress's own «done» still counts as the sound of that end
const RANG_MS = 10_000
// plan-progress's bars as a request to the model found them: the state of each by its id, and when
type Bars = { at: number; states: ReadonlyMap<string, string | undefined> }
// the main loop's own bars: those of a subagent and the mod's own of agents change without a sound
const ownBars = async ($: EngineInterface) => {
  const bars = (await read($, planBars)) as PlanBar[]
  return Array.isArray(bars) ? bars.filter(b => b.id !== 'agents:auto' && !b.byAgent) : []
}
async function barsNow($: EngineInterface): Promise<Bars | null> {
  try {
    return { at: await $.clock.now(), states: new Map((await ownBars($)).map(b => [b.id ?? '', b.state])) }
  } catch {
    return null
  }
}
// whether plan-progress already rang for this ending: a bar that closed, failed or turned to a question since `was`, the
// request before the one that wrote the closing reply, whose calls are the turn's last. One ending, one sound, however
// long that reply took to write. With its sounds off it rang nothing, whatever its bars say
async function hasPlanRung($: EngineInterface, was: Bars | null): Promise<boolean> {
  try {
    if ((await read($, planPrefs))?.sounds === false) return false
    const bars = await ownBars($)
    if (bars.length === 0) return false
    const now = await $.clock.now()
    return bars.some(b =>
      b.state === 'done'
        ? typeof b.endedAt === 'number' && (now - b.endedAt < RANG_MS || (was !== null && b.endedAt >= was.at))
        : (b.state === 'needs_input' || b.state === 'error') && was !== null && was.states.get(b.id ?? '') !== b.state,
    )
  } catch {
    return false
  }
}
// its bars still at work, by id, for a turn sent back: that stop is Then's, and plan-progress asks about none on the next
async function openBars($: EngineInterface): Promise<string[]> {
  try {
    return (await ownBars($)).filter(b => b.state === 'running').flatMap(b => b.id ?? [])
  } catch {
    return []
  }
}

// ---------- the offer: up, set aside, picked ----------

async function clear($: EngineInterface) {
  disarm()
  const o = await read($, offer)
  if (o) await update($, lastOffer, () => ({ ...o, isFree: false }), { lasts: 'transcript' })
  await update($, offer, () => null, { lasts: 'transcript' })
  await update($, selected, () => null)
  await update($, typed, () => null)
  if (mailbox) await publish($, mailbox, null)
}

// puts an offer (back) up, on the band and in the mailbox alike. It takes an id of its own: a pick still lying in the
// mailbox for the one it was before is not sent again. `isOnlyIfNone` keeps one that arrived meanwhile.
// The mailbox gets what the write answers, here and below: a `read` later in the same event may still see the value from
// before it
async function show($: EngineInterface, o: Offer, isOnlyIfNone = false) {
  const now = await $.clock.now()
  sending = null
  const up = await update($, offer, held => (isOnlyIfNone && held) || { ...o, at: now, isFree: false }, { lasts: 'transcript' })
  if (mailbox) await publish($, mailbox, up)
}

// how long a digit waits in the box before it is sent: enough to go on («2 pero sin commit») or take it back with
// Backspace, too short to feel like a wait
const GRACE_MS = 450
let pickTimer: Timer | null = null

function disarm() {
  pickTimer?.cancel()
  pickTimer = null
}

function arm($: EngineInterface, n: number, at: number) {
  disarm()
  const timer: Timer = $.clock.after(GRACE_MS, () => void sendArmed($, n, at, () => pickTimer === timer).catch(() => undefined))
  pickTimer = timer
}

// the digit goes only if nothing happened meanwhile: the same offer is up, still drawn, and the box holds the digit alone
async function sendArmed($: EngineInterface, n: number, at: number, isStill: () => boolean) {
  const o = await read($, offer)
  const { text } = await $.prompt.read()
  if (!isStill() || !isBandShown || !o || o.at !== at || o.isFree || text !== String(n)) return
  pickTimer = null
  // out of the box first: a digit that cannot be taken out (a dialog has the keys) is left for Enter to send
  const { isFilled } = await $.prompt.fill({ text: '' })
  if (isFilled) return pressPick($, n)
  await update($, typed, t => (t ? { ...t, isGoing: false } : t))
}

// ---------- the mailbox: another app on this machine shows the offer and picks from it ----------

// when a turn ends, the offer is also written to <config dir>/then/<session>.offer.json, or `{"id":null}` when there is
// none; an app beside the terminal (a notch, a menu bar) may show it and write <session>.pick.json `{"id", "pick"}`,
// which Then reads while the offer is up and sends at once, one that is hard to undo too: that app is the one that asks
// before it. The id is the offer's own, so a pick
// left from an earlier offer never lands on a new one. Nothing leaves the machine
let mailbox: string | null = null
let pickWatch: Timer | null = null

// where this session's mailbox sits, asked of the session itself: a reload loses the variable, not the offer
async function findMailbox($: EngineInterface): Promise<string | null> {
  try {
    return mailboxOf((await $.session.info()).transcriptPath, await $.session.id())
  } catch {
    return null
  }
}

async function publish($: EngineInterface, base: string, o: Offer | null) {
  pickWatch?.cancel()
  pickWatch = null
  const shown = o && !o.isFree ? o : null
  const body = offerBody('claude', shown ? { id: shown.at, options: shown.options, suggested: shown.suggested } : null)
  await $.fs.write(`${base}.offer.json`, JSON.stringify(body)).catch(() => undefined)
  if (shown) pickWatch = $.clock.every(500, () => void readPick($, base, shown.at))
}

async function readPick($: EngineInterface, base: string, id: number) {
  let pick: { id?: unknown; pick?: unknown }
  try {
    pick = JSON.parse(await $.fs.read(`${base}.pick.json`))
  } catch {
    return
  }
  const o = await read($, offer)
  const n = Number(pick?.pick)
  if (!o || o.isFree || o.at !== id || pick?.id !== id || !Number.isInteger(n) || n < 1 || n > o.options.length) return
  await pressPick($, n)
}

// how many rows of agents plan-progress draws under one bar, given at most `budget`. A copy of its own rule (`FOLD_MS`,
// `FAILED_ROWS` and `visibleAgents` in its register.tsx), so it follows a change there: every agent of the batch, the
// finished ones too; 5 s after the last one ends only the failed stay
export function stripRows(b: PlanBar, budget: number, now: number): number {
  const agents = b.agents ?? []
  if (b.isFolded) return 0
  if (b.agentsDoneAt && now - b.agentsDoneAt > 5000) return Math.min(3, budget, agents.filter(a => a.state === 'error').length)
  return Math.min(agents.length, budget)
}

// the rows its bars take in all: a row a bar, one more for a note it shows, and the agents' (`stripRoom` there). In a
// terminal the agents get only what the bars, the notes and `own`, the rows it leaves this band, do not take of
// `maxRows`; elsewhere, with no `maxRows`, as many as ever
export function planRows(bars: PlanBar[], now: number, maxRows: number | undefined, own: number): number {
  const most = bars.length >= 3 ? 3 : bars.length === 2 ? 4 : 5
  const noted = bars.length + bars.filter(b => b.note && b.state !== 'running').length
  // where even one line of options would not fit beside them, it draws the bars without their notes (`showsNotes` there)
  const rows = maxRows !== undefined && noted + 2 > maxRows ? bars.length : noted
  const sharing = bars.filter(b => stripRows(b, most, now) > 0).length
  const budget = maxRows === undefined ? most : Math.min(most, Math.max(0, Math.floor((maxRows - own - noted) / Math.max(1, sharing))))
  return bars.reduce((n, b) => n + stripRows(b, budget, now), rows)
}

// those rows and the gap before the band. 0 where plan-progress is not installed, its bars are hidden, or its state
// cannot be read
async function planRowsAbove($: EngineInterface, maxRows: number | undefined, own: number): Promise<number> {
  try {
    if (!(await read($, planOpen))) return 0
    const bars = (await read($, planBars)) as PlanBar[]
    if (!Array.isArray(bars) || bars.length === 0) return 0
    const now = await $.clock.now()
    return planRows(bars, now, maxRows, own) + 1
  } catch {
    return 0
  }
}

// ---------- the wait: what a turn without options is paused on, and since when ----------

const MINUTE_MS = 60_000
let waitTick: Timer | null = null

function unwatchWait() {
  waitTick?.cancel()
  waitTick = null
}

// the minutes the line shows go up once a minute, and only while something is awaited
function watchWait($: EngineInterface) {
  unwatchWait()
  waitTick = $.clock.every(MINUTE_MS, () => void countWait($).catch(() => undefined))
}

async function countWait($: EngineInterface) {
  const now = await $.clock.now()
  await update($, waiting, w => (w ? { ...w, minutes: Math.round((now - w.since) / MINUTE_MS) } : w))
}

// the numbers a `+` draft marks, in the order typed: «+2 4» → [2, 4]. Read as Enter will read it, so a number inside the
// person's own words («+1 haz 3 commits») ticks no row
export const draftPicks = (draft: string) => parsePick(draft)?.picks ?? []

// the rows a draft with no `+` is about to pick, read as Enter will read it, so a false one shows before it is sent; null
// when it is no pick
export function typedPicks(draft: string, count: number): number[] | null {
  const pick = /^\s*\+/.test(draft) ? null : parsePick(draft)
  return pick && !isEmptyFree(pick) && pick.picks.every(n => n <= count || n === FREE) ? pick.picks : null
}
// the rows a `+` draft marks, of the ones there are
const plusPicks = (draft: string, count: number) => draftPicks(draft).filter(n => n <= count || n === FREE)

// a click on a row while picking several adds or removes its number in the draft, which the band then follows. What the
// person had already written beside the numbers stays; the numbers come from the ticks, since the box can read empty.
// `isKept`: a row already ticked stays so
async function toggleRow($: EngineInterface, n: number, isKept = false) {
  disarm()
  // ticking a row is choosing among the options again
  await leaveFree($)
  const { text } = await $.prompt.read().catch(() => ({ text: '' }))
  const draft = parsePick(text)
  const words = draft ? draft.rest : text.trim().replace(/^\+\s*/, '')
  const now = (await read($, selected)) ?? draft?.picks.filter(x => x !== FREE) ?? []
  const next = !now.includes(n) ? [...now, n] : isKept ? now : now.filter(x => x !== n)
  // the last one unticked: only the person's words are left, with no «+» that would go out alone
  if (next.length === 0) {
    const rows = typedPicks(words, (await read($, offer))?.options.length ?? 0)
    await update($, selected, () => null)
    await update($, typed, () => (rows ? { picks: rows, isGoing: false } : null))
    await $.prompt.fill({ text: words })
    return
  }
  await update($, selected, () => next)
  await update($, typed, () => null)
  const numbers = `+${next.join(' ')}`
  const whole = words ? `${numbers} ${words}` : numbers
  // words that open with a number of their own («3 archivos fallan») would read as one more row: a dash keeps them apart
  await $.prompt.fill({ text: String(draftPicks(whole)) === String(next) ? whole : `${numbers} — ${words}` })
}

// the free row keeps the band up while the person writes, and a digit then types as a digit
async function startFree($: EngineInterface) {
  await update($, typed, () => null)
  await update($, offer, o => (o ? { ...o, isFree: true } : o), { lasts: 'transcript' })
  // an app beside the terminal stops offering what the person just passed on: a pick there would land on their writing
  if (mailbox) await publish($, mailbox, null)
}

async function leaveFree($: EngineInterface) {
  if (!(await read($, offer))?.isFree) return
  const up = await update($, offer, o => (o ? { ...o, isFree: false } : o), { lasts: 'transcript' })
  if (mailbox) await publish($, mailbox, up)
}

// Esc with the box empty puts the band away (`/then otra vez` brings it back); while the free row is open it only leaves
// that. Answers whether it took the key, which has to be known within 50 ms, so what it starts is not waited for. With
// something in the box Esc is the prompt's own, but a digit about to go does not
export async function escapeBand($: EngineInterface, isShown: boolean): Promise<boolean> {
  disarm()
  if (!isShown) return false
  const o = await read($, offer)
  if (!o || (await $.prompt.read()).text !== '') return false
  void (o.isFree ? leaveFree($) : clear($)).catch(() => undefined)
  return true
}

// a press on a row: it is sent, unless several are being picked, it is hard to undo, or something is written in the box
// («2 pero sin commit»), which would be left behind. Those are ticked, and Enter sends them with the words
async function pressRow($: EngineInterface, n: number) {
  if ((await read($, selected)) !== null) return toggleRow($, n)
  // on the free row the words are its own
  if (n === FREE) return startFree($)
  const { text } = await $.prompt.read().catch(() => ({ text: '' }))
  const isTick = text.trim() !== '' || (await read($, typed)) !== null || (await read($, offer))?.options[n - 1]?.risky === true
  await (isTick ? toggleRow($, n, true) : pressPick($, n))
}

// the offer being answered right now, by its id. Clearing it takes several calls, and a second key, a double click or a
// pick from the mailbox in the middle would send another turn
let sending: number | null = null

// a press on the band submits the pick as the person's own message, so the transcript reads what was chosen. One that is
// hard to undo gets here only from the mailbox, confirmed there: a call takes no `context`, so what a typed one carries
// beside it goes in the words
async function pressPick($: EngineInterface, n: number) {
  if (n === FREE) return startFree($)
  const o = await read($, offer)
  const chosen = o?.options[n - 1]
  if (!o || !chosen || sending === o.at) return
  sending = o.at
  await clear($)
  const sent = await $.prompt.submit({ text: `${T.option} ${n}: ${chosen.title}${chosen.detail ? ` — ${chosen.detail}` : ''}${chosen.risky ? `. ${T.confirmed}` : ''}`, asUser: true }).catch(() => null)
  // it did not go in (another hook, a limit): the options come back, or the key would have eaten them
  if (!sent || sent.drop !== undefined) await show($, o, true)
}

// who counts as the person answering: at the prompt, from their phone (`bridge`), through an SDK host or from Slack
const PERSON: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk', 'slack-ping'])
// what `/then sonido …` takes, in either language
const SOUND_WORDS: Record<string, boolean | undefined> = {
  on: true, prender: true, prende: true, prendido: true, encendido: true, sí: true, si: true, yes: true,
  off: false, apagar: false, apaga: false, apagado: false, no: false, silencio: false, callar: false, mute: false,
}
// a message that is option numbers and nothing else
const ONLY_NUMBERS = /^[\s+,]*[1-5](?:[\s+,]+[1-5])*\s*$/

export const register: Register = (on, options) => {
  const picked = pickAccent(options?.color, options?.customColor)
  const configTheme = options?.theme === 'color' ? 'color' : 'usage'
  const configColor = options?.color === 'custom' ? String(options?.customColor ?? '') : String(options?.color ?? 'blue')
  languageSetting = String(options?.language ?? 'auto')
  ACCENT = picked.accent
  INK = picked.ink

  // per-turn bookkeeping; a reload just starts a fresh count
  let workCalls = 0
  let hasOffered = false
  let hasAsked = false
  let hasNudged = false
  let isSoundOn = true
  // plan-progress's bars at the last request to the model, and at the one before it
  let barsAtStep: Bars | null = null
  let barsBefore: Bars | null = null
  // the shells and monitors a turn gave options over: Claude judged them no wait, so a later stop does not either
  const settled = new Set<string>()

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      workCalls = 0
      hasOffered = false
      hasAsked = false
      hasNudged = false
      // the pick is in by now. A rewind to before it puts the same offer back, with the same id, to be picked again
      sending = null
      barsAtStep = barsBefore = await barsNow($)
      unwatchWait()
      await update($, waiting, () => null)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.start', async ($, e, next) => {
    const rows = await $.config.list().catch(() => [])
    T = WORDS_BY[languageOf(languageSetting, rows.find(row => row.key === 'language')?.value)]
    await $.command.register({ name: 'then', description: T.command, argumentHint: T.argumentHint })
    const storedTheme = await $.store.get(STORE_THEME)
    if (typeof storedTheme === 'string' && THEMES.includes(storedTheme)) await update($, bandTheme, () => storedTheme)
    const storedColor = await $.store.get(STORE_COLOR)
    if (typeof storedColor === 'string' && parseColor(storedColor)) await update($, color, () => storedColor)
    isSoundOn = (await $.store.get(STORE_SOUND)) !== false
    const stored = await $.store.get(STORE_ON)
    if (stored === false) await update($, isOn, () => false)
    const theme = rows.find(row => row.key === 'theme')
    isLight = /light/i.test(String(theme?.value ?? 'dark'))
    // an offer already here came back with a resumed session or outlived a reload of the mod: the mailbox hears of it
    // again, and its picks are watched again
    const up = await read($, offer)
    if ((await hasScreen($)) || !(await isScriptRun($))) mailbox = (await findMailbox($)) ?? mailbox
    // one left on the free row with nothing written comes back as options, not as a mode nobody remembers being in
    if (up?.isFree && !(await $.prompt.read().catch(() => ({ text: '' }))).text) await leaveFree($)
    else if (up && mailbox) await publish($, mailbox, up)
    // so does a wait that outlived a reload: its minutes count on
    if (await read($, waiting)) watchWait($)

    return next(e)
  }).catch(($, e, next) => next(e))

  // a session that ends takes its two mailbox files with it, so none is left saying options are up. The offer itself is
  // not touched: the last write decides what a resume brings back
  on('session.end', async ($, e, next) => {
    disarm()
    unwatchWait()
    pickWatch?.cancel()
    pickWatch = null
    const base = mailbox
    mailbox = null
    if (base) await Promise.all([`${base}.offer.json`, `${base}.pick.json`].map(path => $.fs.remove(path).catch(() => undefined)))

    return next(e)
  }).catch(($, e, next) => next(e))

  // the hooks that sit in a chain (a setting, a tool call, a prompt, the stop) fail open: if one of them
  // throws, the event goes on as if Then were not there
  // the terminal theme only tells the band light from dark strips; the setting passes on untouched
  on('config.set', { key: 'theme' }, ($, e, next) => {
    isLight = /light/i.test(String(e.value))

    return next(e)
  }).catch(($, e, next) => next(e))

  // a bare digit typed into the empty composer while the band is up picks that option on its own, no Enter: it lands in
  // the box and goes a moment later, unless something else is typed. The band's Buttons carry no hotkey, which would
  // draw its own "1:" in front of the pill
  on('prompt.edit', async ($, e, next) => {
    // whatever this edit is, the digit before it is no longer alone
    disarm()
    const draft = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)
    const o = isBandShown ? await read($, offer) : null
    const live = o && !o.isFree ? o : null
    // a pasted digit has no `key`: it is a quantity or an id from elsewhere, and lands as text
    const isKey = e.key !== undefined && !e.key.ctrl && !e.key.meta
    const digit = live && isKey && e.text === '' && /^[1-9]$/.test(e.inputText) ? Number(e.inputText) : 0
    if (digit === FREE) {
      await startFree($)

      return { text: e.text, cursor: e.cursor }
    }
    // a step that is hard to undo never goes on one key: the digit ticks its row, as «+3» does, and Enter confirms it
    if (live && live.options[digit - 1]?.risky) {
      await update($, selected, () => [digit])

      return next({ ...e, inputText: `+${digit}` })
    }
    // a draft that starts with `+` picks several: the digits typed after it mark their rows, Enter sends them all
    const marks = live && draft.trimStart().startsWith('+') ? plusPicks(draft, live.options.length) : null
    if (marks !== null || (await read($, selected)) !== null) await update($, selected, () => marks)
    // one that picks with no `+` shows the rows it would send
    const rows = live ? typedPicks(draft, live.options.length) : null
    const isGoing = live !== null && digit > 0 && digit <= live.options.length
    if (rows !== null || (await read($, typed)) !== null) await update($, typed, () => (rows ? { picks: rows, isGoing } : null))
    if (isGoing) arm($, digit, live.at)

    return next(e)
  }).catch(($, e, next) => next(e))

  // the box also changes with no edit (a clear, an undo, a recalled entry): the ticks follow what it holds now. Then's
  // own fill was ticked before it was written, and a second click may be ahead of it
  on('prompt.change', async ($, e, next) => {
    const o = await read($, offer)
    const live = o && !o.isFree ? o : null
    const isOwn = e.origin.kind === 'plugin' && e.origin.name === 'then'
    const marks = live && e.text.trimStart().startsWith('+') ? plusPicks(e.text, live.options.length) : null
    if (!(isOwn && marks) && (marks !== null || (await read($, selected)) !== null)) await update($, selected, () => marks)
    const rows = live ? typedPicks(e.text, live.options.length) : null
    if (rows !== null || (await read($, typed)) !== null) await update($, typed, was => (rows ? { picks: rows, isGoing: was?.isGoing === true && e.text === String(rows[0]) } : null))

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.key', { component: 'Prompt', key: 'escape' }, async ($, e, next) => ((await escapeBand($, isBandShown)) ? {} : next(e))).catch(($, e, next) => next(e))

  on('prompt.compose', async ($, e, next) => {
    const result = await next(e)
    if (!(await read($, isOn))) return result
    // a script reads the reply as it is written, block and all: it gets no rule, and the stop below no reminder
    if (e.surfaces.length === 0 && e.traits.includes('print') && (await isScriptRun($))) return result

    return { sections: [...result.sections, { id: 'then:rules', text: RULES_WITH_WAKEUPS, scope: 'session' as const }] }
  }).catch(($, e, next) => next(e))

  // the main loop's reply is read once it is in: a <then> block becomes the band
  on('turn.step', async function* ($, e, next) {
    // once sent back for its options, what rang before the first closing reply still counts
    if (!e.agentId && !hasNudged) {
      barsBefore = barsAtStep
      barsAtStep = await barsNow($)
    }
    const response = yield* next(e)
    if (e.agentId || !response.answer.includes('<then>') || !(await read($, isOn))) return response
    const parsed = parseBlock(response.answer)
    if (!parsed) return response
    const now = await $.clock.now()
    sending = null
    await update($, offer, () => ({ title: T.title, options: parsed.options, at: now, suggested: parsed.suggested }), { lasts: 'transcript' })
    hasOffered = true

    return response
  }).catch(async function* ($, e, next) {
    return yield* next(e)
  })

  // the transcript draws the reply without its block; the stored message keeps it, so Claude still reads what it offered
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) =>
    e.props.text.includes('<the') || /<t?h?e?n?$/.test(e.props.text) ? next({ ...e, props: { ...e.props, text: stripBlock(e.props.text) } }) : next(e),
  )

  // a turn that ends with options chimes, once, as it hands the prompt back
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId && hasOffered && isSoundOn && (await read($, isOn)) && (await hasScreen($)) && !(await hasPlanRung($, barsBefore))) chime($)

    return result
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    if (!e.agentId) {
      workCalls += 1
      if (e.tool === 'AskUserQuestion') hasAsked = true
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // a number typed in the composer while an offer is up becomes that option; anything else just moves on
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !PERSON.has(e.origin.kind)) return next(e)
    disarm()
    const o = await read($, offer)
    if (!o || sending === o.at) return next(e)
    sending = o.at
    await clear($)
    // after row 5 the words are the person's own, whatever number they start with. Numbers alone are still a pick: the
    // options are in view, and they changed their mind
    if (o.isFree && !ONLY_NUMBERS.test(e.text)) {
      // «5 mejor revisa los logs» says the 5 again; «5 commits atrás» and «5.2» are theirs
      const text = e.text.trim()
      const again = text.startsWith(String(FREE)) ? parsePick(text) : null
      const own = again?.picks.length === 1 ? again.rest : text

      return own ? next({ ...e, context: [...(e.context ?? []), pickContext(o, [FREE], own)] }) : next(e)
    }
    const pick = parsePick(e.text)
    if (!pick || pick.picks.some(n => n > o.options.length && n !== FREE)) return next(e)
    if (isEmptyFree(pick)) return next(e)

    return next({ ...e, context: [...(e.context ?? []), pickContext(o, pick.picks, pick.rest)] })
  }).catch(($, e, next) => next(e))

  // a turn that did work or answered something and ended without options is sent back once to offer them. That is
  // decided before the hooks beneath run: a turn sent back has not ended, so a settings hook (a notifier, a notch) must
  // not hear a stop that is not one and chime "done" twice. A hook beneath that blocks too is heard on the next stop.
  // A turn paused on background work that will wake it is the exception: sending it back spends a whole model call to
  // ask what the person nearly always answers with "wait". The band says what it is waiting for instead, so nobody is
  // left with only the recap, and the options come with the turn the work wakes
  on('classic.Stop', async ($, e, next) => {
    if (!(await read($, isOn))) return next(e)
    const isSeen = await hasScreen($)
    if (!isSeen && (await isScriptRun($))) return next(e)
    const said = (e.last_assistant_message ?? '').trim()
    // a reload in the middle of the turn forgets it, and the reply still says so
    hasOffered ||= parseBlock(said) !== null
    if (hasOffered) for (const t of e.background_tasks ?? []) if (canOutlive(t)) settled.add(t.id)
    // a one-shot wake-up is a wait; a recurring one is always pending, and would excuse every turn of the session
    const wakeup = (e.session_crons ?? []).some(c => !c.recurring) ? [T.wakeup] : []
    const awaited = hasOffered || hasAsked ? [] : [...awaitedWork(e.background_tasks, settled), ...wakeup]
    const isQuiet = e.stop_hook_active || hasOffered || hasAsked || hasNudged || !isSeen || awaited.length > 0 || (workCalls === 0 && !said)
    if (!isQuiet && !ASKS.test(said)) {
      hasNudged = true

      return { block: nudge(await openBars($)) }
    }
    if (awaited.length > 0) {
      // the line itself does not depend on a clock that answers
      const since = await $.clock.now().catch(() => null)
      await update($, waiting, () => ({ work: awaited, since: since ?? 0, minutes: 0 }))
      if (since !== null) watchWait($)
    }
    // a turn nobody typed (a notification, a schedule) that ends with no options leaves the ones from before out of
    // date; one that did nothing at all leaves them as they were
    const isStale = awaited.length > 0 || (!hasOffered && (workCalls > 0 || said !== ''))
    const up = isStale ? null : await read($, offer)
    if (isStale) await clear($)
    // the offer is in the mailbox before the hooks beneath hear the stop, so an app they tell finds it there
    mailbox = mailboxOf(e.transcript_path, e.session_id) ?? mailbox
    if (mailbox) await publish($, mailbox, up)

    return next(e)
  }).catch(($, e, next) => next(e))

  // `/then` turns it on or off; `/then on|off` says which; `/then estado` only tells how it is set; `/then color …` lists, sets or resets the band's colour
  on('command.run', { command: 'then' }, async ($, e) => {
    const [verb = '', ...rest] = e.args.trim().split(/\s+/)
    const word = verb.toLowerCase()
    const arg = rest.join(' ')
    const nameOf = (c: string) => (c.startsWith('#') ? c : (T.colors[c] ?? c))
    if (word === 'estado' || word === 'status') {
      const theme = (await read($, bandTheme)) ?? configTheme

      return { text: T.status({ isOn: await read($, isOn), theme: T.themes[theme] ?? theme, color: nameOf((await read($, color)) ?? configColor), isSoundOn }) }
    }
    if (word === 'color' || word === 'colour' || word === 'colores') {
      const current = (await read($, color)) ?? configColor
      if (!arg) return { text: T.colorList(nameOf(current)) }
      if (/^(normal|default|reset|config)$/i.test(arg)) {
        await update($, color, () => null)
        await $.store.delete(STORE_COLOR)
        return { text: T.colorReset }
      }
      const chosen = parseColor(arg)
      if (!chosen) return { text: T.colorBad(arg) }
      await update($, color, () => chosen)
      await $.store.set(STORE_COLOR, chosen)
      return { text: T.colorSet(nameOf(chosen)) }
    }
    if (/^(otra|again|de)$/.test(word) || /^(otra vez|de nuevo)$/.test(e.args.trim().toLowerCase())) {
      // nothing would draw them, and a number typed later would still pick
      if (!(await read($, isOn))) return { text: T.off }
      // the ones on screen are the last ones; the ones set aside before them would take their place for good
      const last = (await read($, offer)) ?? (await read($, lastOffer))
      if (!last) return { text: T.noLast }
      await show($, last)
      return { text: T.again }
    }
    if (word === 'theme' || word === 'tema') {
      const asked = { consumo: 'usage', usage: 'usage', uso: 'usage', color: 'color', colour: 'color' }[arg.toLowerCase()]
      if (!asked) return { text: T.themeList(T.themes[(await read($, bandTheme)) ?? configTheme] ?? configTheme) }
      await update($, bandTheme, () => asked)
      await $.store.set(STORE_THEME, asked)
      return { text: T.themeSet(T.themes[asked] ?? asked) }
    }
    if (word === 'sound' || word === 'sonido') {
      // any other word, or none, only asks how it is
      const isAsked = SOUND_WORDS[arg.toLowerCase()]
      if (isAsked !== undefined) {
        isSoundOn = isAsked
        await $.store.set(STORE_SOUND, isSoundOn)
        if (isSoundOn) chime($)
      }
      return { text: isSoundOn ? T.soundOn : T.soundOff }
    }
    if (word && !/^(on|off|prender|apagar)$/.test(word)) return { text: T.help }
    const was = await read($, isOn)
    const next = word ? /^(on|prender)$/.test(word) : !was
    await update($, isOn, () => next)
    await $.store.set(STORE_ON, next)
    if (next && (await read($, waiting))) watchWait($)
    if (!next) {
      unwatchWait()
      await clear($)
    }

    return { text: next ? T.on : T.off }
  })

  // a click on a cut title, whose scroller sits outside its row's Button: the same as pressing the row
  on('ui.message', async ($, e, next) => {
    const press = (e.data as { press?: unknown } | null)?.press
    if (!e.element.startsWith('titulo-') || typeof press !== 'number') return next(e)
    await pressRow($, press)
    return {}
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const o = await read($, offer)
    // settled in one step: a digit typed while the band redraws still finds it up
    const isShown = !e.props.hasSurvey && !e.props.isWorking && (await read($, isOn))
    isBandShown = isShown && o !== null
    if (!isShown) return next(e)
    // the colour `/then color` picked wins over /config; reading it here redraws the band when it changes
    const chosen = await read($, color)
    const painted = chosen ? accentOf(chosen) : picked
    ACCENT = painted.accent
    INK = painted.ink
    // the cells the band has: the engine's own five at the right end are outside them already
    const columns = e.props.bodyColumns || 100
    if (!o) {
      const wait = await read($, waiting)
      if (!wait?.work?.length) return next(e)
      const under = await next(e)
      const { Box: Row, Text: Label } = $.ui.resolve(e)
      const isGapped = under && rowsOf(under) > 0
      const above = isGapped ? 0 : await planRowsAbove($, e.surface === 'terminal' ? e.props.maxRows : undefined, 1)
      // on one line: the hint gives way first, then how long it has been, and the name of the work is cut last
      const label = ` ${T.waiting} `
      const left = Math.max(1, columns - 2 - cellsOf(label) - 1)
      const all = wait.work.join(' · ')
      const since = wait.minutes >= 1 ? ` · ${T.waitingFor(wait.minutes)}` : ''
      const timed = left - cellsOf(since) >= Math.min(12, cellsOf(all)) ? since : ''
      const room = left - cellsOf(timed)
      const work = cellsOf(all) <= room ? all : fitCells(all, room).trimEnd()
      const hint = fitting(T.waitingHint, room - cellsOf(work) - 3)
      const strip = (
        <Row key="then-esperando" flexDirection="row" gap={1} marginLeft={2} marginTop={above > 0 && (e.props.maxRows || 24) - above >= 1 ? 1 : 0}>
          <Label color={INK} backgroundColor={accent()} weight="semibold">{label}</Label>
          <Label wrap="truncate">
            {work}
            <Label dimColor>{`${timed}${hint ? ` · ${hint}` : ''}`}</Label>
          </Label>
        </Row>
      )

      return under ? <Row flexDirection="column" gap={isGapped ? 1 : 0}>{strip}{under}</Row> : strip
    }
    // the band sizes itself to the rows left. One taller than its room scrolls, and the options under the fold are the
    // ones nobody sees: it gives up the meter's heading first, then the free row, then its header line, and the four
    // options stay (5 still picks the free row from the keyboard).
    // What `next(e)` answers stays, under the options. Today the engine gives each plugin a row of its own and that is
    // an empty stand-in; an older one answers what the plugins after this one drew, plan-progress's bars among them,
    // which then cost their rows and a gap here and are not counted again from its state
    const below = await next(e)
    const belowRows = below ? rowsOf(below) : 0
    // the rows this band never gives up, which plan-progress leaves it: the options, and the free row being written on
    const least = o.options.length + (o.isFree ? 1 : 0)
    // in a narrow terminal the pet leaves the prompt's side for a row of the band, which no plugin is told of: a row is
    // kept for it, or the last option would be the one out of view
    const spare = e.surface === 'terminal' && (e.viewport?.columns ?? 100) < 100 ? 1 : 0
    const above = belowRows > 0 ? 0 : await planRowsAbove($, e.surface === 'terminal' ? e.props.maxRows : undefined, least + spare)
    const room = (e.props.maxRows || 24) - (belowRows > 0 ? belowRows + 1 : 0) - above - spare
    // while the person writes on the free row, that row stays before the header does
    const showHeader = room >= (o.isFree ? 6 : 5)
    const showFree = room >= 6 || o.isFree
    const showColumn = room >= 7
    // a blank row between plan-progress's bars and the options; it goes before an option, or the row being written on, would
    const gapAbove = above > 0 && room >= least ? 1 : 0
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els
    // the detail scrolls under the pointer where the surface runs a Client of ours; elsewhere it is cut as plain text.
    // Asked by name: vscode and mobile have a `Client` in the table too, and draw an empty Box for it
    const Client = (e.surface === 'terminal' || e.surface === 'desktop') && 'Client' in els ? els.Client : null
    const hasClicks = e.surface !== 'terminal' || e.viewport?.isFullscreen === true
    const free = o.isFree ? { title: T.writing, details: T.writingDetail } : { title: T.free, details: T.freeDetail }
    const widest = (texts: string[]) => Math.max(0, ...texts.map(cellsOf))
    // either name of the free row counts, so the columns do not move when the person goes to write on it
    const maxTitle = Math.min(48, widest([T.free, T.writing, ...o.options.map(op => op.title)]))
    // the options' alone: the free row has a shorter text to fall back on
    const maxDetail = widest(o.options.map(op => op.detail))
    const hasBadge = o.suggested != null
    const hasMeter = o.options.some(op => op.usage)
    const hasRisk = o.options.some(op => op.risky)
    // every row is one strip of the same width with the same columns, so they line up: box, gap, pill, gap, title,
    // badge, gap, detail, trail, meter, end. What is said comes before what adorns: as the band narrows it gives up, in
    // order, the dotted trail and the badge's word (the star stays) before a word of any detail is cut, then the
    // detail, the meter's word (the bars stay), the gap the detail had, and last the title's tail
    const BOX_W = 3
    let trailW = 4
    let badgeW = hasBadge ? 1 + cellsOf(T.badge) : 0
    let meterW = hasMeter ? 1 + METER_W : 0
    let gapW = 2
    const around = () => BOX_W + 1 + 3 + 1 + badgeW + gapW + trailW + meterW + 1
    // the strips may span the band less its two columns of margin
    const most = Math.min(150, Math.max(24, columns - 2))
    if (around() + maxTitle + maxDetail > most) trailW = 0
    if (around() + maxTitle + maxDetail > most && hasBadge) badgeW = 2
    if (around() + maxTitle > most && hasMeter) meterW = 4
    if (around() + maxTitle > most) gapW = 0
    // and they do up to 110 cells; past that they grow only as far as the texts need, so on a wide terminal the meter
    // does not drift away from short ones
    const W = Math.min(most, Math.max(110, around() + maxTitle + maxDetail))
    const titleW = Math.max(4, Math.min(maxTitle, W - around()))
    const detailW = W - around() - titleW
    // a sliver of a detail says nothing: those cells are left blank
    const hasDetail = detailW >= 10
    const isBadgeShort = hasBadge && badgeW === 2
    const isMeterShort = hasMeter && meterW === 4
    const freeDetail = fitting(free.details, detailW)
    const stripBg = tint()
    const ink = isLight ? '#222226' : '#F0EEFC'
    const dim = isLight ? '#5B5B5E' : '#A7A5AE'
    // a tone chosen for the usual strips gives way to the title's ink where it would not read, as on a light custom colour
    const readable = (tone: string, bg: string, least = 4.5) => (contrast(rgb(tone), rgb(bg)) >= least ? tone : ink)
    // the accent lifted toward white on a dark strip, deepened on a light one, so the star reads on either
    const star = hex(isLight ? mix(ACCENT, [0, 0, 0], 0.15) : mix(ACCENT, [255, 255, 255], 0.45))
    // the free row's pill is the accent faded into the strip until it is chosen: it is the band's, not an option
    const faded = mix(isLight ? LIGHT_BG : DARK_BG, ACCENT, 0.5)
    const freePill = o.isFree ? accent() : hex(faded)
    // faded it is another colour than the accent, so its digit takes whichever ink reads better on it
    const freeInk = o.isFree ? INK : contrast(faded, WHITE) >= contrast(faded, NEAR_BLACK) ? hex(WHITE) : hex(NEAR_BLACK)
    type Row = { n: number; title: string; detail: string; pill?: string; pillInk?: string; isSuggested: boolean; usage?: Usage }
    const several = await read($, selected)
    const draft = several ? null : await read($, typed)
    const marks = several ?? draft?.picks ?? null
    const isUsageTheme = ((await read($, bandTheme)) ?? configTheme) === 'usage'
    const base = isLight ? LIGHT_BG : DARK_BG
    // the star is gold whatever the theme, so the suggested row stands out on any strip
    const golds = GOLDS[isLight ? 'light' : 'dark']
    // a marked row: the strip lit halfway to the accent and its box ticked white
    const markedBg = hex(mix(isLight ? LIGHT_BG : DARK_BG, ACCENT, isLight ? 0.3 : 0.45))
    // an empty box: a square a shade off the strip, so it reads as something to tick
    const boxBg = hex(mix(mix(isLight ? LIGHT_BG : DARK_BG, ACCENT, isLight ? 0.12 : 0.2), isLight ? [0, 0, 0] : [255, 255, 255], isLight ? 0.12 : 0.16))
    const boxInk = readable(dim, boxBg, 3)
    // the tick on its white box: the accent, but for a light custom one
    const tickInk = contrast(ACCENT, WHITE) >= 4.5 ? accent() : hex(NEAR_BLACK)
    const row = (r: Row) => {
      const isMarked = marks?.includes(r.n) ?? false
      // under the usage theme an option takes the colour of what it spends; the free row and the colour theme keep the accent
      const own = isUsageTheme && r.usage && r.n !== FREE ? USAGE_BASE[r.usage] : null
      const rowAccent = own ?? ACCENT
      const bg = isMarked ? (own ? hex(mix(base, own, isLight ? 0.3 : 0.45)) : markedBg) : own ? hex(mix(base, own, isLight ? 0.12 : 0.2)) : stripBg
      const pill = r.pill ?? hex(rowAccent)
      const pillInk = r.pillInk ?? (own ? '#FFFFFF' : INK)
      // a ticked strip is lit toward its colour, where the quieter tones stop reading: everything on it takes the title's
      const quiet = (tone: string) => (isMarked ? ink : readable(tone, bg))
      const still = readable(golds.still, bg)
      const rowDots = own ? hex(mix(base, own, isLight ? 0.45 : 0.55)) : dots()
      const badgeText = fitCells(r.isSuggested ? (isBadgeShort ? ' ★' : ` ${T.badge}`) : '', badgeW)
      const isTitleCut = Client !== null && cellsOf(r.title) > titleW
      const isRisky = o.options[r.n - 1]?.risky === true
      return (
        <Box key={`opcion-${r.n}`} flexDirection="row" marginLeft={2}>
          {r.n === FREE
            ? [<Text key="sin-casilla">{' '.repeat(BOX_W + 1)}</Text>]
            : [
                // its own Button beside the row's: a click ticks it and enters the several mode, or unticks it
                <Button key={`casilla-${r.n}`} label={`${isMarked ? '✓' : '☐'} ${r.n}`} plain onPress={() => toggleRow($, r.n)}>
                  <Text color={isMarked ? tickInk : boxInk} backgroundColor={isMarked ? '#FFFFFF' : boxBg} weight={isMarked ? 'bold' : undefined}>
                    {isMarked ? ' ✓ ' : ' ☐ '}
                  </Text>
                </Button>,
                <Text key="tras-casilla"> </Text>,
              ]}
          <Button key={`opcion-btn-${r.n}`} label={`${r.n}. ${r.title}`} plain onPress={() => pressRow($, r.n)}>
            {/* the «!» of a step that is hard to undo sits in the pill's own margin, so every column stays put, with
                the pill's two colours the other way round, so it is not read as part of the number */}
            <Text color={pillInk} backgroundColor={pill} weight="bold">
              {` ${r.n}`}
              {isRisky ? <Text color={pill} backgroundColor={pillInk} weight="bold">!</Text> : ' '}
            </Text>
            <Text backgroundColor={bg}> </Text>
            {isTitleCut ? null : <Text color={ink} backgroundColor={bg} weight="semibold">{fitCells(r.title, titleW)}</Text>}
          </Button>
          {/* a cut title scrolls under the pointer like the detail; a Button holds Text alone, so it sits beside the
              pill's and a click on it reaches the band as a `ui.message` */}
          {isTitleCut && Client ? (
            <Client key={`titulo-${o.at}-${r.n}`} module="./detalle.tsx" props={{ text: r.title, width: titleW, color: ink, bg, weight: 'semibold', press: r.n }} width={titleW} />
          ) : null}
          {/* the suggested star twinkles in a Client of its own where the surface runs one; elsewhere it is plain gold */}
          {!hasBadge ? null : r.isSuggested && Client ? (
            <Client key={`estrella-${o.at}-${r.n}`} module="./estrella.tsx" props={{ text: badgeText, bg, golds: golds.shades.map(g => readable(g, bg)), still }} width={badgeW} />
          ) : (
            <Text color={r.isSuggested ? still : bg} backgroundColor={bg} weight="semibold">
              {badgeText}
            </Text>
          )}
          <Text backgroundColor={bg}>{' '.repeat(gapW)}</Text>
          {!hasDetail ? (
            <Text backgroundColor={bg}>{' '.repeat(detailW)}</Text>
          ) : Client ? (
            // keyed by the offer too, so a new offer starts a fresh instance rather than scrolling the last one's text
            <Client key={`detalle-${o.at}-${r.n}`} module="./detalle.tsx" props={{ text: r.detail, width: detailW, color: quiet(dim), bg }} width={detailW} />
          ) : (
            <Text color={quiet(dim)} backgroundColor={bg}>{fitCells(r.detail, detailW)}</Text>
          )}
          {trailW > 0 ? <Text color={rowDots} backgroundColor={bg}>{` ${r.n === FREE ? ' '.repeat(trailW - 1) : trail(trailW - 1, r.n)}`}</Text> : null}
          {hasMeter ? (
            <Text color={r.usage ? quiet(USAGE_COLOR[isLight ? 'light' : 'dark'][r.usage]) : bg} backgroundColor={bg}>{` ${r.usage ? (isMeterShort ? meter(r.usage).slice(0, 3) : meter(r.usage)) : ' '.repeat(meterW - 1)}`}</Text>
          ) : null}
          <Text backgroundColor={bg}> </Text>
        </Box>
      )
    }
    // in a terminal too short for a row per option they share one line, or two: the number and the title, which is what
    // picking needs. The gap counted under the bars is not drawn there, so its row is room too; two lines leave one spare,
    // since other rows (the pet of a narrow terminal, say) share the band and are told to nobody
    const roomy = room + (above > 0 ? 1 : 0)
    const isCompact = roomy < o.options.length
    const compactRows = () => {
      const lines = o.isFree || roomy + spare < 3 ? 1 : 2
      const per = Math.ceil(o.options.length / lines)
      const cellW = Math.floor((most - (per - 1)) / per)
      return Array.from({ length: lines }, (_, line) => (
        <Box key={`corta-${line}`} flexDirection="row" gap={1} marginLeft={2}>
          {o.options.slice(line * per, (line + 1) * per).map((op, i) => {
            const n = line * per + i + 1
            const isMarked = marks?.includes(n) ?? false
            const own = isUsageTheme && op.usage ? USAGE_BASE[op.usage] : null
            const bg = isMarked ? (own ? hex(mix(base, own, isLight ? 0.3 : 0.45)) : markedBg) : own ? hex(mix(base, own, isLight ? 0.12 : 0.2)) : stripBg
            const star = o.suggested === n ? ' ★' : ''
            return (
              <Box key={`opcion-${n}`} flexDirection="row">
                <Button key={`opcion-btn-${n}`} label={`${n}. ${op.title}`} plain onPress={() => pressRow($, n)}>
                  <Text color={own ? '#FFFFFF' : INK} backgroundColor={hex(own ?? ACCENT)} weight="bold">{`${isMarked ? '✓' : ' '}${n}${op.risky ? '!' : ' '}`}</Text>
                  <Text color={ink} backgroundColor={bg} weight="semibold">{` ${fitCells(op.title, Math.max(1, cellW - 4 - cellsOf(star)))}`}</Text>
                  {star ? <Text color={isMarked ? ink : readable(golds.still, bg)} backgroundColor={bg} weight="semibold">{star}</Text> : null}
                </Button>
              </Box>
            )
          })}
        </Box>
      ))
    }
    const isRiskyAlone = several?.length === 1 && o.options[(several[0] ?? 0) - 1]?.risky === true
    // the free row among others adds no option: its words are the ones they write
    const named = draft ? draft.picks.filter(n => n !== FREE || draft.picks.length === 1) : []
    // a digit on its way goes in half a second: its lit row says so, and the line does not flicker for it
    const isQuiet = !marks || draft?.isGoing === true
    // what the line has room for besides, the more useful first: what the «!» asks, what a star with no word is, and
    // Esc, a key of the terminal's prompt while its box is empty
    const extras = [hasRisk ? T.hintMark : '', isBadgeShort ? T.hintStar : '', e.surface === 'terminal' ? T.esc : '']
    // the hint is worded to its room rather than cut by the row, which would squeeze the title and the ✕ with it: the
    // strips' width less the mark, the title and its margins, the ✕ and the gaps between them
    const hintW = W - cellsOf(o.title) - 4 - (hasClicks ? 2 : 0)
    const wordings = o.isFree ? T.hintFree : isQuiet ? T.hint : isRiskyAlone ? T.hintRisky : several ? T.hintMulti : T.hintTyped(named)
    let hint = fitting(wordings, hintW)
    if (!o.isFree && isQuiet) for (const extra of extras) if (extra && cellsOf(`${hint} · ${extra}`) <= hintW) hint = `${hint} · ${extra}`
    const tree = (
      <Box flexDirection="column" marginTop={gapAbove}>
        {showHeader ? (
        // as wide as the strips, so the ✕ sits over their right edge
        <Box key="then-encabezado" flexDirection="row" gap={1} width={W + 2}>
          <Text color={accent()}>◆</Text>
          <Text color={INK} backgroundColor={accent()} weight="semibold">{` ${o.title} `}</Text>
          <Text dimColor wrap="truncate">{hint}</Text>
          <Box flexGrow={1} />
          {hasClicks ? <Button key="then-cerrar" plain dimColor label="✕" onPress={() => clear($)} /> : null}
        </Box>
        ) : null}
        {hasMeter && showColumn ? (
          // the meter column's own heading, right over it, so the bars read as what each option spends
          <Box key="then-columnas" flexDirection="row" marginLeft={2}>
            <Text>{' '.repeat(Math.max(0, W - meterW))}</Text>
            <Text color={star} weight="semibold">{isMeterShort ? ' ▾ ' : ` ${T.column.padEnd(METER_W)}`}</Text>
          </Box>
        ) : null}
        {isCompact ? compactRows() : o.options.map((op, i) =>
          row({ n: i + 1, title: op.title, detail: op.detail, isSuggested: o.suggested === i + 1, usage: op.usage }),
        )}
        {showFree ? row({ n: FREE, title: free.title, detail: freeDetail, pill: freePill, pillInk: freeInk, isSuggested: false }) : null}
      </Box>
    )

    return below ? (
      <Box flexDirection="column" gap={belowRows > 0 ? 1 : 0}>
        {tree}
        {below}
      </Box>
    ) : (
      tree
    )
  })
}
