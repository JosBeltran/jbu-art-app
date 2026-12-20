import {availableStyle} from '../lib/curation/marketSession.js'
import {PGlite} from '@electric-sql/pglite'
import {wallPrintSpecification,resolveWallPrintSpecification} from '../lib/productCatalog/wallPrintChoices.js'
const db=new PGlite()
await db.exec("create table artwork_prints(artwork_id int,size_code text,orientation text,border_unit text,border_value numeric,is_active boolean);create index by_art on artwork_prints(artwork_id); insert into artwork_prints select i%300,'A2','portrait','percent',5,true from generate_series(1,8500) i; analyze;")
const make=(id,size)=>({id,styleKey:size,artworkId:'a',size,productFamily:'poster',attributes:[{code:'paper',value:'cotton'}],previewGeometry:{widthMm:420,heightMm:594,borderMm:0},presentationBorder:{unit:'percent',value:5},countries:['MX'],priceBooks:[{id:'b',country:'MX',currency:'MXN',status:'active',channel:'storefront'}],entries:[{product_variant_id:id,price_book_id:'b',status:'active',amount_minor:5900}]})
const source=make('s','A2'),target=wallPrintSpecification(source)
const rows=[]
for(const n of [1,2,4,5,10,20])for(const mode of ['existing','mixed','missing']){
 const options=Array.from({length:n-1},(_,i)=>Array.from({length:80},(_,j)=>make(j,j===0&&(mode==='existing'||mode==='mixed'&&i%2===0)?'A2':'A3')))
 const times=[]
 let bytes=0,queries=0
 for(let i=0;i<21;i++){
 const t=performance.now()
 const resolve=(opts,formats)=>resolveWallPrintSpecification(opts,opts[1],target,source.previewGeometry,formats,'MX','MXN')
 if(process.argv.includes('--client')){
   options.forEach(o=>availableStyle(source,o,'MX','MXN'))
   times.push(+(performance.now()-t).toFixed(3))
   continue
 }
 const ids=options.flatMap((o,k)=>resolve(o,null).variant?[]:[k])
 const data=ids.length?(await db.query('select * from artwork_prints where is_active and artwork_id=any($1::int[])',[ids])).rows:[]
 bytes=Buffer.byteLength(JSON.stringify(data));queries=Number(ids.length>0)
 options.forEach((o,k)=>resolve(o,data.filter(d=>d.artwork_id===k)))
 times.push(+(performance.now()-t).toFixed(3))
 }
 const cold=times.shift();times.sort((a,b)=>a-b)
 rows.push({n,mode,cold,p50:times[9],p95:times[18],bytes,queries,rss:process.memoryUsage().rss})
}
console.log(JSON.stringify(rows));await db.close()