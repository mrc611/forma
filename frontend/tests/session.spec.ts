import { expect, test, type Page } from '@playwright/test'
import type { SessionTurn } from '../src/api'

// Run with Vite listening on port 5173 and `npx playwright test tests/session.spec.ts`.
test.use({
  baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173',
  channel: 'chrome',
  viewport: { width: 375, height: 812 },
  hasTouch: true,
  isMobile: true,
  serviceWorkers: 'block',
})

const followUp = { message: 'Что помогает сосредоточиться?', choices: ['Тишина', 'Прогулка'] }

async function openSession(page: Page, transcript: string | null) {
  const requests: { consent: boolean; turns: SessionTurn[] }[] = []
  await page.addInitScript(text => {
    class Recognition {
      onresult!: (event: { results: { transcript: string }[][] }) => void
      onerror!: () => void
      onend!: () => void
      start() {
        // A denied microphone may emit only an error, without a subsequent end event.
        if (text === null) return this.onerror()
        this.onresult({ results: [[{ transcript: text }]] })
        this.onend()
      }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Recognition })
  }, transcript)
  await page.route('**/api/**', route => {
    const request = route.request()
    if (new URL(request.url()).pathname === '/api/me/reflection') {
      requests.push(request.postDataJSON())
      return route.fulfill({ json: requests.length === 1 ? followUp : { unavailable: true } })
    }
    const user = { id: 'demo', email: 'demo@example.org', email_verified: true, entitlement: 'free' }
    return route.fulfill({ json: { user, items: [], entitlement: 'free' } })
  })
  await page.goto('/kabinet')
  await page.locator('.today-capture button[aria-haspopup="dialog"]').tap()
  const dialog = page.getByRole('dialog')
  return {
    dialog, requests,
    question: dialog.getByRole('heading'),
    consent: dialog.getByRole('checkbox'),
    mic: dialog.locator('form button[aria-pressed]'),
    answer: dialog.getByRole('textbox'),
    send: dialog.locator('button[type="submit"]'),
    choice: dialog.locator('.session-answers').getByRole('button').first(),
  }
}

test('only sends reviewed dictation after opt-in and keeps the answer when AI is unavailable', async ({ page }) => {
  const spoken = 'Мне трудно сосредоточиться'
  const { dialog, requests, question, consent, mic, answer, send, choice } = await openSession(page, spoken)
  await expect(consent).not.toBeChecked()
  await choice.tap()
  await consent.check()
  await mic.tap()
  await expect(answer).toHaveValue(spoken)
  expect(requests).toHaveLength(0)

  const edited = spoken + ' утром'
  await answer.fill(edited)
  await send.tap()
  await expect(question).toHaveText(followUp.message)
  expect(requests).toHaveLength(1)
  expect(requests[0].consent).toBe(true)
  expect(requests[0].turns.at(-1)?.answer).toBe(edited)

  await dialog.getByRole('button', { name: followUp.choices[0] }).tap()
  await expect(consent).not.toBeChecked()
  await expect(choice).toBeEnabled()
  await expect(question).not.toHaveText(followUp.message)
  expect(requests).toHaveLength(2)
  await dialog.getByRole('button', { name: /сегодня/i }).tap()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#today-thought')).toHaveValue(followUp.message + '\n' + followUp.choices[0])
})

test('a microphone error leaves manual input available and the local session ends without a form', async ({ page }) => {
  const { dialog, requests, mic, answer, send, choice } = await openSession(page, null)
  await answer.fill('Хочу лучше высыпаться')
  await mic.tap()
  await expect(mic).toHaveAttribute('aria-pressed', 'false')
  await expect(answer).toHaveValue('Хочу лучше высыпаться')
  await expect(send).toBeEnabled()
  await send.tap()
  await expect(choice).toBeEnabled()
  for (let i = 0; i < 8 && await choice.isVisible(); i++) await choice.tap()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('form')).toHaveCount(0)
  await expect(choice).toHaveCount(0)
  expect(requests).toHaveLength(0)
})
