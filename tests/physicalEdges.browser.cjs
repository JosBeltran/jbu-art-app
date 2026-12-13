/* eslint-disable @typescript-eslint/no-require-imports -- Optional standalone browser runner. */
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')

async function check() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try {
    const page = await browser.newPage()
    for (const width of [240,530]) {
      for (const align of ['center','left','right']) {
        await page.setContent(`<style>${readFileSync('components/prints/PhysicalSurface.module.css','utf8')}</style>
          <div style="position:relative;width:${width}px;aspect-ratio:4/5;text-align:${align}">
            <span class="surface" data-material="canvas" style="--edge-x:1.9%;--edge-y:.9424%">
              <span class="face"></span>
            </span>
          </div>`)
        const offsets = await page.locator('.surface').evaluate(el =>
          [getComputedStyle(el,'::after').left,getComputedStyle(el,'::before').top])
        assert.deepEqual(offsets,['0px','0px'],width+' '+align)
      }
    }
  } finally { await browser.close() }
}
check().catch(error=>{console.error(error);process.exitCode=1})
