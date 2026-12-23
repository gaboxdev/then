import type { ClientModule } from 'claude-code'

import { cellsOf, clustersOf, fitCells, windowOf } from './cells'

// an option's detail or title in its column: cut with an ellipsis at rest; under the pointer, a long one scrolls
// through its whole text and around again, and settles back at its start when the pointer leaves. A title drawn here
// sits outside its row's Button (a Button holds Text alone), so a click on it posts `press` and the band picks the row
type Props = { text: string; width: number; color: string; bg: string; weight?: 'semibold'; press?: number }
type State = { isOver: boolean; offset: number; stop?: () => void }

const TICK_MS = 140
// ticks the text holds still at its start before it moves, so the first words can be read
const PAUSE = 6
const GAP = '   ·   '

const Detalle: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const { text, width, color, bg, weight, press } = props
  const isCut = cellsOf(text) > width
  // set at every call, so it goes by the column as it is now: the band may have been resized since the first one.
  // The clock runs only while the pointer is over a text that does not fit
  surface.onPointer(e => {
    const s = surface.state
    if (e.type === 'enter' || (e.type === 'move' && !s?.isOver)) {
      s?.stop?.()
      const stop = isCut ? surface.every(TICK_MS, () => surface.state?.isOver && surface.setState({ ...surface.state, offset: surface.state.offset + 1 })) : undefined
      surface.setState({ isOver: true, offset: -PAUSE, stop })
    }
    if (e.type === 'leave') {
      s?.stop?.()
      surface.setState({ isOver: false, offset: 0 })
    }
    if (e.type === 'up' && e.button === 'left' && press !== undefined) surface.post({ press })
  })
  const s = surface.state
  if (!s?.isOver || !isCut) return <Text color={color} backgroundColor={bg} weight={weight}>{fitCells(text, width)}</Text>

  return <Text color={color} backgroundColor={bg} weight={weight} underline>{windowOf(clustersOf(text + GAP), Math.max(0, s.offset), width)}</Text>
}

export default Detalle
