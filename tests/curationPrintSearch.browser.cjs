/* eslint-disable @typescript-eslint/no-require-imports -- Optional standalone browser runner. */
/* Real WallSpace, Carbon controls and image components; only IO boundaries are mocked. */
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http')
const {build}=require(process.env.ESBUILD_MODULE || 'esbuild')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const root=path.resolve(__dirname,'..')
;(async()=>{
 const dir=await fs.mkdtemp('/tmp/jbu-curation-')
 const mocks={
 'next/dynamic':"import WallSpace from '@/components/prints/space/WallSpace'; export default load=>String(load).includes('WallSpace') ? WallSpace : ()=>null",
 'next/link':"export default function Link(props){return <a {...props} /> }",
 '@/components/market/MarketProvider':"export const useMarket=()=>({country:location.pathname.endsWith('/template')?'MX':null})",
 '@/components/shipping/ShippingProvider':"export const useShipping=()=>({globalCountries:['MX','US']})",
 'next/navigation':'export const useRouter=()=>({push(path){window.destination=path}})',
 '@/components/I18nProvider':"export const useI18n=()=>({lang:'es',locale:'es-MX',t:es=>es});export const I18nLanguageOverride=({children})=>children",
 '@/components/CurrencyProvider':"export const useCurrency=()=>({chargeCurrency:'MXN'})",
 '@/context/CartContext':'export const useCart=()=>({addFineArtPrints(){}})',
 '@/lib/supabaseClient':'export const supabase={auth:{getUser:async()=>({data:{user:null}})},rpc:async()=>({data:false,error:null})}',
 }
 const entry=`import {createRoot} from 'react-dom/client';import WallSpace from './components/prints/space/WallSpace';import CurationEntry from './app/curation/CurationEntry';
 const scene={id:'wall',targets:[{}],url:'/wall.svg',width:1200,height:800,placement:{corners:[[0,0],[1,0],[1,1],[0,1]],center:[.5,.5],widthCm:150,heightCm:100}};
 const first={id:'a',artworkId:'a',artworkTitle:'Pieza',productId:'product',countries:[],gallery:[{primary:true,illustration:true,url:'/art.svg'}],productFamily:'fine_art_print',size:'40x50',attributes:[{code:'paper',value:'cotton'}],previewGeometry:{widthMm:400,heightMm:500,borderMm:0}};
 const companion={...first,id:'b',artworkId:'b',artworkTitle:'Segundo print',previewGeometry:{widthMm:150,heightMm:200,borderMm:0}};
 const later={...companion,id:'c',artworkId:'c',artworkTitle:'Tercer print'};
 const purchasable={...companion,countries:['MX'],priceBooks:[{id:'book',status:'active',country:'MX',currency:'MXN',channel:'storefront'}],
   entries:[{id:'entry',price_book_id:'book',product_variant_id:'b',status:'active',amount_minor:100000}]};
 const alternative={...purchasable,id:'b-large',size:'50x70',previewGeometry:{widthMm:500,heightMm:700,borderMm:0},
   entries:purchasable.entries.map(row=>({...row,product_variant_id:'b-large',amount_minor:150000}))};
 const us={...purchasable,id:'b-us',countries:['US'],priceBooks:[{id:'us',status:'active',country:'US',currency:'USD',channel:'storefront'}],
   entries:[{id:'entry-us',price_book_id:'us',product_variant_id:'b-us',status:'active',amount_minor:3250}]};
 const shared=location.pathname==='/curation/template';
 const standalone=location.pathname==='/curation';
 const template={templateId:'template',isTemplate:true,partial:false,variants:[purchasable,alternative,us],artworks:[],roomScenes:{scenes:[scene]},
   saved:{name:'Curaduría publicada',composition:{viewMode:'room',country:'US',items:[
     {artworkId:'b',variantId:'b-us',center:[.4,.5],geometry:purchasable.previewGeometry},
     {artworkId:'b',variantId:'b-large',center:[.65,.5],geometry:alternative.previewGeometry},
   ]}}};
 window.searches=[];
 window.fetch=async url=>{
   const query=new URL(url,location.href).searchParams;
   window.searches.push(query.toString());
   if(query.has('artworks'))return {ok:true,json:async()=>({variants:[purchasable,alternative,us]})};
   if(query.has('offset')) {
     const firstPage=query.get('offset')==='0';
     return {ok:true,json:async()=>({related:[firstPage?(standalone?[purchasable,alternative]:[companion]):[later]],scenes:[],nextOffset:firstPage?1:null})};
   }
   return {ok:true,json:async()=>({referenceScenes:[],artworkPrintFormats:{}})};
 };
 createRoot(document.getElementById('root')).render(shared?<CurationEntry template={template}/>:standalone?<CurationEntry/>:<WallSpace initial={{variant:first}} variants={[first]} roomScenes={{scenes:[scene]}} country="MX" onClose={()=>{}}/>);`
 await build({external:['/images/*'],stdin:{contents:entry,resolveDir:root,loader:'jsx'},bundle:true,outfile:path.join(dir,'bundle.js'),jsx:'automatic',alias:{'@':root},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined)
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'jsx',resolveDir:root}))
 }}]})
 const carbon=await fs.readFile(path.join(root,'node_modules/@carbon/styles/css/styles.css'),'utf8')
 const server=http.createServer(async(req,res)=>{
 if(req.url.endsWith('.svg')){res.setHeader('Content-Type','image/svg+xml');return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="purple"/></svg>')}
 if(req.url==='/' || req.url==='/curation' || req.url==='/curation/template'){res.setHeader('Content-Type','text/html');return res.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${carbon}</style><link rel="stylesheet" href="/bundle.css"><div id="root"></div><script src="/bundle.js"></script>`)}
 if(req.url==='/bundle.js' || req.url==='/bundle.css'){
   res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/css')
   return res.end(await fs.readFile(path.join(dir,req.url.slice(1))))
 }
 res.writeHead(404).end()
 });await new Promise(r=>server.listen(0,'127.0.0.1',r))
 let browser
 try {
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']})
 {
   for(const width of [390,1440]){
   const shared=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   shared.setDefaultTimeout(4000)
   await shared.goto('http://127.0.0.1:'+server.address().port+'/curation/template')
   const labels=shared.locator('[data-piece-price]')
   const prices=shared.getByRole('button',{name:'Precios',exact:true})
   await labels.nth(1).waitFor()
   assert.deepEqual(await labels.allTextContents(),["Segundo print · $1,000.00","Segundo print · $1,500.00"])
   assert.equal(await labels.count(),2)
   assert.equal(await labels.first().evaluate(el=>getComputedStyle(el).pointerEvents),'none')
   await prices.click()
   assert.equal(await prices.getAttribute('aria-pressed'),'false')
   assert.equal(await labels.count(),0)
   await prices.click()
   await labels.nth(1).waitFor()
   await shared.getByText('México · MXN',{exact:true}).click()
   await shared.getByLabel('País de entrega',{exact:true}).selectOption('US')
   await labels.filter({hasText:'32.50'}).waitFor()
   await labels.filter({hasText:'No disponible'}).waitFor()
   await shared.close()
   }
   console.log('PASS: scene prices on mobile and desktop')
   if(process.env.SCENE_PRICES_ONLY) return
 }
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 page.setDefaultTimeout(5000)
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
 await page.goto('http://127.0.0.1:'+server.address().port)
 const browse=page.getByRole('button',{name:'Más láminas',exact:true})
 await browse.waitFor()
 assert.deepEqual(await page.evaluate(()=>searches.filter(query=>new URLSearchParams(query).has('offset'))),[],
   'opening Curaduría must not fetch the catalog before browsing')
 await browse.press('Enter')
 await page.getByText('Segundo print',{exact:true}).waitFor()
 await page.getByRole('button',{name:'Ver más láminas',exact:true}).press('Enter')
 await page.getByText('Tercer print',{exact:true}).waitFor()
 await page.getByRole('button',{name:'Agregar al muro',exact:true}).last().press('Enter')
 await page.getByRole('button',{name:'Listo',exact:true}).press('Enter')
 await page.getByRole('button',{name:'Tercer print',exact:true}).waitFor()
 await browse.press('Enter')
 await page.getByText('Segundo print',{exact:true}).waitFor()
 await page.getByText('Tercer print',{exact:true}).waitFor()
 const catalog=await page.evaluate(()=>searches.map(q=>new URLSearchParams(q)).filter(p=>p.has('offset')).map(p=>p.get('offset')))
 assert.deepEqual(catalog,['0','1'])
 assert.deepEqual(errors,[])
 console.log('PASS: added a print and returned to both loaded pages without another catalog request')
 for(const isMobile of [true,false]){
   const direct=await browser.newPage({viewport:isMobile?{width:390,height:844}:{width:1440,height:900},isMobile,hasTouch:isMobile})
   direct.setDefaultTimeout(5000)
   direct.on('pageerror',e=>errors.push(e.message))
   await direct.goto('http://127.0.0.1:'+server.address().port+'/curation')
   await direct.getByText('Segundo print',{exact:true}).waitFor()
   const buy=direct.getByRole('button',{name:'Comprar',exact:true})
   assert.equal(await buy.isDisabled(),true)
   assert.equal(await direct.getByRole('button',{name:'Pieza',exact:true}).count(),0)
   const params=await direct.evaluate(()=>searches.find(q=>new URLSearchParams(q).has('offset')))
   assert.ok(params && !new URLSearchParams(params).has('artwork'),'empty composition browses without a seed artwork')
   await direct.getByRole('button',{name:'Agregar al muro',exact:true}).press('Enter')
   await direct.getByRole('button',{name:'Listo',exact:true}).press('Enter')
   await direct.getByRole('button',{name:'Segundo print',exact:true}).waitFor()
   await direct.getByLabel('Tamaño',{exact:true}).selectOption('50x70')
   await direct.getByRole('tab',{name:'Selección',exact:true}).press('Enter')
   const deliveryCountry=direct.getByLabel('País de entrega',{exact:true})
   const language=direct.getByLabel('Idioma',{exact:true})
   assert.equal(await deliveryCountry.isVisible(),false)
   assert.equal(await language.count(),0)
   await direct.getByRole('button',{name:'Cerrar',exact:true}).click()
   await language.waitFor()
   await direct.getByLabel('Nombre del espacio',{exact:true}).fill('Prueba de cotización')
   await direct.getByRole('button',{name:'Guardar y cerrar',exact:true}).click()
   await direct.getByText('Tu copia se guardó en este dispositivo.',{exact:true}).waitFor()
   const snapshot=await direct.evaluate(()=>JSON.parse(localStorage.getItem('jbu_curate_copy:standalone')).composition)
   assert.deepEqual(snapshot.creationMarket,{country:'MX',currency:'MXN'})
   assert.equal(snapshot.originalPricingSnapshot.totalMinor,150000)
   assert.equal(snapshot.pricingSnapshot.items[0].amountMinor,150000)
   assert.equal(snapshot.items[0].variantId,'b-large')
   await direct.getByRole('button',{name:'Seguir editando',exact:true}).click()
   assert.equal(await deliveryCountry.isVisible(),false)
   assert.equal(await language.count(),0)
   await buy.click()
   await direct.waitForFunction(()=>window.destination==='/checkout/selection')
   assert.deepEqual(await direct.evaluate(()=>JSON.parse(sessionStorage.getItem('jbu_curated_selection')).lines),
     [{id:'b',variantId:'b-large',quantity:1}])
   assert.deepEqual(errors,[])
   await direct.close()
   const shared=await browser.newPage({viewport:isMobile?{width:390,height:844}:{width:1440,height:900},isMobile,hasTouch:isMobile})
   shared.setDefaultTimeout(5000)
   shared.on('pageerror',e=>errors.push(e.message))
   await shared.goto('http://127.0.0.1:'+server.address().port+'/curation/template')
   const dialog=shared.getByRole('dialog')
   const summary=shared.getByRole('region',{name:'Resumen de la selección'})
   const space=shared.getByRole('tab',{name:'Espacio',exact:true})
   const viewSummary=shared.getByRole('button',{name:'Ver resumen',exact:true})
   await viewSummary.waitFor()
   assert.equal(await space.getAttribute('aria-selected'),'true')
   assert.equal(await summary.count(),0)
   await shared.getByText('Los precios se han actualizado para tu país.',{exact:true}).waitFor()
   await shared.getByText('2 láminas · México',{exact:true}).waitFor()
   await viewSummary.click()
   await summary.getByText('Segundo print',{exact:true}).first().waitFor()
   assert.equal(await dialog.getByRole('button',{name:'Comprar esta selección',exact:true}).isEnabled(),true)
   await shared.getByRole('button',{name:'Volver al espacio',exact:true}).click()
   assert.equal(await space.getAttribute('aria-selected'),'true')
   await shared.getByRole('button',{name:'Cerrar',exact:true}).click()
   await dialog.waitFor({state:'hidden'})
   assert.equal(await shared.getByRole('button',{name:'Editar composición',exact:true}).count(),0)
   assert.equal(await shared.getByRole('link',{name:'Facebook',exact:true}).count(),0)
   await shared.getByRole('button',{name:'Comprar esta selección',exact:true}).click()
   const wallPrint=shared.getByRole('button',{name:'Segundo print',exact:true}).first()
   await wallPrint.waitFor()
   const before=await wallPrint.getAttribute('style')
   await shared.getByText('México · MXN',{exact:true}).click()
   const destination=shared.getByLabel('País de entrega',{exact:true})
   await destination.selectOption('US')
   await destination.selectOption('MX')
   await destination.selectOption('US')
   assert.equal(await destination.inputValue(),'US')
   assert.equal(await shared.evaluate(()=>window.searches.filter(query=>new URLSearchParams(query).has('artworks')).length),0)
   assert.equal(await wallPrint.getAttribute('style'),before)
   await viewSummary.click()
   await summary.getByText('No disponible para este mercado',{exact:true}).waitFor()
   const payment=dialog.getByRole('button',{name:'Comprar esta selección',exact:true})
   assert.equal(await payment.isDisabled(),true)
   await shared.getByRole('checkbox',{name:/Comprar solo los prints disponibles/}).press('Space')
   await shared.getByText('Total de piezas disponibles',{exact:true}).waitFor()
   await payment.click()
   await shared.waitForFunction(()=>window.destination==='/checkout/selection')
   const purchase=await shared.evaluate(()=>JSON.parse(sessionStorage.getItem('jbu_curated_selection')))
   assert.deepEqual(purchase.lines,[{id:'b',variantId:'b-us',quantity:1}])
   assert.equal(purchase.country,'US')
   assert.equal(purchase.currency,'USD')
   assert.deepEqual(purchase.expectedAmounts,{'b-us':3250})
   assert.deepEqual(errors,[])
   await shared.close()
 }
 console.log('PASS: empty Curaduría to the existing checkout on mobile and desktop')
 }finally{await browser?.close();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
