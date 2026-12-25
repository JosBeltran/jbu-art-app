// Run against a local Next server with Playwright available on NODE_PATH.
// Optional CHROME_PATH points to an existing browser installation.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const base=process.env.EVOLUTION_BASE || 'http://localhost:3000'
const v2='ver-a2870389102de17e'
const v3='ver-384a94d60eec6d3a'

async function run(browser,mobile){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:960},isMobile:mobile,hasTouch:mobile})
  const calls=[]
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(/gelatoapis|prodigi/.test(url)){calls.push(url);return route.abort()}
    if(/stripe.com|analytics|googletagmanager/.test(url))return route.abort()
    return route.continue()
  })
  const explorer=page.locator('#artwork-versions')
  const print=explorer.locator('article a[href*="/prints/"]')
  const selected=async sku=>{
    await explorer.locator('[data-evolution-sku="'+sku+'"][aria-current=true]').waitFor()
    assert.equal(await page.locator('h1').count(),1)
    assert.equal(await page.locator('#artwork-record').count(),0)
    assert.equal(await explorer.locator('[aria-current=true][data-evolution-sku]').count(),1)
    assert.equal(await explorer.getAttribute('data-selected'),sku)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await page.goto(base+'/artwork/poptotems-09?country=MX&lang=es',{waitUntil:'domcontentloaded'})
  await page.getByRole('button',{name:/solo necesarias/i}).first().click({timeout:6000}).catch(()=>{})
  await selected('poptotems-09')
  assert.equal(await explorer.locator('[data-evolution-sku]').count(),10)
  await page.goto(base+'/prints/'+v3+'?country=MX&lang=es',{waitUntil:'domcontentloaded'})
  await page.locator('a[href*="fromPrint"]').first().click()
  await selected(v3)
  await print.waitFor()
  const origin=await explorer.locator('a[href*="variant="]').getAttribute('href')
  const before=await explorer.locator('article > h2').innerText()
  await explorer.locator('[data-evolution-sku="'+v2+'"]').click()
  await selected(v2)
  assert.notEqual(await explorer.locator('article > h2').innerText(),before)
  assert.equal(new URL(page.url()).searchParams.get('state'),v2)
  await explorer.locator('[data-map-mode]').click()
  await explorer.locator('[data-map=true]').waitFor()
  await selected(v2)
  assert.equal(await explorer.locator('a[href*="variant="]').getAttribute('href'),origin)
  await page.goBack()
  await explorer.locator('[data-map=false]').waitFor()
  await selected(v2)
  await print.click()
  await page.waitForURL('**/prints/'+v2+'**')
  assert.equal(new URL(page.url()).searchParams.get('country'),'MX')
  assert.equal(new URL(page.url()).searchParams.get('lang'),'es')
  await page.goto(base+'/artwork/archaeologyoftheliving-121?country=MX&lang=es',{waitUntil:'domcontentloaded'})
  await page.locator('#artwork-record').waitFor()
  assert.equal(await explorer.count(),0)
  assert.equal(calls.length,0)
  await page.close()
}

;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,headless:true})
  try{
    for(const mobile of [false,true]){
      await run(browser,mobile)
      console.log(mobile?'Mobile passed':'Desktop passed')
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error.message);process.exitCode=1})
