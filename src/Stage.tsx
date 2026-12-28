import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import type { MotionValue } from 'framer-motion'
import { useEffect, useState } from 'react'
import type { Mode } from './session'
import type { Game } from './steam'

const art = ['potion', 'swords', 'mystery', 'fire', 'rocket']
const colors = ['#7c41cd', '#bd4167', '#167b94', '#c8782d', '#3460b8', '#368160']
const turns = 13
const ease = [0.12, 0.64, 0.16, 1] as const

export function Artwork({ game, small = false }: { game: Game; small?: boolean }) {
  const [failed, setFailed] = useState<string[]>([])
  const src = [small ? game.header : game.cover, game.logo].find((url) => !failed.includes(url))
  if (!src) return <span className="missing">{game.name}</span>
  return (
    <img
      className={src === game.logo ? 'logo-fallback' : ''}
      src={src}
      alt=""
      onError={() => setFailed((urls) => [...urls, src])}
    />
  )
}

function Slot({
  game,
  offset,
  position,
}: {
  game?: Game
  offset: number
  position: MotionValue<number>
}) {
  const distance = useTransform(position, (n) => offset + n)
  const x = useTransform(
    distance,
    [-3, -2, -1, 0, 1, 2, 3],
    ['-290%', '-198%', '-104%', '0%', '104%', '198%', '290%'],
  )
  const scale = useTransform(
    distance,
    [-3, -2, -1, 0, 1, 2, 3],
    [0.7, 0.78, 0.9, 1, 0.9, 0.78, 0.7],
  )
  const opacity = useTransform(distance, [-3, -2, -1, 0, 1, 2, 3], [0, 0.58, 0.9, 1, 0.9, 0.58, 0])
  const rotate = useTransform(distance, [-3, 0, 3], [-9, 0, 9])
  const y = useTransform(distance, [-3, 0, 3], [26, 0, 26])
  return (
    <motion.div className="slot" style={{ x, y, scale, opacity, rotate }}>
      {game ? (
        <Artwork game={game} />
      ) : (
        <img src={import.meta.env.BASE_URL + art[offset + 2] + '.webp'} alt="" />
      )}
    </motion.div>
  )
}

interface StageProps {
  mode: Mode
  duration: number
  games: Game[]
  target?: string
  rolling: boolean
  onFinish: () => void
}

function Reel({ games, target, rolling, duration, onFinish }: StageProps) {
  const position = useMotionValue(rolling ? turns : 0)
  useEffect(() => {
    if (!rolling) return
    const animation = animate(position, 0, { duration, ease, onComplete: onFinish })
    return () => animation.stop()
  }, [position, rolling, duration, onFinish])
  const index = Math.max(
    0,
    games.findIndex((g) => g.id === target),
  )
  const slots = rolling ? turns + 5 : Math.min(games.length || 5, 5)
  return (
    <div className="reel">
      {Array.from({ length: slots }, (_, i) => {
        const offset = rolling ? i - turns - 2 : i - Math.floor(slots / 2)
        const game = games.length
          ? games[(((index + offset) % games.length) + games.length) % games.length]
          : undefined
        return <Slot key={offset} game={game} offset={offset} position={position} />
      })}
      <div className="marker" />
    </div>
  )
}

function Wheel({ games, rolling, target, duration, onFinish }: StageProps) {
  const count = games.length || art.length
  const slice = 360 / count
  const winner = Math.max(
    0,
    games.findIndex((g) => g.id === target),
  )
  const segments = Array.from(
    { length: count },
    (_, i) => colors[i % colors.length] + ' ' + i * slice + 'deg ' + (i + 1) * slice + 'deg',
  )
  const background =
    count === 1
      ? colors[0]
      : 'conic-gradient(from -' + slice / 2 + 'deg,' + segments.join(',') + ')'
  return (
    <div className="wheel">
      <motion.div
        className="disc"
        style={{ background }}
        initial={{ rotate: 0 }}
        animate={{ rotate: (rolling ? 5 * 360 : 0) - winner * slice }}
        transition={{ duration: rolling ? duration : 0, ease }}
        onAnimationComplete={rolling ? onFinish : undefined}
      >
        {count <= 32 &&
          Array.from({ length: count }, (_, i) => (
            <div key={i} style={{ transform: 'rotate(' + i * slice + 'deg)' }}>
              <span style={{ width: Math.min(24, 170 / count) + '%' }}>
                {games.length ? (
                  <Artwork game={games[i]} />
                ) : (
                  <img src={import.meta.env.BASE_URL + art[i] + '.webp'} alt="" />
                )}
              </span>
            </div>
          ))}
      </motion.div>
      <div className="hub">
        <img src={import.meta.env.BASE_URL + 'alien.svg'} alt="" />
      </div>
    </div>
  )
}

function Cards({ games, target, rolling, duration, onFinish }: StageProps) {
  const game = games.find((g) => g.id === target)
  return (
    <div className="deck">
      {[-2, -1, 0, 1, 2].map((n) => {
        const center = n === 0
        const x = n * 70 + '%'
        return (
          <motion.div
            key={n}
            className="playing-card"
            initial={rolling ? { x, rotate: n * 7, rotateY: 0 } : false}
            animate={
              rolling
                ? {
                    x: [x, '0%', -n * 65 + '%', '0%', x, x],
                    rotate: [n * 7, 0, -n * 12, 0, n * 7, n * 7],
                    rotateY: center ? [0, 0, 0, 0, 0, 180] : 0,
                  }
                : { x, rotate: n * 7, rotateY: center && game ? 180 : 0 }
            }
            transition={{ duration: rolling ? duration : 0, times: [0, 0.21, 0.4, 0.6, 0.77, 1] }}
            onAnimationComplete={center && rolling ? onFinish : undefined}
            style={{ zIndex: 3 - Math.abs(n), top: Math.abs(n) * 10 }}
          >
            <div className="back">
              <img src={import.meta.env.BASE_URL + 'alien.svg'} alt="" />
            </div>
            <div className="face">{game && <Artwork game={game} />}</div>
          </motion.div>
        )
      })}
    </div>
  )
}

export default function Stage(props: StageProps) {
  const Scene = { reel: Reel, wheel: Wheel, cards: Cards }[props.mode]
  return (
    <div className="stage" aria-hidden="true">
      <Scene key={props.rolling ? 'roll' : 'idle'} {...props} />
    </div>
  )
}
