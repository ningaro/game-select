export type Mode = 'reel' | 'wheel' | 'cards'
export interface Session {
  games: string[]
  mode: Mode
  duration: number
  eliminate: boolean
  out: string[]
  winner?: string
}

export const limit = 100
export const cardDuration = 2.8
export const spinDuration = { min: 1, max: 15, step: 0.5, default: 8.5 }

function readDuration(value: string | null) {
  const seconds = Number(value)
  if (seconds < spinDuration.min || seconds > spinDuration.max || !Number.isFinite(seconds)) {
    return spinDuration.default
  }
  return Math.round(seconds / spinDuration.step) * spinDuration.step
}

function readIds(value: string | null) {
  return [...new Set(value?.split(',').filter((id) => /^[1-9]\d{0,9}$/.test(id)))].slice(0, limit)
}

export function readSession(): Session {
  const params = new URLSearchParams(location.hash.slice(1))
  const games = readIds(params.get('games'))
  const winner = params.get('winner')
  const mode = params.get('mode')
  const eliminate = params.get('rule') === 'once'
  const out = eliminate ? readIds(params.get('out')).filter((id) => games.includes(id)) : []
  if (eliminate && winner && games.includes(winner) && !out.includes(winner)) out.push(winner)
  return {
    games,
    duration: readDuration(params.get('duration')),
    mode: mode === 'wheel' || mode === 'cards' ? mode : 'reel',
    eliminate,
    out,
    winner: winner && games.includes(winner) ? winner : undefined,
  }
}

export function writeSession(session: Session) {
  const params = new URLSearchParams()
  if (session.games.length) params.set('games', session.games.join(','))
  if (session.mode !== 'reel') params.set('mode', session.mode)
  if (session.duration !== spinDuration.default) params.set('duration', String(session.duration))
  if (session.eliminate) params.set('rule', 'once')
  if (session.out.length) params.set('out', session.out.join(','))
  if (session.winner) params.set('winner', session.winner)
  const url = new URL(location.href)
  url.hash = params.toString().replaceAll('%2C', ',')
  history.replaceState(null, '', url)
}

// Steam's app number is stable across languages, tracking parameters and title changes.
export function appId(value: string) {
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value)
    if (!['http:', 'https:'].includes(url.protocol)) return
    if (!['store.steampowered.com', 'steamdb.info'].includes(url.hostname)) return
    return url.pathname.match(/^\/app\/([1-9]\d{0,9})(?:\/|$)/)?.[1]
  } catch {
    return undefined
  }
}
