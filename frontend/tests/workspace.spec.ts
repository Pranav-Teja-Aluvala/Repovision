import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { resolve } from 'node:path'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error })
  await page.goto('/')
  await expect(button(page, 'Inspect waypoint/routing.py')).toBeVisible()
})

test('rotate, pause, and open an indexed file from the welcome scene', async ({ page }) => {
  const file = button(page, 'Inspect waypoint/routing.py')
  const stage = page.locator('.orbit-stage')
  const start = await file.boundingBox()
  await stage.press('ArrowRight')
  await expect(button(page, 'Reset view')).toBeVisible()
  expect((await file.boundingBox())?.x).not.toBe(start?.x)
  await button(page, 'Reset view').click()
  await button(page, 'Pause animation').click()
  await file.getByText('routing.py').click()
  await expect(page).toHaveURL(/#map$/)
  await expect(page.locator('.source-code')).toContainText('def plan_route')
  await expect(button(page, 'Play animation')).toBeVisible()
  await button(page, 'Repovision home').click()
  await button(page, 'Resume').click()
  await expect(page.locator('#overview-title')).toHaveText('waypoint')
  await page.reload()
  await expect(page.locator('#overview-title')).toHaveText('waypoint')
})

test('sample and local sources stay offline', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await button(page, 'Open local folder').click()
  await page.getByLabel('Full folder path').fill(resolve('../examples/waypoint'))
  await button(page, 'Open repository').click()
  await expect(page.locator('.repo-meta')).toContainText('Local repository')
  await expect(page.locator('.repo-numbers')).toContainText('13 files')
  await button(page, 'Code map').click()
  await expect(button(page, 'History')).toHaveCount(0)
  await button(page, 'Open repo').click()
  await button(page, 'Open sample').click()
  await expect(page.locator('.repo-meta')).toContainText('Sample repository')
  expect(requests.filter(url => !url.startsWith('http://127.0.0.1:18765/') || url.includes('/github'))).toEqual([])
})

test('the map can switch between structures and follow an inferred call path', async ({ page }) => {
  await button(page, 'Try demo').click()
  await button(page, 'Code map').click()
  await page.getByRole('button', { name: /^Open waypoint / }).click()
  await expect(page.getByRole('button', { name: /^Open api.py / })).toBeVisible()
  await button(page, 'Full graph').click()
  await expect(button(page, 'plan_route Function')).toBeVisible()
  await button(page, 'Zoom in').click()
  await button(page, 'Orbit').click()
  await page.keyboard.press('/')
  await page.getByRole('textbox', { name: 'Search files and symbols' }).fill('POST /routes')
  await page.locator('.search-result').first().click()
  await button(page, 'Trace from here').click()
  await expect(button(page, 'create_route Function')).toBeVisible()
  await expect(button(page, 'plan_route Function')).toBeVisible()
  await button(page, 'Complexity').click()
  await expect(page.getByRole('heading', { name: 'Function heatmap' })).toBeVisible()
})

test('review a sample change, rehearse, then trace a tour step', async ({ page }) => {
  await page.getByRole('button', { name: /Change review/ }).click()
  await button(page, 'Compare Waypoint sample').click()
  await expect(button(page, 'POST /routes Endpoint')).toBeVisible()
  await button(page, 'Rehearse this change').click()
  await expect(page.locator('.rehearsal h3')).toContainText('plan_route')
  await button(page, 'Reveal without drafting').click()
  await expect(page.locator('.rehearsal-answer')).toContainText('potential dependents')
  await button(page, 'Tour').click()
  await button(page, 'Next stop').click()
  await expect(page.locator('.tour-grid .review-source')).toContainText('def create_route')
  await expect(button(page, 'POST /routes Endpoint')).toBeVisible()
})

test('invalid GitHub URLs and revisions can be corrected in place', async ({ page }) => {
  await page.locator('#welcome-url').fill('https://example.org/test/repo')
  await button(page, 'Explore').click()
  await button(page, 'Edit the link').click()
  await expect(page.locator('#welcome-url')).toBeFocused()
  await page.locator('#welcome-url').fill('owner/repo')
  await button(page, 'Revision').click()
  await page.locator('#welcome-revision').fill('bad..ref')
  await button(page, 'Explore').click()
  await button(page, 'Edit the revision').click()
  await expect(page.locator('#welcome-revision')).toBeFocused()
})

test('mobile navigation and reduced motion work without a pointer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(button(page, 'Play animation')).toBeVisible()
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 })
    const element = page.locator('.welcome-view')
    expect(await element.evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBeLessThanOrEqual(1)
    await expect(button(page, 'Explore')).toBeInViewport()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Try demo').press('Enter')
  await button(page, 'Code map').press('Enter')
  await expect(button(page, 'Complexity')).toBeInViewport()
  await button(page, 'Orbit').click()
  await button(page, 'Inspect waypoint/api.py').press('Enter')
  await expect(page.locator('.source-code')).toContainText('create_route')
  await button(page, 'Close inspector').click()
  await expect(button(page, 'Play animation')).toBeVisible()
})

test('welcome, overview, tree and paths pass automated WCAG A and AA checks', async ({ page }) => {
  for (const name of ['Welcome', 'Overview', 'Tree', 'Call paths']) {
    if (name === 'Overview') {
      await button(page, 'Try demo').click()
      await expect(page.locator('.brief-grid')).toBeVisible()
    }
    if (name === 'Tree') await button(page, 'Code map').click()
    if (name === 'Call paths') {
      await button(page, 'Call paths').click()
      await expect(page.locator('.graph-view')).toBeVisible()
    }
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(results.violations.map(({ id, nodes }) => [id, nodes.map(node => [node.target, node.failureSummary])]), name).toEqual([])
  }
})

test('read a call, inspect its definition, and return to the same line offline', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await button(page, 'Inspect waypoint/routing.py').click()
  await page.getByRole('button', { name: /^Explain line 9\b/ }).click()
  const reader = page.getByRole('dialog', { name: 'Line by line' })
  await expect(reader.locator('.line-detail')).toContainText('origin')
  await reader.getByRole('button', { name: /^find_stop/ }).click()
  await expect(reader.locator('header')).toContainText('waypoint/catalog.py')
  await expect(reader.locator('.line-detail')).toContainText('Definition')
  await button(page, 'Back to previous line').click()
  await expect(reader.getByLabel('Jump to line')).toHaveValue('9')
  await page.keyboard.press('ArrowDown')
  await expect(reader.locator('.line-detail')).toContainText('destination')
  await page.setViewportSize({ width: 390, height: 844 })
  await reader.getByLabel('Jump to line').fill('26')
  await reader.getByLabel('Jump to line').press('Enter')
  await expect(button(page, 'Next line')).toBeDisabled()
  await expect(reader.getByRole('heading', { name: 'Return' })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(reader).toHaveCount(0)
  expect(requests.filter(url => !url.startsWith('http://127.0.0.1:18765/'))).toEqual([])
})

test('appearance follows the OS, remembers overrides and applies in the reader', async ({ page }) => {
  const html = page.locator('html')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await button(page, 'Light theme').click()
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(button(page, 'Light theme')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Read line by line').click()
  await expect(page.locator('.line-detail')).toContainText('find_stop')
  await button(page, 'Close reader').click()
  await button(page, 'Try demo').click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await button(page, 'Dark theme').click()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.setViewportSize({ width: 360, height: 780 })
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('System')
  await expect(html).toHaveAttribute('data-theme', 'light')
})

test('dark appearance and source notes pass automated WCAG A and AA checks', async ({ page }) => {
  await button(page, 'Dark theme').click()
  for (const screen of ['Welcome', 'Reader']) {
    if (screen === 'Reader') {
      await button(page, 'Read line by line').click()
      await expect(page.locator('.line-detail')).toBeVisible()
    }
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(results.violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]), screen).toEqual([])
  }
})

test('the line reader explains React state and effects in the app itself', async ({ page }) => {
  await button(page, 'Open local folder').click()
  await page.getByLabel('Full folder path').fill(resolve('src'))
  await button(page, 'Open repository').click()
  await button(page, 'Code map').click()
  await page.keyboard.press('/')
  await page.getByRole('textbox', { name: 'Search files and symbols' }).fill('Appearance.tsx')
  await page.locator('.search-result').first().click()
  await button(page, 'Source').click()
  await page.locator('.source-code .reader-row').filter({ hasText: 'useState(preference)' }).click()
  const notes = page.locator('.line-detail')
  await expect(notes).toContainText('React state')
  await expect(notes).toContainText('setMode')
  await button(page, 'Next line').click()
  await expect(notes).toContainText('React effect')
  await expect(notes).toContainText('before the browser repaints')
})
