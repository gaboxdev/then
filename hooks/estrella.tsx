import type { ClientModule } from 'claude-code'

// the suggested option's star, twinkling in gold: bright, warm, dim, warm, on a clock of its own, so the band itself
// never redraws for it. The golds come from the band, which knows the theme and the strip they are read on.
// With less motion asked for, or in a window nobody is looking at (several sessions wait at once), it rests on `still`
// rather than on whatever shade it was going through
type Props = { text: string; bg: string; golds: string[]; still: string }
type State = { phase: number }

const TICK_MS = 420

const Estrella: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const isStill = surface.isMotionReduced || !surface.isWindowFocused
  if (surface.state === undefined) {
    // read off the surface at each tick: the clock outlives this call
    surface.every(TICK_MS, () => {
      if (surface.isWindowFocused && !surface.isMotionReduced) surface.setState({ phase: (surface.state?.phase ?? 0) + 1 })
    })
    surface.setState({ phase: 0 })
  }
  const shade = props.golds[(surface.state?.phase ?? 0) % props.golds.length]

  return (
    <Text color={isStill ? props.still : (shade ?? props.still)} backgroundColor={props.bg} weight="bold">
      {props.text}
    </Text>
  )
}

export default Estrella
