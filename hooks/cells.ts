// How many terminal cells a text takes, and cutting it to a number of them: a CJK character or an emoji is drawn over
// two, an accent written apart over none, and a joined emoji («👨‍👩‍👧») is one picture. Measured after plan-progress's
// recipe (MIT, Kirill Serditov), an emoji sequence as one cluster and everything else a character at a time
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
// letters, digits and the punctuation around them: one cell each, so the text's length is its width
const PLAIN = /^[\x20-\x7E\u00A1-\u00AC\u00AE-\u024F\u2013-\u2026]*$/
const WIDE = /[\u1100-\u115F\u2329\u232A\u2E80-\u303E\u3041-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6]|\p{Emoji_Presentation}/u
const NONE = /\p{M}|\p{Cf}|\p{Cc}|[\u1160-\u11FF\uD7B0-\uD7FF]/u

const isEmojiCluster = (c: string) => /\u20E3|\p{Regional_Indicator}/u.test(c) || (/\p{Extended_Pictographic}/u.test(c) && /[\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/u.test(c))
function charCells(ch: string): number {
  if (NONE.test(ch)) return 0
  const cp = ch.codePointAt(0) ?? 0
  // beyond the basic plane nearly everything is wide but mathematical letters
  if (cp > 0xffff) return cp >= 0x1d400 && cp <= 0x1d7ff ? 1 : 2
  return WIDE.test(ch) ? 2 : 1
}
const clusterCells = (c: string) => (isEmojiCluster(c) ? 2 : [...c].reduce((n, ch) => n + charCells(ch), 0))

// what a text is cut and scrolled by: its characters as the eye counts them, never half of one
export const clustersOf = (s: string): string[] => (PLAIN.test(s) ? [...s] : segmenter ? Array.from(segmenter.segment(s), x => x.segment) : [...s])

export const cellsOf = (s: string): number => (PLAIN.test(s) ? s.length : clustersOf(s).reduce((n, c) => n + clusterCells(c), 0))

const padTo = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - cellsOf(s)))

// as many whole characters from `from` on as `w` cells hold, going around past the end, padded to `w`
export function windowOf(clusters: readonly string[], from: number, w: number): string {
  let shown = ''
  let used = 0
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[(from + i) % clusters.length] ?? ''
    const cells = clusterCells(c)
    if (used + cells > w) break
    shown += c
    used += cells
  }
  return padTo(shown, w)
}

// a text in a column of `w` cells: padded, or cut with an ellipsis
export function fitCells(s: string, w: number): string {
  if (cellsOf(s) <= w) return padTo(s, w)
  if (w <= 0) return ''
  return padTo(`${windowOf(clustersOf(s), 0, w - 1).trimEnd()}…`, w)
}
