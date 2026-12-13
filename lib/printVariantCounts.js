// Count persisted commercial variants once. A product can span multiple prints.
function empty(){
  return {total:0,active:0,ready:0,draft:0,archived:0}
}

export function printVariantCounts(ids,rows){
  const prints=new Map(ids.map(id=>[id,{...empty(),products:new Map()}]))
  const seen=new Set()
  for(const {id,artwork_print_id,products:product,status} of rows){
    const print=prints.get(artwork_print_id)
    if(!print || seen.has(id))continue
    const parent=print.products.get(product.id) || {...empty(),id:product.id,
      titleEs:product.title_es,titleEn:product.title_en,status:product.status}
    const state=product.status==='archived'?'archived':status
    for(const group of [parent,print]){
      group.total++
      group[state]++
    }
    print.products.set(product.id,parent)
    seen.add(id)
  }
  return Object.fromEntries([...prints].map(([id,print])=>[id,{...print,
    products:[...print.products.values()].sort((a,b)=>b.total-a.total || a.titleEs.localeCompare(b.titleEs))}]))
}

export async function readPrintVariantCounts(db,ids){
  const rows=[]
  for(let start=0;;start+=500){
    const {data,error}=await db.from('product_variants')
      .select('id,artwork_print_id,status,products!inner(id,title_es,title_en,status)')
      .in('artwork_print_id',ids).order('id').range(start,start+499)
    if(error)throw error
    rows.push(...data)
    if(data.length<500)break
  }
  return printVariantCounts(ids,rows)
}
