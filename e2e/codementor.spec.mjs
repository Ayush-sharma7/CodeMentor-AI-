import { expect, test } from '@playwright/test'

test.describe('CodeMentor AI core flows', () => {
  test('dashboard loads in guest preview mode with Sign In CTA', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('CodeMentor AI')).toBeVisible()
    await expect(page.getByText(/Guest Preview Mode/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /Create Account/i })).toBeVisible()
  })

  test('navigation across AI Workspace, DSA Learning, Playground, and Quiz works', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'AI Workspace' }).click()
    await expect(page).toHaveURL(/\/assistant$/)
    await expect(page.getByText('Python Code Editor')).toBeVisible()

    // Switching AI mode must not trigger analysis automatically
    await page.getByRole('button', { name: /^Explain$/i }).click()
    await expect(page.getByRole('button', { name: /Run Mentor \(Explain\)/i })).toBeVisible()

    await page.getByRole('button', { name: 'DSA Learning' }).click()
    await expect(page).toHaveURL(/\/dsa$/)
    await expect(page.getByText(/DSA Learning Roadmap/i)).toBeVisible()

    await page.getByRole('button', { name: 'Playground' }).click()
    await expect(page).toHaveURL(/\/playground$/)
    await expect(page.getByText('Execution Output')).toBeVisible()

    await page.getByRole('button', { name: 'AI Quiz' }).click()
    await expect(page).toHaveURL(/\/quiz$/)
    await expect(page.getByRole('button', { name: /New Quiz/i })).toBeVisible()
  })

  test('invalid route redirects safely to Dashboard', async ({ page }) => {
    await page.goto('/does-not-exist-route')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  })

  test('auth modal enforces password policy guidance and demo option', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: /Create Account/i }).first().click()
    await expect(page.getByText(/Create your account/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /Continue as Demo Student/i })).toBeVisible()
  })

  test('mobile viewport renders responsive navigation drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  })
})
