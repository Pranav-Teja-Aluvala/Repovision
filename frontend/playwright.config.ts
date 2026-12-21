import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const python = process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python'
const baseURL = 'http://127.0.0.1:18765'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  reporter: 'list',
  use: { baseURL, viewport: { width: 1366, height: 860 }, trace: 'retain-on-failure' },
  webServer: {
    command: (existsSync(python) ? '"' + resolve(python) + '"' : 'python') + ' -m repovision serve --port 18765',
    cwd: '../backend',
    url: baseURL + '/api/health',
    timeout: 60_000,
  },
})
