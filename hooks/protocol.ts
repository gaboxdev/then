// the protocol of Then, with nothing of the engine in it: the rule, the block a reply ends with, what a typed pick
// says, and where the mailbox sits. The mod imports it, and so does the Codex hook (`codex/hook.ts`), run by Node,
// so both agents read a reply and a pick by the same rules
import type { Offer, Option, Usage } from '../types'

export const COUNT = 4
// the band's own last row: none of the four, the person writes what they want
export const FREE = COUNT + 1

// the options travel at the end of Claude's own reply, in a block the mod reads and the transcript never draws: no tool
// call, so a turn has no extra step that re-reads the conversation
export const RULES = `# Then (next options)
End every reply where you did or answered something with exactly ${COUNT} options for how to continue, as the very last thing, outside any code block:
<then>
1|title|detail|usage
2*|title|detail|usage
3|title|detail|usage
4|title|detail|usage
</then>
title: a concrete action, at most 6 words; detail: at most 6 words, the one fact that helps choose; both in the user's language. Put * after the one number you recommend, and ! after a number only for a production deploy, deleting data or a force push. usage (tokens and time): none (nothing to run), low (a few reads, one command), med (several edits, a build), high (many files, agents, long runs).
The person picks by number, often several, done in that order: prefer options that combine, listed in running order; if two exclude each other, say so in the detail. Repeat one they passed over twice only if it is still the most useful step. Never also list the options in prose or ask which to do. Leave the block out only when you end on a question they must answer in their own words, or you called AskUserQuestion.`

// Codex's copy leaves the «!» out: an app beside it (Onza Deck) hides the raw block on Codex's screen only while its rows
// open with `n|` or `n*|`, and one «!» would leave the whole block drawn. A «!» written anyway still reads
export const RULES_FOR_CODEX = RULES.replace(', and ! after a number only for a production deploy, deleting data or a force push', '')

// Claude Code wakes a session when its background work ends, and tells the mod what is still in flight. Codex does
// neither, so its hook keeps the plain rule: there, a turn that stops is over
export const RULES_WITH_WAKEUPS = `${RULES} The one other case: you are only waiting on a workflow, agent, background command or scheduled wake-up you started, which wakes you when it ends. Waiting is the default then: say in one line what you are waiting for, and never ask or offer whether to wait. A long-lived process such as a dev server is not a wait, so offer as usual.`


// what the model may copy out of a coloured terminal and one text cell cannot hold: colour codes, control characters
// (a single one keeps the whole band from drawing) and the marks that reorder or hide text, so a row reads as what it
// sends. The joiner U+200D stays: a joined emoji needs it
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g
const UNSEEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
// the cut drops half a character left at the edge (an emoji is two UTF-16 units)
const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(ANSI, '').replace(UNSEEN, '').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, '').trimEnd() : ''

// the background work a stopped turn is paused on, named for the band. A shell that never exits (a dev server, a
// watcher) wakes nobody, so a turn is not waiting on it. These match how such a command is run, not a word in it:
// `2>/dev/null` and `cd server && npm run build` both end
export type BackgroundWork = { id?: string; type?: string; description?: string; command?: string; name?: string }
const LONG_LIVED = new RegExp(
  [
    // scripts: the package manager's own flags may come first (`pnpm --filter web dev`); a script or folder named like a
    // server that ends in a build (`pnpm --filter dev build`) still ends
    String.raw`\b(npm|pnpm|yarn|bun)(\.cmd)?\s+(-[\w-]+([= ]\s*[^\s-]\S*)?\s+)*(run\s+)?(dev|start|serve|preview|watch|storybook)\b(?!\s+(run\s+)?build\b)`,
    // a script whose whole file name says server; `build-server.mjs` is a build
    String.raw`\b(node|tsx|bun)\s+(-\S+\s+)*([^\s;&|]*[\\/])?(dev|server|serve)\.[cm]?[jt]s\b`,
    // front-end tools
    String.raw`\b(next|nuxt|vite|astro|remix|webpack|wrangler|expo|ng|storybook|hugo|netlify|vercel|deno\s+task|turbo|nx|rsbuild|tauri|electron-vite|svelte-kit|ember|docusaurus|gatsby|react-scripts|vue-cli-service)\s+(run\s+)?(dev|develop|serve|server|start|preview)\b`,
    String.raw`\bvite\s*($|[;&|])|\bvite\s+-(?![^;&|]*\bbuild\b)|\b(npx|bunx)(\.cmd)?\s+serve\b|\bparcel\s+(serve|watch)\b|\bfirebase\s+emulators:start\b`,
    // watchers and followed output; gh's own --watch (`gh pr checks 12 --watch`) ends with the checks it waits for
    String.raw`(?<!\bgh(\.exe)?\s[^;&|]*)--watch(All)?\b(?!=false)|\btsc\b[^;&|]*\s-w\b|\b(cargo|dotnet|tsx)\s+watch\b|\b(watchexec|fswatch|ts-node-dev)\b`,
    String.raw`\btail\b[^|;&]*\s(-[a-zA-Z]*[fF]|--follow)\b|\bjournalctl\b[^|;&]*\s(-f|--follow)\b`,
    String.raw`\b(docker|compose|kubectl|stern)\b[^|;&]*\slogs\b[^|;&]*\s(-f|--follow)\b`,
    // servers, by language
    String.raw`\b(nodemon|http-server|live-server|uvicorn|gunicorn|hypercorn|daphne|runserver|puma|redis-server|mongod)\b|\bhttp\.server\b`,
    String.raw`\bjupyter\s+(lab|notebook)\b|\bflask\s+run\b|\bfastapi\s+(dev|run)\b|\bstreamlit\s+run\b|\brails\s+s(erver)?\b`,
    String.raw`\bphp\s+-S\b|\bartisan\s+serve\b|\bspring-boot:run\b|\bbootRun\b|\bollama\s+serve\b|\bcaddy\s+run\b`,
    // tunnels and containers held in the foreground
    String.raw`\bngrok\b|\bcloudflared\s+tunnel\b|\bkubectl\s+port-forward\b|\bminikube\s+tunnel\b|\bssh\b[^|;&]*\s-[a-zA-Z]*N\b`,
    String.raw`\bdocker[ -]compose\s+up\b(?!.*\s(-d|--detach)\b)`,
  ].join('|'),
  'i',
)
// what can outlive every turn; a workflow or an agent always ends and wakes the session
export const canOutlive = (t: BackgroundWork) => t.type === 'shell' || t.type === 'monitor'
// `settled`: ids of work a turn already gave options over, which Claude has judged not to be a wait
export const awaitedWork = (tasks: readonly BackgroundWork[] | undefined, settled: ReadonlySet<string> = new Set()): string[] =>
  (tasks ?? [])
    .filter(t => !(t.type === 'shell' && LONG_LIVED.test(t.command ?? '')) && !(t.id && settled.has(t.id)))
    .map(t => str(t.name || t.description || t.command || t.type, 60))
    .filter(Boolean)

// ---------- reading a pick out of what the person typed ----------

// One grammar, for every way a pick is typed. A false pick is an order nobody gave ("do that now"), a missed one costs
// nothing (the model still has its own block and the person's words), so whatever reads two ways is not a pick:
//   pick    = LEAD* number (JOIN* number)* rest        "+1 3 y sube", "quiero la 2 y la 4", "2 pero sin commit"
//   number  = 1-5 | "1 a 3" | a number word            a word needs a tail that leaves it alone: "una pregunta" is prose,
//             and so does a digit that may count what follows it: "haz 3 commits", "3 archivos fallan"
//   all     = LEAD* todas [menos number...] rest       only first and in a short message: "+1 todo a producción" is 1
// (maps, not objects: "constructor" is a word people type)
const CARDINAL = new Map(Object.entries({ uno: 1, una: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5 }))
const ORDINAL = new Map(Object.entries({
  primera: 1, primero: 1, first: 1, segunda: 2, segundo: 2, second: 2, tercera: 3, tercero: 3, third: 3,
  cuarta: 4, cuarto: 4, fourth: 4, quinta: 5, quinto: 5, fifth: 5,
}))
const set = (words: string) => new Set(words.split(' '))
const ALL = set('todas todo todos all')
const EXCEPT = set('menos excepto salvo except but')
const OPTION = set('opción opcion option')
const ARTICLE = set('la el the opción opcion option número numero number')
// between two numbers. A verb there starts the person's own words: "+1 haz 3 commits" is option 1 and a note
const JOIN = new Set([...ARTICLE, ...set('y e and n las los lo opciones options')])
const LEAD = new Set([
  ...JOIN,
  ...set('ok okay vale listo bueno pues entonces sí si yes claro perfecto dale va vamos ve haz hazme hace hacé quiero quisiera prefiero elijo escojo me gusta voy con with por favor porfa please de del i want lets go do pick take'),
])
// what may follow a number word and leave it a number: a condition, or courtesy
const CONNECTOR = set('y e and pero but sin without con with porfa please gracias thanks ya ahora now entonces')
// "todas las opciones", "todas las 4", "all of them": the same all
const ALL_OF = /^(?:(?:of|de|las|the)\s+)*(?:opciones|options|them|4|cuatro|four)(?![\p{L}\d])/iu
const SHORT = 5
// the lead words that are only courtesy, or that choose: after them a digit is as good as one that opens the message.
// After any other ("haz", "quiero", "con") it may count things
const CHOOSING = set('y e and ok okay vale listo bueno pues entonces sí yes claro perfecto dale prefiero elijo escojo por favor porfa please pick')
// what else may follow a digit after "haz" or "quiero" and leave it the pick
const THEN_ON = set('no después despues luego then también tambien además ademas')
// what a digit counts: a unit, a lone thing, "2 más", "3 de los tests"; and any plural, but for these words that end like one
const COUNTED = set('cosa pregunta duda error problema bug vez hora h hr hrs día dia mes min minuto seg mb gb kb px mil más mas more other people thing question')
const NO_PLURAL = set('después despues además ademas antes menos gracias entonces pues quizás quizas unless always plus less this thus')
// "+24", "+24 y sube"; not "+12 horas", nor a phone's "+57 300…"
const GLUED_RUN = /^(\s*\+)([1-4]{2,4})(?=\s*$|\s*,|\s+(?:[1-5]|y|e|and|pero|but|sin|without|con|with)(?:\s|$))/i

const REFUSED = new RegExp(
  [
    String.raw`^no\s+(?:me|las?|los?|les?|sirven?|funcionan?|entiendo|quiero|aplica|hace\s+falta|es)(?![\p{L}\d])`,
    String.raw`^ya\s+(?:las?|los?|se|est[aá]n?|hice|hicimos|qued[oó]|qued[eé]|fue)(?![\p{L}\d])`,
    String.raw`^(?:est[aá]|qued[oó])\s+(?:mal|list[ao]|hech[ao])(?![\p{L}\d])`,
    String.raw`^(?:(?:is|was)\s+(?:wrong|done|not|already)|already|(?:isn|doesn|didn)['’]t|does\s+not|not\s+(?:now|yet|needed))(?![\p{L}\d])`,
  ].join('|'),
  'iu',
)

type Token = { word: string; at: number; isEnded: boolean }
type Read = { picks: number[]; end: number }

const wordsOf = (text: string): Token[] =>
  [...text.matchAll(/\S+/g)].map(m => ({
    word: m[0].toLowerCase().replace(/^[«"'(+#[¡]+|[».,;:!?)"'\]/+&-]+$/g, ''),
    at: m.index,
    isEnded: /[.,;:!)]$/.test(m[0]),
  }))

const skip = (tokens: Token[], from: number, words: ReadonlySet<string>) => {
  let i = from
  while (i < tokens.length && (words.has(tokens[i]!.word) || tokens[i]!.word === '')) i++
  return i
}
const isCounted = (tokens: Token[], at: number): boolean => {
  const word = tokens[at]?.word ?? ''
  if (/^(?:de|of)$/.test(word)) return /^(?:l[ao]s|mis|tus|sus|est[ao]s|es[ao]s|ell[ao]s|them|the|my|these|those|\d+)$/.test(tokens[at + 1]?.word ?? '')
  return COUNTED.has(word) || (/^\p{L}{3,}s$/u.test(word) && !NO_PLURAL.has(word))
}
const leavesAlone = (tokens: Token[], at: number): boolean => {
  const word = tokens[at]?.word
  return word === undefined || CONNECTOR.has(word) || (word === 'por' && tokens[at + 1]?.word === 'favor') || numberAt(tokens, skip(tokens, at, JOIN)) !== null
}

// an ordinal right before a number says when, not which: "primero la 3", "first 2, then 3". "primera, tercera" is a list
const isSequence = (tokens: Token[], at: number): boolean => {
  if (!ORDINAL.has(tokens[at]?.word ?? '')) return false
  const next = skip(tokens, at + 1, ARTICLE)
  const word = tokens[next]?.word ?? ''
  // "the second one" is a thing, not a number
  return /^[1-5]/.test(word) || (CARDINAL.has(word) && word !== 'one' && !tokens[at]!.isEnded)
}

// the option or options named at one word, and where the next one starts; null when it names none
function numberAt(tokens: Token[], at: number): Read | null {
  const token = tokens[at]
  if (!token) return null
  if (/^[1-5](?:[,/+&y-][1-5])*$/.test(token.word)) {
    const picks = (token.word.match(/[1-5]/g) ?? []).map(Number)
    // "1 a 3", "de la 1 a la 3", "1 to 3": every one of them. "1-3" stays the two it names
    if (picks.length === 1 && /^(?:a|al|to)$/.test(tokens[at + 1]?.word ?? '')) {
      const to = skip(tokens, at + 2, ARTICLE)
      const [from = 0, last = 0] = [picks[0], Number(tokens[to]?.word)]
      if (last > from && last <= FREE && (tokens[to]!.isEnded || leavesAlone(tokens, to + 1))) return { picks: Array.from({ length: last - from + 1 }, (_, i) => from + i), end: to + 1 }
    }
    return { picks, end: at + 1 }
  }
  const named = ORDINAL.get(token.word) ?? CARDINAL.get(token.word)
  if (named === undefined) return null
  // "the first 3": how many, not which
  if (isSequence(tokens, at)) return null
  // without its article a word counts only in a short message: "primero con calma revisa…" opens a sentence
  const hasArticle = ARTICLE.has(tokens[at - 1]?.word ?? '')
  if (!hasArticle && tokens.length > SHORT) return null
  // "the third one", "la segunda opción"
  const hasNoun = ORDINAL.has(token.word) && !token.isEnded && (tokens[at + 1]?.word === 'one' || OPTION.has(tokens[at + 1]?.word ?? ''))
  const end = at + (hasNoun ? 2 : 1)
  return (hasArticle && tokens[end - 1]!.isEnded) || leavesAlone(tokens, end) ? { picks: [named], end } : null
}

// the numbers in a row from one word on, with nothing but JOIN words among them
function numbersFrom(tokens: Token[], from: number): Read {
  const picks: number[] = []
  let end = from
  for (let hit = numberAt(tokens, from); hit; hit = numberAt(tokens, skip(tokens, end, JOIN))) {
    // "1 segundo": a digit that counts something
    const before = tokens[end - 1]
    if (picks.length > 0 && !/^\d/.test(tokens[end]!.word) && before && /^\d/.test(before.word) && !before.isEnded && numberAt(tokens, end)) return { picks: [], end: from }
    picks.push(...hit.picks)
    end = hit.end
  }
  return { picks, end }
}

function allFrom(text: string, tokens: Token[], at: number): Read | null {
  let end = at + 1
  const of = tokens[end] && ALL_OF.exec(text.slice(tokens[end]!.at))
  if (of) end += of[0].split(/\s+/).length
  if (EXCEPT.has(tokens[end]?.word ?? '')) {
    const out = numbersFrom(tokens, skip(tokens, end + 1, JOIN))
    if (out.picks.length > 0) return { picks: [1, 2, 3, 4].filter(n => !out.picks.includes(n)), end: out.end }
  }
  if (tokens.length > SHORT) return null
  const next = tokens[end]?.word
  const isAlone = next === undefined || CONNECTOR.has(next) || (next === 'por' && tokens[end + 1]?.word === 'favor')
  return isAlone || /,\s*$/.test(text.slice(tokens[end - 1]!.at, tokens[end]!.at)) ? { picks: [1, 2, 3, 4], end } : null
}

// the options a message picks and, word for word, whatever it says after them; null when it is not a pick. The band's
// ticks, what Enter sends and the Codex hook all read a draft through here, so what is marked is what is sent
export function parsePick(typed: string): { picks: number[]; rest: string } | null {
  const isPlus = /^\s*\+/.test(typed)
  // after a "+" the hands run together: "+24" is 2 and 4, "+1también" is 1 and a note
  const text = isPlus
    ? typed
        .replace(GLUED_RUN, (all, plus: string, run: string) => (new Set(run).size === run.length ? plus + [...run].join(' ') : all))
        .replace(/^(\s*\+[1-5](?:[\s,+]+[1-5])*)(?=\p{L}{3})/u, '$1 ')
    : typed
  const tokens = wordsOf(text)
  if (!isPlus) {
    // a numbered list of the person's own, not option 1 of the band's
    const second = tokens[1]?.word ?? ''
    if (/^\s*1[.)]\s+\S/.test(text) && ((!/^[1-5]/.test(second) && !CONNECTOR.has(second)) || /^\s*2[.)]\s+\S/m.test(text.slice(text.indexOf('\n') + 1 || text.length)))) return null
    if (tokens.length <= SHORT && /\?\W*$/.test(text)) return null
  }
  let first = skip(tokens, 0, LEAD)
  // "primero la 3" is option 3; with its own article ("the first 3") it is how many
  while (isSequence(tokens, first)) {
    if (ARTICLE.has(tokens[first - 1]?.word ?? '')) return null
    first = skip(tokens, first + 1, LEAD)
  }
  const read = ALL.has(tokens[first]?.word ?? '') ? allFrom(text, tokens, first) : numbersFrom(tokens, first)
  if (!read || read.picks.length === 0) return null
  const picks = [...new Set(read.picks)]
  // "las 4", "las dos primeras": how many, not which
  if (picks.length === 1 && /^l[ao]s$/.test(tokens[first - 1]?.word ?? '')) return null
  const { end } = read
  // a digit that counts what comes after it. Not after a "+", whose rows the person sees ticked, nor after "la" or
  // "opción", which name one
  const lead = tokens[first - 1]?.word ?? ''
  if (!isPlus && /^\d/.test(tokens[end - 1]!.word) && !tokens[end - 1]!.isEnded && (lead === 'the' || !ARTICLE.has(lead))) {
    if (isCounted(tokens, end)) return null
    const isOpening = tokens.slice(0, first).every(t => t.word === '' || CHOOSING.has(t.word))
    if (!isOpening && lead !== 'the' && !THEN_ON.has(tokens[end]?.word ?? '') && !/^[^\p{L}\d]*$/u.test(tokens[end]?.word ?? '') && !leavesAlone(tokens, end)) return null
  }
  // a joining word with nothing after it says nothing; before the person's own words it is one of them
  const rest = skip(tokens, end, JOIN) >= tokens.length ? '' : text.slice(tokens[end]!.at).replace(/^[,.;:\-–—\s]+/, '').trimEnd()
  // taken back ("3 no", "la 3 no, la 2") or still in doubt ("2 o 3")
  if (/^(?:no|not)\s*(?:$|[,.;!]|gracias|thanks|(?:(?:la|el|the)\s+)?[1-5](?!\d))/i.test(rest)) return null
  // turned down, or already done: "la 3 no me gusta", "2 ya lo hice". "3 no hagas commit" is a condition. After a "+" it
  // is a note on a row they ticked
  if (!isPlus && REFUSED.test(rest)) return null
  if (/^(?:o|u|or)$/.test(tokens[end]?.word ?? '') && numberAt(tokens, skip(tokens, end + 1, LEAD))) return null
  return { picks, rest }
}

// "5" alone says nothing yet: the free row with no words. "5 haz X" is the free request, and "1 y 5" is option 1
export const isEmptyFree = (pick: { picks: number[]; rest: string }) => !pick.rest && pick.picks.every(n => n === FREE)

const joinNumbers = (n: number[]) => (n.length === 1 ? `${n[0]}` : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`)
const describe = (o: Option) => `«${o.title}»${o.detail ? ` (${o.detail})` : ''}`

export function pickContext(o: Pick<Offer, 'options'>, picks: number[], rest: string): string {
  if (picks.includes(FREE) && picks.length === 1) return `The person passed on the options you offered at the end of your last reply and asked for this instead: «${rest}».`
  // the free row among others adds nothing to pick: what they wrote travels as `rest`
  const real = picks.filter(n => n !== FREE)
  const chosen = real.map(n => `${n}. ${describe(o.options[n - 1] as Option)}`).join('; ')
  const head = real.length === 1 ? `The person picked option ${real[0]}` : `The person picked options ${joinNumbers(real)}, in that order`
  // a step that is hard to undo is agreed to as it was offered, not as whatever it could grow into
  const risky = real.filter(n => o.options[n - 1]?.risky)
  const goAhead = 'this is their go-ahead for that and nothing wider; say first what it touches.'
  const order = risky.length === 0 ? 'Do that now.' : risky.length === real.length ? `T${goAhead.slice(1)}` : `Do that now. ${risky.length === 1 ? `Option ${risky[0]} is` : `Options ${joinNumbers(risky)} are`} hard to undo: ${goAhead}`
  return `${head} of the ones you offered at the end of your last reply: ${chosen}. ${order}${rest ? ` They added: «${rest}».` : ''}`
}

// ---------- the offer ----------

// what may stand around a row's number: a bullet, bold, the star, the hard-to-undo mark
const EDGE = String.raw`[-*★!\s]*`
// right after the tag: a row, or as much of one as has streamed in so far
const ROW_NEXT = new RegExp(String.raw`^${EDGE}(?:$|[1-9]${EDGE}(?:$|[|.)]))`)
// (a line that closes its own backticks, ```npm test```, opens nothing)
const FENCE = /^[ \t]*(?:```(?![^\n]*`)|~~~)/gm

// where the block of a reply sits, for what reads it and what hides it alike. A reply about Then names the tag in its
// prose, shows it in a fence, or carries an older block: the real one is the last to open its own line outside a fence,
// else the last glued to the end of a line with its rows under it, else a fenced one that closes the reply
function blockAt(text: string): { start: number; end: number; body: string } | null {
  const found: ({ start: number; end: number; body: string } | undefined)[] = []
  for (const { index } of text.matchAll(/<then>/g)) {
    const after = text.slice(index + 6)
    const close = after.indexOf('</then>')
    const body = close < 0 ? after : after.slice(0, close)
    const end = close < 0 ? text.length : index + 6 + close + 7
    const before = text.slice(0, index)
    const line = before.slice(before.lastIndexOf('\n') + 1)
    const isFenced = (before.match(FENCE) ?? []).length % 2 === 1
    if (isFenced) {
      // the fence around it goes with it, or an empty one would be left drawn
      const fence = /^\s*(?:```|~~~)?\s*$/.exec(text.slice(end))
      const isLast = fence && !(close < 0 && /^[ \t]*(?:```|~~~)[^\n]*\n\s*\S/m.test(after))
      if (isLast && ROW_NEXT.test(after)) found[2] = { start: /(?:^|\n)[ \t]*(?:```|~~~)[^\n]*\n\s*$/.exec(before)?.index ?? index, end: text.length, body }
    } else if (!line.trim()) {
      if (close >= 0 || ROW_NEXT.test(after)) found[0] = { start: index, end, body }
    } else if ((line.match(/`/g) ?? []).length % 2 === 0 && /^[ \t]*(?:\r?$|\r?\n)/.test(after) && ROW_NEXT.test(after)) found[1] = { start: index, end, body }
  }
  return found[0] ?? found[1] ?? found[2] ?? null
}
const USAGE_WORDS: Record<string, Usage> = {
  none: 'none', nada: 'none', low: 'low', bajo: 'low', med: 'medium', medium: 'medium', medio: 'medium', high: 'high', alto: 'high',
}

// a star (or ★) at either edge of a field: the model's mark for the suggested row, wherever on the row it lands. One
// that belongs to a path (`dist/*`, `*.log`) is part of the words: cut, the row would name another target
const MARK = /^(?:★|\*+(?![*./\\]))+\s*|\s*(?:★|(?<![*./\\])\*+)+$/g
const STAR = /^★+\s*|\s*★+$/g

// the <then> block at the end of a reply: four `n[*][!]|title|detail|usage` lines; null when there is none or it is not
// four. The rule puts the star after the number, but a model misplaces it (`low*`, `title*`, `*2`): the row is still the
// suggested one, and the field it was stuck to still reads, so the person never loses the ★ or a row's meter to it.
// Bold and code marks go first: the `**` of a bold title is no star
export function parseBlock(text: string): { options: Option[]; suggested: number | null } | null {
  const body = blockAt(text)?.body
  if (body === undefined) return null
  const rows = body.split(/\r?\n/).flatMap(line => {
    const row = /^\s*(?:-\s+)?([*★!\s]*)[1-9]([*★!\s]*)[|.)]\s*(.*)$/.exec(line.replace(/\*\*(?=\S)(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1'))
    return row ? [{ around: `${row[1]}${row[2]}`, parts: (row[3] ?? '').split('|').map(part => part.trim()) }] : []
  })
  // a star where the rule puts it settles which row it is, and then one at the edge of a word is only a character
  const isPlaced = rows.some(row => /[*★]/.test(row.around))
  const options: Option[] = []
  let suggested: number | null = null
  for (const { around, parts } of rows) {
    const isOwn = /[*★]/.test(around)
    const isMarked = isPlaced ? isOwn : parts.some(part => part.replace(MARK, '') !== part)
    const [rawTitle = '', detail = ''] = parts.map(part => part.replace(isPlaced && !isOwn ? STAR : MARK, ''))
    const title = str(rawTitle, 60)
    if (!title) continue
    const u = USAGE_WORDS[(parts[2] ?? '').replace(MARK, '').toLowerCase()]
    options.push({ title, detail: str(detail, 110), ...(u ? { usage: u } : {}), ...(around.includes('!') ? { risky: true } : {}) })
    if (isMarked) suggested = options.length
  }
  return options.length === COUNT ? { options, suggested } : null
}

// the reply as the transcript draws it: the block gone, and while it streams, a half-typed `<then` at the end too
export function stripBlock(text: string): string {
  const block = blockAt(text)
  const shown = block ? text.slice(0, block.start).trimEnd() + text.slice(block.end) : text
  return shown.replace(/\s*<(?:t(?:h(?:e(?:n)?)?)?)?$/, '').trimEnd()
}

// what an app beside the terminal reads in `<mailbox>.offer.json`: `id` null when there is no offer up. `provider` says
// which agent wrote it, so a pick goes back the way that agent takes one (Claude Code's mod reads `pick.json`; Codex
// takes it typed at its prompt)
export type Provider = 'claude' | 'codex'
export const offerBody = (provider: Provider, o: { id: number; options: Option[]; suggested?: number | null } | null) =>
  o ? { v: 1, provider, id: o.id, options: o.options, suggested: o.suggested ?? null } : { v: 1, provider, id: null }

// a reply that ends on a question, which bold, code, a bracket or a quote may close
export const ASKS = /[?？؟][*_`)\]"'»”’」』）]*\s*$/

// the line a turn that forgot its options is sent back with
export const NUDGE = `then: end your reply with the <then> block of ${COUNT} options from the rule, and nothing else.`
// the same with plan-progress's bars still open, by id: the one extra turn brings those up to date too
export const nudge = (bars: string[]) =>
  bars.length === 0 ? NUDGE : `then: first bring these plan-progress bars up to date if that work is over: ${bars.join(', ')}. Then end your reply with the <then> block of ${COUNT} options from the rule.`

// the session's mailbox, beside its transcript's config dir: Claude Code's `<dir>/projects/<project>/<session>.jsonl`, or
// Codex's `<CODEX_HOME>/sessions/<yyyy>/<mm>/<dd>/rollout-….jsonl`; null where the path says nothing of one
export function mailboxOf(transcriptPath: string, sessionId: string): string | null {
  const dir = /^(.*)[\\/](?:projects|sessions[\\/]\d{4})[\\/]/.exec(transcriptPath)?.[1]
  return dir && /^[\w-]+$/.test(sessionId) ? `${dir}/then/${sessionId}` : null
}
