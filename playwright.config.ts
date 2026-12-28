import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import viteConfig from './vite.config'

const baseURL = 'http://127.0.0.1:4189' + viteConfig.base

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL,
    channel: !process.env.CI && !existsSync(chromium.executablePath()) ? 'chrome' : undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4189 --strictPort',
    url: baseURL,
  },
})
