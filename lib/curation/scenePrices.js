// Screen-space labels stay horizontal even when the wall is projected in perspective.
export function layoutScenePrices(items,[width,height]){
  const labels=[]
  const line=22, gap=4
  for(const {id,projection,text,title} of items){
    if(!projection?.corners || !text)continue
    const [,,right,left]=projection.corners
    const x=(left[0]+right[0])*width/2
    const y=Math.max(left[1],right[1])*height
    if(x<0 || x>width || y<0 || y>height+1)continue
    const half=Math.min(width/2,Math.ceil(text.length*3.7)+9)
    const center=Math.max(half,Math.min(width-half,x))
    const bottom=Math.max(0,height-line-2)
    const anchor=Math.min(bottom,y+6)
    const fits=top=>top>=0 && top<=bottom && !labels.some(other=>
      Math.abs(other.center-center)<other.half+half+gap && Math.abs(other.top-top)<line+gap)
    let top=anchor
    for(let step=1;!fits(top) && step<=labels.length;step++){
      const offset=step*(line+gap)
      top=fits(anchor+offset)?anchor+offset:anchor-offset
    }
    labels.push({id,text,title,center,top:fits(top)?top:anchor,half})
  }
  return labels
}
