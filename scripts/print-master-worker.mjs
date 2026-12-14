import {setTimeout as sleep} from 'node:timers/promises'
import sharp from 'sharp'
import {serviceClient} from '../lib/certificates/adminAuth.server.js'
import {runCanvasJob} from '../lib/canvasWorker.server.js'
import {runMasterJob} from '../lib/printMasterJobs.server.js'

const db=serviceClient()
const config={supabaseUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,siteUrl:process.env.NEXT_PUBLIC_SITE_URL}
let stopping=false
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{stopping=true})
sharp.concurrency(1)
sharp.cache(false)
console.info('[print-master] Worker ready')
while(!stopping) {
  try {
    // Railway restarts the worker on non-zero exit. Never start another
    // render in a process whose previous native image operation is stuck.
    const watchdog=setTimeout(()=>{
      console.error('[print-master] Worker timeout')
      process.exit(1)
    },11*60_000)
    const worked=await runMasterJob(db,config).then(done=>done || runCanvasJob(db)).finally(()=>clearTimeout(watchdog))
    if(worked) console.info('[print-master] Worker memory',{
      rssMiB:Math.round(process.memoryUsage.rss()/1048576),
      processPeakMiB:Math.round(process.resourceUsage().maxRSS/1024),
    })
    if(!worked) await sleep(5000)
  } catch(error) {
    console.error('[print-master] Queue unavailable',error.code || error.name)
    await sleep(15000)
  }
}
