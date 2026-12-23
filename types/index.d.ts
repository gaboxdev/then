export type Usage = 'none' | 'low' | 'medium' | 'high'
// `risky`: hard to undo (a production deploy, deleting data, a force push)
export type Option = { title: string; detail: string; usage?: Usage; risky?: boolean }
export type PlanBar = { id?: string; endedAt?: number | null; state?: string; note?: string | null; isFolded?: boolean; byAgent?: string; agentsDoneAt?: number | null; agents?: { state?: string }[] }
// what a turn is paused on, since when, and the whole minutes gone by as last counted
export type Wait = { work: string[]; since: number; minutes: number }
export type Offer = { title: string; options: Option[]; at: number; suggested?: number | null; isFree?: boolean }

declare module 'claude-code' {
  interface PluginState {
    then: { offer: Offer | null; isOn: boolean; color: string | null; selected: number[] | null; typed: { picks: number[]; isGoing: boolean } | null; theme: string | null; last: Offer | null; waiting: Wait | null }
    // read only: to size the band when plan-progress draws its bars above it, and to not chime right after it did
    'plan-progress': { plans: PlanBar[]; isOpen: boolean; prefs: { sounds?: boolean } | null }
  }
}
