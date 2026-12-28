import { test, expect } from '@playwright/test'

const titles: Record<string, string> = {
  '620': 'Portal 2',
  '413150': 'Stardew Valley',
  '400': 'Portal',
  '361420': 'ASTRONEER',
}
test.beforeEach(async ({ page }) => {
  await page.route('https://api.steamcmd.net/v1/info/*', (route) => {
    const id = route.request().url().split('/').pop()!
    return route.fulfill({ json: { data: { [id]: { common: { name: titles[id] } } } } })
  })
  await page.route('https://shared.fastly.steamstatic.com/**', (route) =>
    route.fulfill({
      path: 'public/mystery.webp',
      contentType: 'image/webp',
    }),
  )
})

test('Ссылки из чата, дубликаты, удаление и повторное открытие', async ({ page }) => {
  await page.goto('./')
  const field = page.getByRole('textbox')
  await page.locator('.primary').click()
  await expect(field).toBeFocused()
  await field.fill(
    'https://store.steampowered.com/app/620/Portal_2/?l=russian https://store.steampowered.com/app/620 https://store.steampowered.com/app/400/ https://example.com/app/123',
  )
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.locator('ul li')).toHaveCount(2)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('ul li').last()).toContainText('Portal')
  await expect(page).toHaveURL(/#games=620,400$/)
  await page.reload()
  await expect(page.locator('ul li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Удалить Portal 2' }).click()
  await expect(page).toHaveURL(/#games=400$/)
  await page.getByText('Очистить').click()
  await expect(page.locator('ul li')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
})

for (const mode of ['Лента', 'Колесо', 'Карты']) {
  for (const once of [false, true]) {
    test(mode + (once ? ' без повторов' : ' с повторами'), async ({ page }) => {
      await page.goto('./#games=620,413150')
      await page.getByRole('button', { name: mode, exact: true }).click()
      if (mode !== 'Карты') await page.getByRole('slider').press('Home')
      if (once) await page.getByRole('combobox').selectOption({ label: 'Без повторов' })
      const draw = page.locator('.primary')
      await draw.click()
      await expect(draw).toBeDisabled()
      await expect(page.locator('.result a')).toBeVisible({ timeout: 8000 })
      const first = await page.locator('.result a').textContent()
      expect(['Portal 2', 'Stardew Valley']).toContain(first)
      await expect(page.locator('ul li')).toHaveCount(once ? 1 : 2)
      const shared = page.url()
      await page.goto('./')
      await page.goto(shared)
      await expect(page.getByRole('button', { name: mode, exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(page.locator('.result a')).toHaveText(first!)
      await expect(page.locator('ul li')).toHaveCount(once ? 1 : 2)
      await draw.click()
      await expect(page.locator('.result a')).toBeVisible({ timeout: 8000 })
      if (once) {
        await expect(page.locator('.result a')).not.toHaveText(first!)
        await expect(page.locator('ul li')).toHaveCount(0)
        await draw.click()
        await expect(page.locator('ul li')).toHaveCount(2)
        await expect(page.locator('.result a')).toHaveCount(0)
      } else {
        await expect(page.locator('ul li')).toHaveCount(2)
      }
    })
  }
}

test('Большой список загружается до повторов сетевой ошибки и сбоя сервиса', async ({ page }) => {
  const ids = [
    '1623730',
    '4279630',
    '5275590',
    '1677110',
    '1203620',
    '361420',
    '1172620',
    '5734740',
  ]
  const requests: string[] = []
  await page.route('**/v1/info/*', (route) => {
    const id = route.request().url().split('/').pop()!
    requests.push(id)
    if (id === ids[0]) {
      const attempts = requests.filter((value) => value === id).length
      if (attempts === 1) return route.abort()
      if (attempts === 2) return route.fulfill({ status: 503 })
    }
    return route.fulfill({ json: { data: { [id]: { common: { name: 'Игра ' + id } } } } })
  })
  await page.goto('./#games=' + ids.join(','))
  await expect(page.locator('ul li a')).toHaveText(
    ids.map((id) => 'Игра ' + id),
    { timeout: 10000 },
  )
  expect(requests.slice(0, 8).sort()).toEqual([...ids].sort())
  expect(requests.slice(8)).toEqual([ids[0], ids[0]])
})

test('После тайм-аута игра загружается автоматически даже без доступа к хранилищу', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await page.route('**/v1/info/400', () => {}, { times: 1 })
  await page.goto('./#games=400,620')
  await expect(page.locator('ul li a')).toHaveText(['Steam №400', 'Portal 2'])
  await expect(page.locator('ul li a')).toHaveText(['Portal', 'Portal 2'], { timeout: 18000 })
})

test('Удаление игры отменяет её отложенный повтор', async ({ page }) => {
  await page.clock.install()
  let requests = 0
  await page.route('**/v1/info/400', (route) => {
    requests++
    return route.fulfill({ status: 503 })
  })
  const failure = page.waitForEvent('requestfinished', (request) =>
    request.url().endsWith('/info/400'),
  )
  await page.goto('./#games=400,620')
  await failure
  await page.getByRole('button', { name: 'Удалить Steam №400' }).click()
  await expect(page.locator('ul li a')).toHaveText('Portal 2')
  await page.clock.fastForward(5000)
  await page.reload()
  await expect(page.locator('ul li a')).toHaveText('Portal 2')
  expect(requests).toBe(1)
})

test('После двух повторов доступна ручная загрузка, ошибки не попадают в кэш', async ({ page }) => {
  let attempts = 0
  await page.route(
    '**/v1/info/400',
    (route) => {
      attempts++
      return route.fulfill({ status: 503 })
    },
    { times: 3 },
  )
  await page.goto('./#games=400')
  await expect(page.locator('.retry')).toBeVisible({ timeout: 10000 })
  expect(attempts).toBe(3)
  await page.locator('.retry').click()
  await expect(page.locator('ul li a')).toHaveText('Portal')
  await page.reload()
  await expect(page.locator('ul li a')).toHaveText('Portal')
})

test('При ответе 429 игра ждёт Retry-After, остальные игры загружаются сразу', async ({ page }) => {
  const times: number[] = []
  await page.route('**/v1/info/400', (route) => {
    times.push(Date.now())
    if (times.length > 1) return route.fallback()
    return route.fulfill({
      status: 429,
      headers: { 'Retry-After': '2', 'Access-Control-Expose-Headers': 'Retry-After' },
    })
  })
  await page.goto('./#games=400,620')
  await expect(page.locator('ul li a').last()).toHaveText('Portal 2')
  await expect(page.locator('ul li a').first()).toHaveText('Portal')
  expect(times[1] - times[0]).toBeGreaterThanOrEqual(1950)
})

test('Кэш работает между списками до границы 30 дней, затем карточка обновляется в фоне', async ({
  page,
}) => {
  const start = Date.UTC(2026, 0, 1)
  const expiry = start + 30 * 24 * 60 * 60 * 1000
  await page.clock.setFixedTime(start)
  let requests = 0
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/v1/info/400', async (route) => {
    requests++
    if (requests > 1) await pause
    const common = {
      name: requests === 1 ? 'Portal' : 'Portal (обновлено)',
      header_image: { english: 'abc/banner.jpg' },
    }
    await route.fulfill({ json: { data: { '400': { common } } } })
  })
  await page.goto('./#games=400')
  const portal = page.locator('ul li').last()
  await expect(portal.locator('a')).toHaveText('Portal')
  await page.clock.setFixedTime(expiry - 1)
  await page.goto('./')
  await page.goto('./#games=620,400')
  await expect(page.locator('ul li a')).toHaveText(['Portal 2', 'Portal'])
  await expect(portal.locator('img')).toHaveAttribute('src', /400\/abc\/banner.jpg$/)
  expect(requests).toBe(1)
  await page.clock.setFixedTime(expiry)
  await page.reload()
  await expect.poll(() => requests).toBe(2)
  await expect(portal.locator('a')).toHaveText('Portal')
  await expect(portal.locator('.spin')).toHaveCount(0)
  release()
  await expect(portal.locator('a')).toHaveText('Portal (обновлено)')
  await page.reload()
  await expect(portal.locator('a')).toHaveText('Portal (обновлено)')
  expect(requests).toBe(2)
})

test('При сбое обновления старая карточка остаётся доступной до следующего открытия', async ({
  page,
}) => {
  await page.goto('./#games=400')
  await expect(page.locator('ul li a')).toHaveText('Portal')
  await page.clock.setFixedTime(Date.now() + 31 * 86400000)
  let failures = 0
  await page.route(
    '**/v1/info/400',
    (route) => {
      failures++
      return route.abort()
    },
    { times: 3 },
  )
  await page.reload()
  await expect.poll(() => failures, { timeout: 10000 }).toBe(3)
  await expect(page.locator('ul li')).toHaveText('Portal')
  await page.reload()
  await expect(page.locator('ul li a')).toHaveText('Portal')
})

test('Сбой API, повторная загрузка, одна игра и сокращение движения', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/v1/info/400', (route) => route.fulfill({ status: 404 }), { times: 1 })
  await page.goto('./#games=400,400,abc&winner=999&out=999&mode=unknown')
  await expect(page.locator('ul li')).toHaveCount(1)
  await expect(page.locator('.result a')).toHaveCount(0)
  await page.locator('.retry').click()
  await expect(page.locator('ul li')).toHaveText('Portal')
  for (let i = 0; i < 2; i++) {
    await page.locator('.primary').click()
    await expect(page.locator('.result a')).toHaveText('Portal')
  }
})

test('Телефон, добавление игры, помощь и копирование результата', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('./')
  await page.locator('.help').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Загрузить пример' })).toHaveCount(0)
  await page.getByRole('textbox').fill('https://steamdb.info/app/361420/')
  await page.locator('.add').click()
  await expect(page.locator('ul li')).toHaveText('ASTRONEER')
  await page.getByRole('slider').press('Home')
  await page.locator('.primary').click()
  await expect(page.locator('.result a')).toBeVisible({ timeout: 8000 })
  await page.locator('.share button').click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('Изменение правила сбрасывает выбывшие игры, а смена анимации сохраняет результат', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('./#games=400,620&rule=once&winner=400')
  await expect(page.locator('ul li')).toHaveCount(1)
  await page.locator('.modes button').last().click()
  await expect(page.locator('.result a')).toHaveText('Portal')
  await expect(page.locator('ul li')).toHaveCount(1)
  await page.getByRole('combobox').selectOption({ index: 0 })
  await expect(page.locator('.result a')).toHaveCount(0)
  await expect(page.locator('ul li')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Открытая ссылка не меняется при загрузке названий. Розыгрыш доступен во время загрузки', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/v1/info/400', async (route) => {
    await pause
    await route.fallback()
  })
  await page.goto('./#games=400')
  await page.locator('.primary').click()
  const url = page.url()
  await expect(page.locator('.result a')).toHaveAttribute(
    'href',
    'https://store.steampowered.com/app/400/',
  )
  release()
  await expect(page.locator('.result a')).toHaveText('Portal')
  expect(page.url()).toBe(url)
})

test('SteamDB и Steam используют общий номер игры, посторонние ссылки отбрасываются', async ({
  page,
}) => {
  await page.goto('./')
  const field = page.getByRole('textbox')
  await field.fill(
    [
      'https://steamdb.info/app/361420/',
      'https://store.steampowered.com/app/361420/ASTRONEER/',
      'steamdb.info/app/400/charts/?l=russian#data',
      'https://steamdb.info.example.org/app/620/',
      'https://steamdb.info/sub/620/',
    ].join(' '),
  )
  await field.press('Enter')
  await expect(page).toHaveURL(/#games=361420,400$/)
  await expect(page.locator('ul li')).toHaveCount(2)
  await expect(page.getByRole('alert')).toContainText('SteamDB')
  await expect(page.getByRole('link', { name: 'ASTRONEER' })).toHaveAttribute(
    'href',
    'https://store.steampowered.com/app/361420/',
  )
  await page.reload()
  await expect(page.locator('ul li').first()).toContainText('ASTRONEER')
})

for (const mode of ['Лента', 'Колесо']) {
  test(mode + ' по умолчанию работает 8,5 секунды', async ({ page }) => {
    await page.goto('./#games=620,400')
    await page.getByRole('button', { name: mode, exact: true }).click()
    const slider = page.getByRole('slider')
    await expect(slider).toHaveValue('8.5')
    const draw = page.locator('.primary')
    await draw.click()
    const start = Date.now()
    await expect(slider).toBeDisabled()
    await expect(page.locator('.result a')).toBeVisible({ timeout: 13000 })
    expect(Date.now() - start).toBeGreaterThan(8000)
    await expect(slider).toBeEnabled()
  })
}

test('Ползунок округляет длительность из старой ссылки до ближайших полсекунды', async ({
  page,
}) => {
  await page.goto('./#games=620&duration=8.4')
  const slider = page.getByRole('slider')
  await expect(slider).toHaveAttribute('aria-valuetext', '8,5 с')
  await slider.press('ArrowLeft')
  await expect(slider).toHaveValue('8')
})

test('Длительность восстанавливается из ссылки для ленты и колеса и не меняет карты', async ({
  page,
}) => {
  await page.goto('./#games=620&duration=999')
  const slider = page.getByRole('slider')
  await expect(slider).toHaveValue('8.5')
  await slider.press('End')
  await expect(slider).toHaveValue('15')
  await slider.press('Home')
  await slider.press('ArrowRight')
  await page.getByRole('button', { name: 'Колесо', exact: true }).click()
  await expect(page).toHaveURL(/duration=1\.5/)
  await page.reload()
  await expect(slider).toHaveValue('1.5')
  await page.getByRole('button', { name: 'Карты', exact: true }).click()
  await expect(slider).toHaveCount(0)
  const draw = page.locator('.primary')
  await draw.click()
  const start = Date.now()
  await expect(page.locator('.result a')).toBeVisible()
  expect(Date.now() - start).toBeGreaterThan(2500)
  await page.getByRole('button', { name: 'Лента', exact: true }).click()
  await expect(slider).toHaveValue('1.5')
})

test('Увеличенное колесо целиком помещается на сцене и на экране телефона', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('./#mode=wheel')
  const wheel = page.locator('.wheel')
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const bounds = await wheel.evaluate((el) => {
      const stage = el.parentElement!

      const box = el.getBoundingClientRect()
      const frame = stage.getBoundingClientRect()
      return {
        width: box.width,
        height: box.height,
        left: box.left,
        right: box.right,
        fits: box.top > frame.top + 12 && box.bottom < frame.bottom,
      }
    })
    if (width === 1280) {
      // At this viewport the previous diameter was a 152px card × 1.38 plus 26px.
      expect(bounds.width).toBeCloseTo((152 * 1.38 + 26) * 1.5, 0)
    } else {
      expect(bounds.width).toBeGreaterThan(width * 0.75)
    }
    expect(bounds.height).toBe(bounds.width)
    expect(bounds.left).toBeGreaterThanOrEqual(0)
    expect(bounds.right).toBeLessThanOrEqual(width)
    expect(bounds.fits).toBe(true)
  }
})

test('Без повторов показывает только текущий результат и оставшиеся игры', async ({ page }) => {
  await page.goto('./#games=620,413150,400,361420&rule=once&out=413150,620&winner=620')
  const rows = page.locator('ul li')
  await expect(page.locator('.result a')).toHaveText('Portal 2')

  const stage = page.locator('.stage')
  const covers = stage.locator('img[src*="/apps/"]')
  await expect(covers).toHaveCount(3)
  await expect(rows).toHaveText(['Portal', 'ASTRONEER'])
  await expect(stage.locator('img[src*="/apps/413150/"]')).toHaveCount(0)
  await expect(stage.locator('img[src*="/apps/620/"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Колесо', exact: true }).click()
  await expect(covers).toHaveCount(3)
  await expect(stage.locator('img[src*="/apps/413150/"]')).toHaveCount(0)

  await page.getByRole('slider').press('Home')
  await page.locator('.primary').click()
  await expect(stage.locator('img[src*="/apps/620/"]')).toHaveCount(0)
  await expect(rows).toHaveCount(1)
  await page.reload()
  await expect(rows).toHaveCount(1)
  await expect(stage.locator('img[src*="/apps/620/"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Вернуть все' }).click()
  await expect(rows).toHaveText(['Portal 2', 'Stardew Valley', 'Portal', 'ASTRONEER'])
  await expect(covers).toHaveCount(4)
})
