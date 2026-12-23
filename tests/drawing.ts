import { cellsOf } from '../hooks/cells'

// a mounted band read as the person sees it: each row as runs of text with their colours, what a Client draws included
export type Run = { text: string; color?: string; bg?: string }
type Node = { type?: string; key?: string; props?: Record<string, any>; children?: Node[] } | string | null | undefined

export async function rowsDrawn(ui: any): Promise<{ key: string; runs: Run[] }[]> {
  const rows: { key: string; runs: Run[] }[] = []
  async function runsOf(node: Node, under: Omit<Run, 'text'> = {}): Promise<Run[]> {
    if (typeof node === 'string') return [{ text: node, ...under }]
    if (!node) return []
    const p = node.props ?? {}
    // where no surface module runs, a Client is an empty Box as wide as it was given
    if (node.type === 'Client') return ui.surface === 'terminal' || ui.surface === 'desktop' ? runsOf(await ui.drawn({ in: node.key ?? p.key }), under) : [{ text: ' '.repeat(Number(p.width ?? 0)), ...under }]
    if (node.type === 'engine') return []
    const own = { ...under, ...(p.color ? { color: p.color } : {}), ...(p.backgroundColor ? { bg: p.backgroundColor } : {}) }
    if (node.type === 'Button' && !node.children?.length) return [{ text: String(p.label ?? ''), ...own }]
    const runs: Run[] = p.marginLeft ? [{ text: ' '.repeat(p.marginLeft) }] : []
    for (const [i, kid] of (node.children ?? []).entries()) {
      if (i > 0 && p.gap && kid) runs.push({ text: ' '.repeat(p.gap) })
      runs.push(...(await runsOf(kid, own)))
    }
    return runs
  }
  async function walk(node: Node) {
    if (!node || typeof node === 'string' || node.type === 'engine') return
    const p = node.props ?? {}
    for (let i = 0; i < Number(p.marginTop ?? 0); i++) rows.push({ key: 'gap', runs: [] })
    if (p.flexDirection !== 'column') return void rows.push({ key: String(node.key ?? p.key ?? ''), runs: await runsOf(node) })
    for (const [i, kid] of (node.children ?? []).entries()) {
      if (i > 0) for (let g = 0; g < Number(p.gap ?? 0); g++) rows.push({ key: 'gap', runs: [] })
      await walk(kid)
    }
  }
  await walk(await ui.drawn())
  return rows
}

export const textOf = (row: { runs: Run[] } | undefined) => (row?.runs ?? []).map(r => r.text).join('')
export const widthOf = (row: { runs: Run[] }) => cellsOf(textOf(row))

const lum = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
