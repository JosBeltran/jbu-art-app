/* eslint-disable @typescript-eslint/no-require-imports -- Optional standalone browser runner. */
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const site = process.env.JBU_TEST_SITE || 'http://127.0.0.1:3000'
const item = {
  type: 'CATALOG_PRINT', id: '01000000-0000-4000-8000-000000000001',
  variantId: '01000000-0000-4000-8000-000000000002', title: 'Print de prueba',
  amountMinor: 100000, currency: 'MXN', quantity: 1, destination: 'MX',
  allowed_shipping_countries: ['MX'], effective_shipping_countries: ['MX'],
}
const cartKey = 'jbu_fine_art_cart_v1'
const config = { globalCountries: ['MX', 'US'], defaults: {}, policies: [] }

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  })
  try {
    for (const scenario of ['slow', 'unsupported', 'failed']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-MX' })
      try {
        await context.addCookies([
          { name: 'jbu-lang', value: 'es', url: site },
          { name: 'jbu-market', value: scenario === 'unsupported' ? 'US' : 'MX', url: site },
          { name: 'jbu-currency', value: 'MXN', url: site },
        ])
        await context.addInitScript(({ cartKey, item }) => localStorage.setItem(cartKey, JSON.stringify([item])), { cartKey, item })
        const page = await context.newPage()
        let release, calls = 0, checkouts = 0
        const pending = new Promise(resolve => { release = resolve })
        await page.route('**/api/checkout**', route => { checkouts++; return route.abort() })
        await page.route('**/api/shipping', async route => {
          if (++calls === 1) {
            await pending
            if (scenario === 'failed') return route.fulfill({ status: 503, json: {} })
          }
          return route.fulfill({ json: config })
        })
        await page.goto(site + '/cart', { waitUntil: 'domcontentloaded' })
        await page.getByRole("button", { name: /^(SOLO NECESARIAS|NECESSARY ONLY)$/ }).click()
        const print = page.getByText(item.title, { exact: true })
        const pay = page.getByRole('button', { name: 'Pagar reproducciones' })
        const checking = page.getByText('Verificando disponibilidad…', { exact: true })
        const unsupported = page.getByText('Tu carrito no está disponible para el país seleccionado.', { exact: true })
        await checking.waitFor()
        await print.waitFor()
        assert.equal(await unsupported.count(), 0)
        assert.equal(await pay.isDisabled(), true)
        release()
        if (scenario === 'unsupported') {
          await unsupported.waitFor()
          assert.equal(await pay.isDisabled(), true)
          await page.getByLabel('Cambiar país de entrega').selectOption('MX')
        }
        if (scenario === 'failed') {
          await page.getByText(/No pudimos consultar el envío/).waitFor()
          assert.equal(await unsupported.count(), 0)
          assert.equal(await pay.isDisabled(), true)
          await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
        }
        await page.getByText('Envío disponible a: México.', { exact: true }).waitFor()
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button =>
          button.textContent.trim() === 'Pagar reproducciones' && !button.disabled))
        assert.equal(await print.count(), 1)
        assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), cartKey), [item])
        assert.equal(checkouts, 0)
        console.log('PASS at 390 px:', scenario)
      } finally { await context.close() }
    }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
