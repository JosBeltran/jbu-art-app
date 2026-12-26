// Display order determines positions only. Edges always follow a published parent.
export function evolutionMap(rows, columns) {
  const width=columns*158+40
  const height=Math.ceil(rows.length/columns)*164+24
  // Place each connected branch together. Navigation and numbering stay curated.
  const children=new Map()
  for(const row of rows){
    if(!children.has(row.version_parent_id))children.set(row.version_parent_id,[])
    children.get(row.version_parent_id).push(row)
  }
  const slots=new Map()
  const final=rows.find(row=>!row.is_historical_version)
  const stack=[...(children.get(final?.id)||[])].reverse()
  while(stack.length){
    const row=stack.pop()
    if(slots.has(row.id) || row===final)continue
    slots.set(row.id,slots.size)
    stack.push(...[...(children.get(row.id)||[])].reverse())
  }
  for(const row of rows)if(!slots.has(row.id))slots.set(row.id,slots.size)
  const nodes=rows.map(row=>{
    const i=slots.get(row.id)
    const line=Math.floor(i/columns)
    const column=line%2 ? columns-1-i%columns : i%columns
    return {row,x:99+158*column,y:94+164*line}
  })
  const byId=new Map(nodes.map(node=>[node.row.id,node]))
  const paths=[]
  for(const {row,x,y} of nodes){
    const parent=byId.get(row.version_parent_id)
    if(!parent || parent.row.id===row.id) continue
    const {x:a,y:b}=parent
    const adjacent=Math.abs(x-a)+Math.abs(y-b)<=164
    const gutter= x<a ? 10 : width-10
    if(y===b && !adjacent){
      paths.push('M'+x+' '+y+' V'+(y-79)+' H'+a+' V'+b)
      continue
    }
    paths.push(adjacent ? 'M'+x+' '+y+' L'+a+' '+b :
      'M'+x+' '+y+' v76 H'+(Math.abs(y-b)===164 ? a : gutter)+' V'+(b-76)+' H'+a+' V'+b)
  }
  return {width,height,nodes,paths}
}
