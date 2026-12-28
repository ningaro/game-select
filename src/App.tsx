import { useCallback, useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  Disc3,
  Dices,
  GalleryHorizontal,
  Layers,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import {
  appId,
  cardDuration,
  limit,
  readSession,
  spinDuration,
  writeSession,
  type Session,
} from './session'
import { useGames } from './steam'
import Stage, { Artwork } from './Stage'

const modes = [
  { id: 'reel', label: 'Лента', Icon: GalleryHorizontal },
  { id: 'wheel', label: 'Колесо', Icon: Disc3 },
  { id: 'cards', label: 'Карты', Icon: Layers },
] as const

function Help() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button className="help" onClick={() => ref.current?.showModal()} aria-label="Как играть">
        <CircleHelp />
        <span>Как играть</span>
      </button>
      <dialog
        ref={ref}
        aria-labelledby="help"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close()
        }}
      >
        <section>
          <button className="icon close" aria-label="Закрыть" onClick={() => ref.current?.close()}>
            <X />
          </button>
          <h2 id="help">Как играть</h2>
          <ol>
            <li>
              Скопируй ссылки на игры из Steam или SteamDB и добавь их в список. Можно вставить
              несколько ссылок через пробел.
            </li>
            <li>
              Выбери ленту, колесо или карты. По умолчанию участвуют все игры. В режиме «Без
              повторов» выпавшие игры выбывают до сброса. Для ленты и колеса можно настроить
              длительность розыгрыша под кнопкой выбора.
            </li>
            <li>
              Нажми «Выбрать игру». Кнопка «Поделиться» скопирует ссылку со списком, настройками и
              текущим результатом.
            </li>
          </ol>
          <p>
            Открой сайт без части адреса после #, чтобы начать с пустого списка. Для загрузки
            названий и обложек сайт передаёт номера игр в SteamCMD API и Steam.
          </p>
        </section>
      </dialog>
    </>
  )
}

function Share({ disabled }: { disabled: boolean }) {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2200)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
    } catch {
      setManual(true)
    }
  }
  return (
    <div className="share">
      <button className="secondary" disabled={disabled} onClick={copy} aria-live="polite">
        {copied ? (
          <>
            <Check />
            Скопировано
          </>
        ) : (
          <>
            <Share2 />
            Поделиться
          </>
        )}
      </button>
      {manual && (
        <label>
          Скопируй адрес вручную
          <input
            autoFocus
            readOnly
            value={location.href}
            onFocus={(e) => e.target.select()}
            onBlur={() => setManual(false)}
          />
        </label>
      )}
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(readSession)
  const [draw, setDraw] = useState<string>()
  const [value, setValue] = useState('')
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const reduced = useReducedMotion()
  const { games, retry } = useGames(session.games)
  const { mode, eliminate, out, winner } = session
  const active = games.filter((game) => !out.includes(game.id))
  const selected = draw ? undefined : games.find((game) => game.id === winner)
  // Keep the last draw under the pointer until the next round starts.
  const stageGames =
    eliminate && selected
      ? games.filter((game) => game === selected || !out.includes(game.id))
      : active
  const exhausted = games.length > 0 && active.length === 0

  const busy = !!draw

  useEffect(() => {
    function restore() {
      setDraw(undefined)
      setSession(readSession())
      setNotice('')
    }
    window.addEventListener('hashchange', restore)
    return () => window.removeEventListener('hashchange', restore)
  }, [])

  function update(patch: Partial<Session>) {
    const next = { ...session, ...patch }
    writeSession(next)
    setSession(next)
  }

  function add(raw: string) {
    const parts = raw
      .trim()
      .split(/[\s,;]+/)
      .filter(Boolean)
    const ids = parts.map(appId).filter((id): id is string => !!id)
    const fresh = [...new Set(ids)].filter((id) => !session.games.includes(id))
    const room = limit - session.games.length
    const notices = []
    if (parts.length !== ids.length || !parts.length)
      notices.push(
        'Вставь ссылку на игру из Steam или SteamDB, например https://steamdb.info/app/361420/',
      )
    if (ids.length !== fresh.length) notices.push('Повторяющиеся игры пропущены.')
    if (fresh.length > room) notices.push('В списке может быть до ' + limit + ' игр.')
    if (fresh.length && room) {
      update({ games: [...session.games, ...fresh.slice(0, room)], winner: undefined })
      setValue('')
    }
    setNotice(notices.join(' '))
    input.current?.focus()
  }

  function remove(id: string) {
    update({
      games: session.games.filter((game) => game !== id),
      out: out.filter((other) => other !== id),
      winner: winner === id ? undefined : winner,
    })
    setNotice('')
  }

  const finish = useCallback(() => {
    if (!draw) return
    const next = { ...session, winner: draw, out: session.eliminate ? [...session.out, draw] : [] }
    writeSession(next)
    setSession(next)
    setDraw(undefined)
  }, [draw, session])

  function roll() {
    if (!games.length) {
      setNotice('Добавь хотя бы одну игру из Steam или SteamDB.')
      input.current?.focus()
      return
    }
    if (exhausted) {
      update({ winner: undefined, out: [] })
      return
    }
    const id = active[Math.floor(Math.random() * active.length)].id
    if (reduced) update({ winner: id, out: eliminate ? [...out, id] : [] })
    else setDraw(id)
  }

  return (
    <>
      <div className="landscape" />
      <header>
        <div className="brand">
          <img src={import.meta.env.BASE_URL + 'alien.svg'} alt="" />
          <span>
            Game<span>Select</span>
          </span>
        </div>
        <nav>
          <Help />
          <Share disabled={busy} />
        </nav>
      </header>
      <main>
        <h1>
          Во что сыграем<span>?</span>
        </h1>
        <p className="tagline">Добавь игры из Steam и доверь выбор случаю</p>
        <div className="modes" role="group" aria-label="Анимация розыгрыша">
          {modes.map(({ id, label, Icon }) => (
            <button
              key={id}
              disabled={busy}
              aria-pressed={mode === id}
              onClick={() => update({ mode: id })}
            >
              {mode === id && (
                <motion.span layoutId="active-mode" transition={{ duration: reduced ? 0 : 0.22 }} />
              )}
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <Stage
          mode={mode}
          duration={mode === 'cards' ? cardDuration : session.duration}
          games={stageGames}
          rolling={busy}
          target={draw ?? winner}
          onFinish={finish}
        />
        <div role="status" className="result">
          {selected && (
            <motion.a
              key={selected.id}
              initial={{ opacity: 0, y: reduced ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              href={'https://store.steampowered.com/app/' + selected.id + '/'}
              target="_blank"
              rel="noreferrer"
            >
              <Sparkles />
              {selected.name}
              <ArrowUpRight />
            </motion.a>
          )}
        </div>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={roll}>
            {exhausted ? <RotateCcw /> : <Dices />}
            {busy
              ? 'Выбираем…'
              : exhausted
                ? 'Начать заново'
                : winner
                  ? 'Выбрать ещё раз'
                  : 'Выбрать игру'}
          </button>
          <label className="rule">
            {eliminate ? <Repeat1 /> : <Repeat />}
            <select
              aria-label="Правило выбора"
              value={eliminate ? 'once' : 'all'}
              disabled={busy}
              onChange={(e) =>
                update({ eliminate: e.target.value === 'once', out: [], winner: undefined })
              }
            >
              <option value="all">С повторами</option>
              <option value="once">Без повторов</option>
            </select>
            <ChevronDown />
          </label>
        </div>
        {mode !== 'cards' && !reduced && (
          <label className="duration">
            <Timer />
            Длительность
            <input
              type="range"
              min={spinDuration.min}
              max={spinDuration.max}
              step={spinDuration.step}
              disabled={busy}
              aria-label="Длительность анимации"
              aria-valuetext={session.duration.toLocaleString('ru-RU') + ' с'}
              value={session.duration}
              onChange={(e) => update({ duration: e.target.valueAsNumber })}
            />
            <span>{session.duration.toLocaleString('ru-RU')} с</span>
          </label>
        )}
        <section className="library" aria-labelledby="list-title">
          <div className="heading">
            <h2 id="list-title">
              Список игр{' '}
              <span>
                {eliminate ? active.length + ' / ' : ''}
                {games.length}
              </span>
            </h2>
            {games.length > 0 && (
              <div className="tools">
                {out.length > 0 && (
                  <button disabled={busy} onClick={() => update({ out: [], winner: undefined })}>
                    <RotateCcw />
                    Вернуть все
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    update({ games: [], out: [], winner: undefined })
                    setNotice('')
                  }}
                >
                  <Trash2 />
                  Очистить
                </button>
              </div>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              add(value)
            }}
          >
            <label className="field">
              <Link2 />
              <input
                ref={input}
                autoComplete="off"
                spellCheck={false}
                aria-label="Ссылки на игры из Steam или SteamDB"
                placeholder="Ссылка из Steam или SteamDB"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value)
                  setNotice('')
                }}
                disabled={busy}
              />
            </label>
            <button aria-label="Добавить" type="submit" className="add" disabled={busy}>
              <Plus />
              Добавить
            </button>
          </form>
          {notice && <p role="alert">{notice}</p>}
          {active.length > 0 && (
            <ul>
              {active.map((game) => (
                <li key={game.id}>
                  <Artwork key={game.header} game={game} small />
                  <div>
                    <a
                      href={'https://store.steampowered.com/app/' + game.id + '/'}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {game.name}
                      <ArrowUpRight />
                    </a>
                    {game.status === 'error' && (
                      <button className="retry" disabled={busy} onClick={() => retry(game.id)}>
                        <RefreshCw />
                        Повторить загрузку
                      </button>
                    )}
                  </div>
                  {game.status === 'loading' && <LoaderCircle className="spin" />}
                  <button
                    disabled={busy}
                    className="icon"
                    aria-label={'Удалить ' + game.name}
                    onClick={() => remove(game.id)}
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  )
}
