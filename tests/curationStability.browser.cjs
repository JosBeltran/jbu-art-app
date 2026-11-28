/* eslint-disable @typescript-eslint/no-require-imports -- Optional standalone browser runner. */
/* Real WallSpace, Carbon controls and image components; only IO boundaries are mocked. */
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http')
const {build}=require('esbuild')
const {execFileSync}=require('node:child_process')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const root=path.resolve(__dirname,'..')
;(async()=>{
 const dir=await fs.mkdtemp('/tmp/jbu-curation-')
 const mocks={
 'next/dynamic':'export default ()=>()=>null',
 'next/navigation':'export const useRouter=()=>({push(){}})',
 '@/components/I18nProvider':"export const useI18n=()=>({locale:'es-MX',t:es=>es})",
 '@/components/CurrencyProvider':"export const useCurrency=()=>({chargeCurrency:'MXN'})",
 '@/context/CartContext':'export const useCart=()=>({addFineArtPrints(){}})',
 '@/lib/supabaseClient':'export const supabase={auth:{getUser:async()=>({data:{user:null}})}}',
 }
 const entry=`import React,{useState} from 'react';import StableSceneImage from './components/prints/StableSceneImage';import{createRoot}from'react-dom/client';import WallSpace from './components/prints/space/WallSpace';
 window.renders=0;window.fetch=async()=>({ok:true,json:async()=>({related:[],scenes:[]})});
 const scene={id:'wall',targets:[{}],url:'/wall.svg',width:1200,height:800,placement:{corners:[[0,0],[1,0],[1,1],[0,1]],center:[.5,.5],widthCm:150,heightCm:100}};
 const variants=[['small',400,500,false],['large',600,750,false],['frame',400,500,true]].map(([id,w,h,framed])=>({id,artworkId:'art',artworkTitle:'Pieza',productId:'product',countries:[],gallery:[{primary:true,illustration:true,url:'/art.svg'}],productFamily:framed?'framed_print':'fine_art_print',size:id==='large'?'60x75':'40x50',frameProfile:framed?{widthMm:20,depthMm:30}:null,attributes:[],previewGeometry:{widthMm:w,heightMm:h,framed,borderMm:0}}));
 const initial={variant:variants[0]};
 function ImageProbe(){const[src,set]=useState('/art.svg');window.swap=set;return <div id="probe" style={{position:'relative',width:100,height:100}}><StableSceneImage src={src} style={{width:100,height:100}}/></div>}
 createRoot(document.getElementById('root')).render(<WallSpace initial={initial} variants={variants} roomScenes={{scenes:[scene]}} country="MX" onClose={()=>{}}/>);createRoot(document.getElementById("probe-root")).render(<ImageProbe/>);`
 await build({stdin:{contents:entry,resolveDir:root,loader:'jsx'},bundle:true,outfile:path.join(dir,'bundle.js'),jsx:'automatic',alias:{'@':root},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined)
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'jsx',resolveDir:root}))
 b.onLoad({filter:/WallSpace.jsx$/},async a=>({contents:(process.env.JBU_BASELINE?execFileSync('git',['show','HEAD:components/prints/space/WallSpace.jsx'],{cwd:root,encoding:'utf8'}):await fs.readFile(a.path,'utf8')).replace('  const {t,locale}=useI18n()', '  window.renders++;\n  const {t,locale}=useI18n()'),loader:'jsx',resolveDir:path.dirname(a.path)}))
 }}]})
 const carbon=await fs.readFile(path.join(root,'node_modules/@carbon/styles/css/styles.css'),'utf8')
 const server=http.createServer(async(req,res)=>{
 if(req.url==='/slow.svg')await new Promise(r=>setTimeout(r,350));
 if(req.url.endsWith('.svg')){res.setHeader('Content-Type','image/svg+xml');return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="purple"/></svg>')}
 if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${carbon}</style><link rel="stylesheet" href="/bundle.css"><div id="root"></div><div id="probe-root"></div><script src="/bundle.js"></script>`)}
 res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/css');res.end(await fs.readFile(path.join(dir,req.url.slice(1))))
 });await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']})
 try{
 const requests=[];const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\.svg$/.test(r.url()))requests.push(r.url())});
 await page.addInitScript(()=>{const Observer=ResizeObserver;window.observers=[];window.ResizeObserver=class extends Observer{constructor(callback){super(callback);observers.push(callback)}}});
 await page.goto('http://127.0.0.1:'+server.address().port);const layer=page.getByRole('button',{name:'Pieza',exact:true});await layer.waitFor({timeout:3000});await page.waitForTimeout(300);
 const stage=page.locator('[class*="stage"]');const box=await stage.boundingBox();await layer.evaluate(el=>{window.pieceNode=el;window.imageNode=el.querySelector('img')});await stage.locator('img').first().evaluate(el=>window.wallNode=el);
 const touch=await page.context().newCDPSession(page);
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.45,y:box.y+box.height*.4}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+box.width*.8662,y:box.y+box.height*.5}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(400);const start=await page.evaluate(()=>renders);await page.waitForTimeout(700);const end=await page.evaluate(()=>renders);
 console.log(JSON.stringify({start,end,warning:await page.getByText(/La pieza no cabe/).count()}));
 if(!process.env.JBU_REPRO){
 assert.ok(end-start<5,'scene must settle after moving both axes');
 assert.equal(await page.getByText(/La pieza no cabe/).count(),0,'rounding must not move a fitting piece outside');
 assert.equal(await layer.evaluate(el=>el===window.pieceNode&&el.querySelector('img')===window.imageNode),true);
 const initialRequests=requests.length;
 const measuredRenders=await page.evaluate(()=>renders);
 for(let i=0;i<4;i++){
   await stage.evaluate(el=>{const r=el.getBoundingClientRect();for(const callback of observers)callback([{contentRect:{width:r.width+.1,height:r.height+.1}}])});
   await page.waitForTimeout(30);
 }
 assert.equal(await page.evaluate(()=>renders),measuredRenders,'subpixel resize jitter must not update state');
 // A larger piece at this position is genuinely outside: keep the warning stable.
 await page.getByLabel('Tamaño',{exact:true}).selectOption('60x75');
 await page.getByText(/La pieza no cabe/).waitFor();
 const before=await page.evaluate(()=>renders);await page.waitForTimeout(400);
 assert.ok(await page.evaluate(()=>renders)-before<3,'limit warning must not feed a render loop');
 await page.getByLabel('Tamaño',{exact:true}).selectOption('40x50');
 assert.equal(await layer.evaluate(el=>el===window.pieceNode&&el.querySelector('img')===window.imageNode),true,'invalid placement must retain image nodes');
 const x=page.locator('.cds--slider-container input[type=number]').first();
 await x.fill('50');await x.press('Tab');
 const frame=page.getByLabel('Marco',{exact:true});await frame.selectOption({index:1});
 const duplicate=page.getByRole('button',{name:'Duplicar print',exact:true});await duplicate.press('Enter');
 await page.waitForTimeout(200);assert.equal(await page.getByRole('button',{name:'Pieza',exact:true}).count(),2);
 await page.getByRole('button',{name:'Guardar espacio',exact:true}).scrollIntoViewIfNeeded();
 await stage.scrollIntoViewIfNeeded();
 assert.equal(await stage.locator('img').first().evaluate(el=>el===window.wallNode),true);
 // Duplicating may request the same cached asset, but existing nodes never reload.
 assert.ok(requests.length<=initialRequests+1,'position/frame/selection must not reload images');
 await page.evaluate(()=>swap('/slow.svg'));await page.waitForTimeout(30);
 assert.equal(await page.locator('#probe img').first().getAttribute('src'),'/art.svg');
 await page.evaluate(()=>swap('/new.svg'));await page.waitForFunction(()=>document.querySelector('#probe img')?.getAttribute('src')==='/new.svg');
 await page.waitForTimeout(400);
 assert.equal(await page.locator('#probe img').count(),1);
 assert.equal(await page.locator('#probe img').getAttribute('src'),'/new.svg','obsolete image load must not replace the current image');
 assert.deepEqual(errors,[]);
 console.log('PASS: mobile boundary, size/frame, duplicate, scroll, stable nodes and stale image loads');
 }

 }finally{await browser.close();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
