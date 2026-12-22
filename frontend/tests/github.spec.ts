import { expect, test } from '@playwright/test'

const head = 'a'.repeat(40)
const parent = 'b'.repeat(40)
const origin = 'https://github.com/example/demo'

test('GitHub activity survives a rate limit and opens the exact commit pair', async ({ page, request, baseURL }) => {
  // Use the real sample index for file inspection. Stub only GitHub import,
  // activity, and comparison so this test never depends on a public server.
  const sample = await (await request.get('/api/repositories/sample')).json()
  const activity = {
    stars: 27, forks: 3, default_branch: 'main', original: 'example/upstream',
    commits: [
      { sha: head, parent, title: 'Change route planning', author: 'octo', date: '2026-03-15T12:00:00Z' },
      { sha: parent, parent: null, title: 'First commit', author: '', date: '2026-03-01T18:00:00Z' },
    ],
  }
  let attempts = 0
  let path: string | null = null
  let compared
  await page.route('**/api/repositories', async route => {
    expect(route.request().postDataJSON()).toEqual({ source: 'github', location: 'example/demo', ref: 'main' })
    await route.fulfill({ status: 201, json: {
      ...sample, id: 'remote', repository: { name: 'demo', origin, ref: 'main', commit: head },
    } })
  })
  await page.route('**/api/repositories/remote/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/github')) {
      path = url.searchParams.get('path')
      if (++attempts === 1) {
        await route.fulfill({ status: 429, json: { detail: { code: 'github_limited', message: 'Try again soon.' } } })
      } else await route.fulfill({ json: activity })
    } else if (url.pathname.endsWith('/compare')) {
      compared = route.request().postDataJSON()
      const response = await request.post('/api/repositories/sample/compare', { data: {} })
      await route.fulfill({ response })
    } else {
      await route.continue({ url: new URL(url.pathname.replace('/remote/', '/sample/') + url.search, baseURL).href })
    }
  })
  await page.goto('/')
  await page.locator('#welcome-url').fill('example/demo')
  await page.getByRole('button', { name: 'Revision', exact: true }).click()
  await page.locator('#welcome-revision').fill('main')
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await expect(page.getByText('Try again soon.', { exact: false })).toBeVisible()
  await expect(page.locator('.brief-grid')).toContainText('What it does')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.activity-stats')).toContainText('27 stars')
  await expect(page.locator('.commit-meta a')).toHaveAttribute('href', origin + '/commit/' + head)
  await page.getByRole('button', { name: 'Older commit' }).click()
  await expect(page.locator('.commit-info')).toContainText('Initial commit')
  await expect(page.getByRole('button', { name: 'Review commit' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Newer commit' }).click()
  await page.getByRole('button', { name: 'Inspect waypoint/routing.py' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.locator('.file-history')).toContainText('Change route planning')
  expect(path).toBe('waypoint/routing.py')
  await page.getByRole('button', { name: 'Review commit' }).click()
  await expect(page.locator('.review-changes')).toContainText('waypoint/routing.py')
  expect(compared).toEqual({ base: parent, head })
  await expect(page.getByLabel('Base revision')).toHaveValue(parent)
  await expect(page.getByLabel('Head revision')).toHaveValue(head)
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await page.getByRole('button', { name: 'Compare with example/upstream' }).click()
  await expect(page.getByLabel('Original repository')).toHaveValue('example/upstream')
  await page.getByRole('button', { name: 'Compare projects' }).click()
  await page.getByRole('button', { name: 'Read original' }).click()
  expect(compared).toEqual({ original: { source: 'github', location: 'example/upstream', ref: '' } })
  await expect(page.locator('.reader-scroll')).toContainText('route = build_route')
  await page.getByRole('button', { name: 'Close reader' }).click()
  await page.getByRole('button', { name: 'Read copy' }).click()
  await expect(page.locator('.reader-scroll')).toContainText('return build_route')
})
