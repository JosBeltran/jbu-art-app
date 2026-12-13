// Feed a JSON array exported from wall-art-groups.sql via stdin. No DB client or writes.
import {readFileSync} from 'node:fs'
const records=JSON.parse(readFileSync(0,'utf8'))
const groups=Map.groupBy(records,row=>row.grp)
function classify(rows){
  const differs=key=>new Set(rows.map(r=>JSON.stringify(r[key]))).size>1
  if(rows.some(r=>r.links?.includes('order')))return 'historical'
  const physical=['art','print','size_code','border_unit','border_value','frame','profile','color','paper',
    'orientation','catalog','media','mockup','production_asset_id','revisions','edition_type']
  if(physical.some(differs))return 'configuration_conflict'
  if(rows.some(r=>r.uid.startsWith('flyers')||!r.allowed_countries?.length))return 'manual'
  const markets=rows.flatMap(r=>r.allowed_countries)
  if(new Set(markets).size===markets.length)return 'complementary_market'
  if(rows.some(r=>r.links))return 'manual'
  const commercial=['allowed_countries','rates','status','parent','supplier_countries','validation_status','enabled','is_active']
  const approved=r=>r.rates?.some(([, , ,status,book,approval])=>status==='active' && book==='active' && approval)
  if(!commercial.some(differs) && rows.every(r=>r.status==='active' && r.parent==='published' && r.is_active && approved(r)))return 'duplicate_configuration'
  // Different prices alone do not establish a legitimate edition.
  return 'manual'
}
for(const [group,rows] of groups){
  if(rows.length<2 || new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Invalid group '+group)
  console.log(JSON.stringify({group,classification:classify(rows),variants:rows.map(r=>r.id)}))
}
