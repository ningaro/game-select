import { useEffect, useState, useEffectEvent } from 'react'

export interface Game {
  id: string
  name: string
  cover: string
  logo: string
  header: string
  status: 'loading' | 'ready' | 'error'
}

function entry(id: string): Game {
  const base = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + id + '/'
  return {
    id,
    name: 'Steam №' + id,
    cover: base + 'library_600x900.jpg',
    logo: base + 'logo.png',
    header: base + 'header.jpg',
    status: 'loading',
  }
}

async function fetchGame(id: string, signal: AbortSignal): Promise<Game> {
  const game = entry(id)
  const response = await fetch('https://api.steamcmd.net/v1/info/' + id, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    credentials: 'omit',
  })
  if (!response.ok) throw new Error('SteamCMD ' + response.status)
  const info = (await response.json()).data?.[id]?.common
  if (typeof info?.name !== 'string' || !info.name.trim()) throw new Error('Нет названия')
  const art = info.library_assets_full
  function asset(path: unknown, fallback: string) {
    if (typeof path !== 'string' || !/^([a-f0-9]+\/)?[\w-]+\.(jpg|jpeg|png|webp)$/i.test(path))
      return fallback
    return fallback.slice(0, fallback.lastIndexOf('/') + 1) + path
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

export function useGames(ids: string[]) {
  const [data, setData] = useState<Record<string, Game>>({})
  const [attempt, setAttempt] = useState(0)
  const pending = useEffectEvent((games: string[]) => games.filter((id) => !data[id]))
  useEffect(() => {
    const queue = pending(ids)
    const controller = new AbortController()
    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const id = queue.shift()!
        let result: Game
        try {
          result = await fetchGame(id, controller.signal)
        } catch {
          if (controller.signal.aborted) return
          result = { ...entry(id), status: 'error' }
        }
        setData((previous) => ({ ...previous, [id]: result }))
      }
    }
    for (let i = 0; i < 4; i++) void worker()
    return () => controller.abort()
  }, [ids, attempt])
  function retry(id: string) {
    setData((previous) => {
      const copy = { ...previous }
      delete copy[id]
      return copy
    })
    setAttempt((n) => n + 1)
  }
  return { games: ids.map((id) => data[id] ?? entry(id)), retry }
}
