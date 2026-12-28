import { useEffect, useState } from 'react'

export interface Game {
  id: string
  name: string
  cover: string
  logo: string
  header: string
  status: 'loading' | 'ready' | 'error'
}

const cacheLifetime = 30 * 24 * 60 * 60 * 1000
const retryDelays = [1000, 3000]

function assetBase(id: string) {
  return 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + id + '/'
}

function entry(id: string): Game {
  const base = assetBase(id)
  return {
    id,
    name: 'Steam №' + id,
    cover: base + 'library_600x900.jpg',
    logo: base + 'logo.png',
    header: base + 'header.jpg',
    status: 'loading',
  }
}

function cacheKey(id: string) {
  return 'game-select:steam:v1:' + id
}

function readCache(id: string) {
  try {
    const raw = localStorage.getItem(cacheKey(id))
    if (!raw) return
    const { game, savedAt } = JSON.parse(raw)
    if (
      game?.id !== id ||
      game.status !== 'ready' ||
      typeof game.name !== 'string' ||
      !game.name.trim() ||
      ![game.cover, game.logo, game.header].every(
        (url) => typeof url === 'string' && url.startsWith(assetBase(id)),
      ) ||
      !Number.isFinite(savedAt) ||
      savedAt > Date.now()
    )
      return
    return { game: game as Game, fresh: Date.now() - savedAt < cacheLifetime }
  } catch {
    // Storage may be disabled or contain a damaged record.
    return undefined
  }
}

function saveGame(game: Game) {
  try {
    localStorage.setItem(cacheKey(game.id), JSON.stringify({ game, savedAt: Date.now() }))
  } catch {
    // The current list still works when storage is full or disabled.
  }
}

function retryAfter(value: string | null) {
  if (!value) return 0
  if (/^\d+$/.test(value)) return Number(value) * 1000
  return Date.parse(value) - Date.now() || 0
}

class TemporaryError extends Error {
  constructor(readonly delay = 0) {
    super()
  }
}

function retryDelay(error: unknown, retries: number) {
  const delay = retryDelays[retries]
  if (delay === undefined) return
  if (error instanceof TemporaryError) return Math.max(delay, error.delay)
  if (
    error instanceof TypeError ||
    (error instanceof DOMException && error.name === 'TimeoutError')
  )
    return delay
}

async function fetchGame(id: string, signal: AbortSignal): Promise<Game> {
  const game = entry(id)
  const response = await fetch('https://api.steamcmd.net/v1/info/' + id, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    credentials: 'omit',
  })
  if (response.status === 408 || response.status === 429 || response.status >= 500)
    throw new TemporaryError(retryAfter(response.headers.get('Retry-After')))
  if (!response.ok) throw new Error('SteamCMD ' + response.status)
  const info = (await response.json()).data?.[id]?.common
  if (typeof info?.name !== 'string' || !info.name.trim()) throw new Error('Нет названия')
  const art = info.library_assets_full
  function asset(path: unknown, fallback: string) {
    if (typeof path !== 'string' || !/^([a-f0-9]+\/)?[\w-]+\.(jpg|jpeg|png|webp)$/i.test(path))
      return fallback
    return assetBase(id) + path
  }
  return {
    ...game,
    name: info.name,
    status: 'ready',
    cover: asset(art?.library_capsule?.image?.english, game.cover),
    logo: asset(art?.library_logo?.image?.english, game.logo),
    header: asset(info.header_image?.english, game.header),
  }
}

function createLoader(show: (game: Game) => void) {
  const controllers = new Map<string, AbortController>()
  const queue: Array<() => Promise<void>> = []
  let active = 0

  function drain() {
    while (active < 4 && queue.length) {
      const next = queue.shift()!
      active++
      void next().finally(() => {
        active--
        drain()
      })
    }
  }

  function load(id: string) {
    const controller = new AbortController()
    controllers.set(id, controller)
    const { signal } = controller
    const cached = readCache(id)
    show(cached?.game ?? entry(id))
    if (cached?.fresh) return

    let retries = 0
    async function request() {
      if (signal.aborted) return
      try {
        const game = await fetchGame(id, signal)
        if (signal.aborted) return
        saveGame(game)
        show(game)
      } catch (error) {
        if (signal.aborted) return
        const delay = retryDelay(error, retries)
        if (delay !== undefined) {
          retries++
          // Waiting for a retry must not occupy a worker or jump ahead of new games.
          const timer = window.setTimeout(() => {
            queue.push(request)
            drain()
          }, delay)
          signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
        } else if (!cached) {
          show({ ...entry(id), status: 'error' })
        }
      }
    }
    queue.push(request)
  }

  function sync(ids: string[]) {
    for (const [id, controller] of controllers) {
      if (!ids.includes(id)) {
        controller.abort()
        controllers.delete(id)
      }
    }
    for (const id of ids) {
      if (!controllers.has(id)) load(id)
    }
    drain()
  }

  function retry(id: string) {
    controllers.get(id)?.abort()
    load(id)
    drain()
  }
  return { sync, retry }
}

export function useGames(ids: string[]) {
  const [data, setData] = useState<Record<string, Game>>({})
  const [loader] = useState(() =>
    createLoader((game) => setData((previous) => ({ ...previous, [game.id]: game }))),
  )
  useEffect(() => loader.sync(ids), [ids, loader])
  useEffect(() => () => loader.sync([]), [loader])
  return { games: ids.map((id) => data[id] ?? entry(id)), retry: loader.retry }
}
