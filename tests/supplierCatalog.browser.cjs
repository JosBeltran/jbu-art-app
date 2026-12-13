/* eslint-disable @typescript-eslint/no-require-imports -- Optional isolated browser harness. */
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const http=require('node:http')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const esbuild=require(process.env.ESBUILD_MODULE || 'esbuild')
const root=path.resolve(__dirname,'..')
const art='10000000-0000-4000-8000-000000000001',session='10000000-0000-4000-8000-000000000002',book='10000000-0000-4000-8000-000000000003',product='10000000-0000-4000-8000-000000000005'
const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#356875"/></svg>')
;(async()=>{
  const {providerNativeService}=await import('../lib/productCatalog/providerNative.server.js')
  const {gelatoAdapter}=await import('../lib/productCatalog/providers.js')
  const {operations}=await import('../lib/productCatalog/contracts.js')
  const {nativeGelatoFetch}=await import('./fixtures/nativeProviderCatalog.js')
  const {matrixProviderFetch,matrixProducts}=await import('./fixtures/matrixProviderCatalog.js')
  const output=await fs.mkdtemp(path.join(os.tmpdir(),'jbu-matrix-browser-'))
  let browser
  const server=http.createServer(async(req,res)=>{
    const filename=req.url.startsWith('/bundle.css')?'bundle.css':req.url.startsWith('/bundle.js')?'bundle.js':null
    res.setHeader('Content-Type',filename?.endsWith('.css')?'text/css':filename?'text/javascript':'text/html')
    res.end(filename?await fs.readFile(path.join(output,filename)):'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/bundle.css"></head><body style="margin:0"><main id="root"></main><script src="/bundle.js"></script></body></html>')
  })
  try {
    await esbuild.build({absWorkingDir:root,entryPoints:['tests/fixtures/supplierCatalog.jsx'],bundle:true,outfile:path.join(output,'bundle.js'),jsx:'automatic',alias:{'@':root},define:{'process.env.NODE_ENV':'"development"','process.env':'{}'},loader:{'.woff2':'empty','.woff':'empty'},plugins:[{
      name:'isolated-readonly-browser-fixtures',setup(build){
        build.onResolve({filter:/I18nProvider$/},()=>({path:'locale',namespace:'fixture'}))
        build.onResolve({filter:/authHeaders$/},()=>({path:'auth',namespace:'fixture'}))
        build.onResolve({filter:/^next\/navigation$/},()=>({path:'navigation',namespace:'fixture'}))
        // Customer-preview panel is not mounted in these Admin handoff scenarios.
        build.onResolve({filter:/CommercialPresentations$/},()=>({path:'preview',namespace:'fixture'}))
        build.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({loader:'js',contents:name==='auth'?'export const authHeaders=async()=>({Authorization:"Bearer fixture-admin"})':name==='navigation'?'export const useRouter=()=>({push:path=>{const u=new URL(path,location.origin);for(const k of ["lang","theme"]){const v=new URLSearchParams(location.search).get(k);if(v)u.searchParams.set(k,v)}location.assign(u.href)}})':name==='preview'?'export default function Preview(){return null}':'const lang=new URLSearchParams(location.search).get("lang") || "en";const t=(es,en)=>lang==="es"?es:en??es;export const useI18n=()=>({lang,t});export const useLocalized=()=>record=>record;export const localized=(record,field)=>record?.[field];'}))
      }
    }]})
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']})
    for(const [width,lang,theme,mode] of [[1366,'en','white','framed'],[390,'es','g100','framed'],[1366,'en','white','posters'],[390,'es','g100','posters']]) {
      const cache=new Map(),posters=mode==='posters',es=lang==='es',count=4,requests=[],errors=[],candidates=[]
      const db={from(table){assert.equal(table,'provider_metadata_cache');let key='';return {select(){return this},eq(field,value){if(field==='cache_key')key=value;return this},async maybeSingle(){return {data:cache.get(key)||null}},async upsert(row){cache.set(row.cache_key,row);return {data:null}}}}}
      const engine=providerNativeService(db,()=>gelatoAdapter('fixture-only',posters?matrixProviderFetch():nativeGelatoFetch()))
      const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(12000)
      page.on('pageerror',error=>errors.push(error.message))
      let partialFailure=true,savedInput,omitLast=false,priceApproved=false,productStatus='draft'
      const dialogs=[];page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.dismiss()})
      const artData={id:art,title:'Industrial Pulse',title_en:'Industrial Pulse',sku:'PULSE-FIXTURE',primary_image_url:image}
      const books=[{id:book,country:'MX',currency:'MXN',status:'draft',name:'Mexico',channel:'storefront',priority:0}]
      await page.route('**/api/admin/product-catalog',async route=>{
        const {operation,input}=route.request().postDataJSON();requests.push({operation,input})
        assert.equal(operations[operation]?.schema.safeParse(input).success,true,'HTTP contract '+operation)
        let data
        switch(operation) {
          case 'listSessions':data=[];break
          case 'artworkSearch':data=[artData];break
          case 'artworkAssets':data={artwork:artData,assets:[{id:art,asset_type:'original_photo',public_url:image,width_px:3000,height_px:6000,processing_status:'ready'}],
            revisions:[],availablePrints:['A2','A3','A4'].flatMap((size_code,index)=>[5,10].map(border_value=>({id:`10000000-0000-4000-8000-${String(100+index*10+border_value).padStart(12,'0')}`,artwork_id:art,size_code,is_active:true,orientation:'portrait',border_unit:'percent',border_value,preview_is_prepared:true,image_url:border_value===5 ? '/missing-variant-preview.webp' : image+'#border-'+border_value})))};break
          case 'createSession':data={id:session,artwork_id:art,criteria:input};break
          case 'list':data={books,products:[],families:[{code:'fine_art_print',label_es:'Impresión Fine Art',label_en:'Fine Art print'}]};break
          case 'nativeDiscover':data=await engine.nativeDiscover(input);data.categories.push({id:'metal',titles:['Metal','Metal']});break
          case 'nativeMatrixSnapshot':
            // Exercise the paginated fallback and checkpoint recovery in this browser fixture.
            await route.fulfill({status:503,json:{error:'catalog_unavailable'}});return
          case 'nativeMatrixPage':
            if(input.offset===2 && partialFailure){partialFailure=false;await route.fulfill({status:502,json:{error:'invalid_provider_response',providerOperation:'catalog_search',responseField:'products'}});return}
            data=await engine.nativeConfigure(input);if(omitLast)data={...data,candidates:data.candidates.filter(row=>row.externalVariantId!==matrixProducts[2].productUid)};break
          case 'pinStudioVariants': {
            data=await Promise.all(input.rows.map(async row=>{
              const resolved=await engine.nativeResolve(row)
              const previous=candidates.find(candidate=>candidate.input.variantId===row.variantId &&
                JSON.stringify(candidate.input.configuration)===JSON.stringify(row.configuration))
              if(previous)return {id:previous.id}
              const id=`10000000-0000-4000-8000-${String(10+candidates.length).padStart(12,'0')}`
              candidates.push({id,input:row,variant:resolved.variant,catalog_snapshot:resolved.snapshot})
              return {id}
            }))
            break
          }
          case 'reviewStudioSelections':data=input.rows.map(()=>({status:'new',matches:[]}));break
          case 'wallArtCosts':
            data=input.candidateIds.map((candidateId,i)=>({candidateId,manufacturingMinor:10000,shippingMinor:i?2000:null,
              shippingCurrency:'MXN',shippingKind:'flat',shippingExpiry:new Date(Date.now()+60000).toISOString()}))
            break
          case 'studioVariantCost':data={country:'MX',currency:'MXN',manufacturingMinor:10000};break
          case 'saveWallArtDrafts':savedInput=input;data=[product];break
          case 'approvePrice':priceApproved=true;data={saved:true};break
          case 'activateBook':books[0].status='active';data={saved:true};break
          case 'reviewProduct':productStatus='pending_review';data={saved:true};break
          case 'transitionPublication':productStatus='approved';data={saved:true};break
          case 'productDetails':data={product:{id:product,title_es:savedInput.products[0].titleEs,status:productStatus,sku:'JBU-FIXTURE',family_code:'fine_art_print'},
            artworks:[{artworks:artData}],media:[],attributes:[],handoffIssues:[],originals:[],readiness:Object.fromEntries(candidates.map((_,i)=>['variant-'+i,['gallery','price','provider_mapping']])),
            studioSaves:[{session_id:session,product_discovery_sessions:{artwork_id:art,criteria:{workflow:'wall_art',countries:['MX']},state:'drafted'}}],
            selections:candidates.map((row,i)=>({candidate_id:row.id,product_variant_id:'variant-'+i,configuration:{},product_discovery_candidates:{catalog_snapshot:row.catalog_snapshot}})),
            variants:candidates.map((row,i)=>({id:'variant-'+i,artwork_print_id:row.input.artworkPrintId,title:row.variant.attributes.PaperFormat,sku:'JBU-V'+i,status:'draft',fulfillment_type:'provider',inventory_policy:'made_to_order',allowed_countries:['MX'],price_book_entries:i===0?[{id:book,price_book_id:book,amount_minor:10000,status:priceApproved?'active':'draft'}]:[],product_variant_assets:[],default_commercial_mockup:{variant_id:'variant-'+i,source_url:image},
              product_variant_attribute_values:Object.entries(row.variant.attributes).map(([attribute_code,text_value])=>({attribute_code,text_value})),wall_art_mockups:{source_url:image,scenes:['gallery'],primary_scene:'gallery',fit:'contain',width_mm:row.variant.widthMm,height_mm:row.variant.heightMm},
              provider_product_mappings:[{id:'mapping-'+i,provider_code:'gelato',external_variant_id:row.variant.externalVariantId,enabled:false,validation_status:'unverified'}]}))};break
          default:throw new Error('Unexpected operation '+operation)
        }
        await route.fulfill({json:data})
      })
      await page.goto(`http://127.0.0.1:${server.address().port}/?lang=${lang}&theme=${theme}`)
      await page.getByRole('combobox',{name:es?'Título de la obra':'Artwork title',exact:true}).fill('Industrial Pulse')
      const artworkOption=page.getByRole('option',{name:/Industrial Pulse.*PULSE-FIXTURE/})
      await artworkOption.locator('img').waitFor({state:'visible'})
      await artworkOption.click()
      await page.getByRole('button',{name:es?'Elegir productos':'Choose products',exact:true}).click()
      await page.getByRole('button',{name:es?'Continuar':'Continue',exact:true}).click()
      const category=page.getByLabel(es?'Categoría':'Category',{exact:true})
      const preset=page.getByLabel(es?'Selección habitual':'Usual selection',{exact:true})
      await category.selectOption('metal')
      await preset.selectOption('usual')
      assert.equal(await category.inputValue(),'')
      assert.equal(await category.locator('option[value="metal"]').count(),0)
      assert.equal(await page.getByRole('button',{name:es?'Actualizar catálogo':'Refresh catalog',exact:true}).count(),1)
      await preset.selectOption('')
      await category.selectOption(posters?'posters':'framed')
      if(!posters)await page.locator('#native-paper').selectOption('PaperType:200-gsm-80lb-uncoated')
      const title=posters?(es?'Póster 200 g/m² sin recubrimiento':'200 gsm uncoated poster'):(es?'Póster enmarcado':'Framed poster')
      const presentation=page.getByRole('article').filter({has:page.getByRole('heading',{name:title,exact:true})})
      await presentation.getByRole('heading',{name:title,exact:true}).waitFor()
      assert.equal(requests.filter(row=>['nativeMatrixPage','nativeMatrixSnapshot'].includes(row.operation)).length,0)
      await presentation.getByRole('button',{name:es?'Configurar presentación':'Configure presentation',exact:true}).click()
      await page.getByRole('alert').filter({hasText:'invalid_provider_response'}).waitFor()
      await page.getByText(es?/Resultados parciales/:/Partial results/).waitFor()
      assert.ok(await page.locator('input[id^="matrix-choice-list-"]').first().isDisabled())
      assert.ok(await page.locator('select[id^="matrix-filter-"]').first().isEnabled())
      assert.equal(candidates.length,0,'Incomplete discovery creates no selected candidates or products')
      await page.getByRole('button',{name:/^(Reintentar|Retry)/}).click()
      assert.equal(await page.getByLabel(es?'Categoría':'Category',{exact:true}).count(),0)
      await page.getByText(es?'Configuraciones completas para esta presentación y destino.':'Complete configurations for this presentation and destination.',{exact:false}).waitFor()
      const scopeId=posters?'jbu:poster:200gsm-uncoated':'jbu:framed_print:framed-posters'
      const offsets=requests.filter(row=>row.operation==='nativeMatrixPage' && row.input.presentationId===scopeId).map(row=>row.input.offset)
      assert.deepEqual(offsets,posters?[0,2,2,3]:[0,2,2])
      assert.equal(await page.getByRole('button',{name:/^(Next|Previous|Siguiente|Anterior)$/}).count(),0)
      assert.equal(await page.locator('select[id*=State],select[id*=ProductStatus],select[id*=PaperFormat],select[id*=Unified]').count(),0)
      assert.equal(await page.getByRole('checkbox',{name:/Landscape|Horizontal/}).count(),0,
        'A portrait artwork must exclude the landscape A3 even if it exists in the supplier matrix')
      const beforeSelection=requests.length
      const keyboardChoice=page.getByRole('checkbox').first()
      const countHeading=page.getByRole('heading',{name:es?/^Selección de esta sesión/:/^Session selection/})
      const expectCount=async n=>assert.match(await countHeading.textContent(),new RegExp('· '+n+'$'))
      const selectAll=page.getByRole('button',{name:es?'Seleccionar todas las combinaciones válidas':'Select all valid combinations',exact:true})
      await keyboardChoice.press('Space')
      await expectCount(1)
      await keyboardChoice.press('Space')
      await expectCount(0)
      const firstRow=page.getByRole('button',{name:es?'Seleccionar fila':'Select row',exact:true}).first()
      if(await firstRow.isVisible()) {
        await firstRow.click()
        assert.notEqual(await countHeading.textContent(),es?'Selección de esta sesión · 0':'Session selection · 0')
        await page.getByRole('button',{name:es?'Limpiar selección de esta presentación':'Clear presentation selection',exact:true}).click()
        await expectCount(0)
      }
      await selectAll.click()
      await expectCount(count)
      await keyboardChoice.press('Space')
      await expectCount(count-1)
      await keyboardChoice.press('Space')
      await expectCount(count)
      await page.getByRole('button',{name:es?'Limpiar selección de esta presentación':'Clear presentation selection',exact:true}).click()
      await expectCount(0)
      await selectAll.click()
      await expectCount(count)
      assert.equal(requests.length,beforeSelection,'Changing selection must not send requests or trigger quotes')
      assert.equal(candidates.length,0,'Supplier candidates are persisted only when needed')
      if(!posters) {
        await page.getByLabel(es?'Columnas':'Columns',{exact:true}).selectOption('')
        await page.getByLabel(es?'Color del marco':'Frame color',{exact:true}).selectOption('black')
        await expectCount(count)
        assert.equal(requests.length,beforeSelection,'Filtering must retain selection without sending requests')
        await page.getByLabel(es?'Color del marco':'Frame color',{exact:true}).selectOption('')
        await page.getByLabel(es?'Columnas':'Columns',{exact:true}).selectOption('frame_color')
      } else {
        omitLast=true
        await page.getByRole('button',{name:es?'Actualizar configuraciones':'Refresh configurations',exact:true}).click()
        await page.getByText(es?'Requiere verificar: configuración cambiada o no disponible.':'Review required: configuration changed or unavailable.',{exact:false}).first().waitFor()
        assert.equal(await page.getByRole('button',{name:es?'Continuar':'Continue',exact:true}).isDisabled(),true)
        await expectCount(count)
        omitLast=false
        await page.getByRole('button',{name:es?'Actualizar configuraciones':'Refresh configurations',exact:true}).click()
        await page.getByText(es?'Requiere verificar: configuración cambiada o no disponible.':'Review required: configuration changed or unavailable.',{exact:false}).first().waitFor({state:'hidden'})
      }
      await page.getByRole('button',{name:es?'Inspeccionar':'Inspect',exact:true}).first().click()
      await page.getByRole('button',{name:es?'Consultar costo de fabricación':'Request manufacturing cost',exact:true}).click()
      await page.getByText(es?'Solo fabricación; envío e impuestos pendientes.':'Manufacturing only; shipping and tax pending.',{exact:false}).waitFor()
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      if(process.env.JBU_VISUAL_DIR){await fs.mkdir(process.env.JBU_VISUAL_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.JBU_VISUAL_DIR,`matrix-${mode}-${width}-${lang}.png`),fullPage:true})}
      const next=page.getByRole('button',{name:es?'Continuar':'Continue',exact:true})
      await next.click()
      await page.getByRole('heading',{name:es?'Mockups e imágenes comerciales':'Mockups and commercial images',exact:true}).waitFor()
      const mockups=page.getByRole('img',{name:'Industrial Pulse',exact:true})
      await mockups.first().waitFor({state:'visible'})
      await page.waitForFunction(url=>[...document.querySelectorAll('img[alt="Industrial Pulse"]')].some(img=>
        img.getAttribute('src')===url && img.naturalWidth>0 && img.getBoundingClientRect().height>0),image)
      await next.click()
      if(!posters){
        await page.locator('#wall-price-book').selectOption(book)
        await page.getByRole('button',{name:es?'Consultar costos por país':'Get costs by country'}).click()
        const rows=page.locator('tr').filter({has:page.locator('[id^="wall-price-"]')})
        await rows.filter({hasText:/120[.,]00/}).first().waitFor()
        await page.getByRole('button',{name:es?'Menor costo con envío primero':'Lowest cost including shipping first'}).click()
        assert.match(await rows.first().locator('td').nth(3).innerText(),/120[.,]00/)
        assert.match(await rows.first().locator('td').nth(4).innerText(),/200[.,]00/)
        assert.equal(await rows.last().locator('td').nth(3).innerText(),'—')
        assert.equal(await rows.first().locator('input').inputValue(),'')
      }
      await next.click()
      await page.getByRole('button',{name:es?'Crear borrador de producto':'Create product draft',exact:true}).click()
      await page.getByRole('heading',{name:es?'Borradores guardados':'Drafts saved',exact:true}).waitFor()
      assert.equal(candidates.length,2,'Two supplier variants are reused for four exact source selections')
      const selectedSources=requests.filter(row=>row.operation==='pinStudioVariants').flatMap(row=>row.input.rows)
      if(!posters)assert.ok(selectedSources.every(row=>row.selection?.PaperType==='200-gsm-80lb-uncoated'))
      assert.equal(new Set(selectedSources.map(row=>row.artworkPrintId)).size,count,'Every border has its own selected source ID')
      assert.ok(selectedSources.every(row=>!('jbu_border' in row.configuration)),'Included borders are never fabricated supplier options')
      await page.getByRole('button',{name:es?'Autorizar y publicar':'Approve and publish',exact:true}).waitFor()
      const handoff=await page.getByRole('link',{name:es?'Abrir producto':'Open product',exact:true}).getAttribute('href')
      assert.equal(handoff,'/admin/products?id='+product)
      const productUrl=new URL(handoff,page.url())
      productUrl.searchParams.set('lang',lang)
      productUrl.searchParams.set('theme',theme)
      await page.goto(productUrl.href)
      await page.getByRole('heading',{name:es?'Resumen comercial':'Commercial overview',exact:true}).waitFor()

      assert.ok(await page.getByText(es?'Mockup de JBU asociado como imagen comercial principal. No necesitas subir otra imagen.':'JBU mockup assigned as the primary commercial image. No additional upload is required.',{exact:true}).count())
      assert.equal(await page.getByText(es?'Sube y verifica una imagen comercial principal.':'Upload and verify a primary commercial image.',{exact:true}).count(),0)
      assert.equal(savedInput.products.length,1)
      assert.equal(savedInput.products[0].variants.length,count)
      assert.ok(savedInput.products[0].variants.every(row=>row.artworkPrintId),'Drafts preserve the selected Artwork Print IDs without master revisions')
      assert.ok(await page.getByRole('link',{name:es?'Abrir Artwork Print y cargar maestro':'Open Artwork Print and upload master',exact:true}).count())
      assert.equal(await page.getByRole('heading',{name:es?'Vincular obra':'Link artwork',exact:true}).count(),0)
      assert.equal(await page.getByLabel(es?'ID de candidato de Product Studio':'Product Studio candidate ID',{exact:true}).count(),0)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      assert.equal(requests.some(row=>/supplierSync|studioDiscover|studioVariants|submitFulfillment/.test(row.operation)),false)
      await page.getByText(es?'Editar variantes, precios y aprobaciones':'Edit variants, prices and approvals',{exact:true}).click()
      await page.getByRole('button',{name:es?'Aprobar precio':'Approve price',exact:true}).click()
      await page.getByRole('button',{name:es?'Activar lista':'Activate book',exact:true}).click()
      await page.getByRole('button',{name:es?'Enviar a revisión':'Submit for review',exact:true}).click()
      await page.getByRole('button',{name:es?'Aprobar producto':'Approve product',exact:true}).click()
      await page.getByRole('button',{name:es?'Publicar variante':'Publish variant',exact:true}).first().waitFor()
      assert.deepEqual(dialogs,[],'Commercial approvals must not open blocking browser dialogs')
      assert.deepEqual(requests.filter(row=>['approvePrice','activateBook','reviewProduct','transitionPublication'].includes(row.operation)).map(row=>row.operation),['approvePrice','activateBook','reviewProduct','transitionPublication'])
      assert.ok(requests.filter(row=>['approvePrice','activateBook','reviewProduct','transitionPublication'].includes(row.operation)).every(row=>row.input.confirm===true))
      assert.deepEqual(errors,[])
      if(process.env.JBU_VISUAL_DIR)await page.screenshot({path:path.join(process.env.JBU_VISUAL_DIR,`product-${mode}-${width}-${lang}.png`),fullPage:true})
      await page.close();console.log(`PASS complete matrix, multi-variant draft and Admin handoff ${mode} ${width}px ${lang}`)
    }
  } finally {await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(output,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1})

