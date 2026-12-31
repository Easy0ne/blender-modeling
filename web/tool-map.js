// Small independent plan views, in scene millimetres. Never move the 3D
// camera or reuse the live raycaster to pick items inside a modal.
export function planView(canvas,x,y,w,h){
  const ctx=canvas.getContext('2d')
  const scale=1300/Math.max(w,h)
  canvas.width=Math.round(w*scale)
  canvas.height=Math.round(h*scale)
  ctx.setTransform(scale,0,0,-scale,-x*scale,(y+h)*scale)
  ctx.fillStyle='#fffcf5'
  ctx.fillRect(x,y,w,h)
  function floor({width,length,step,entryEnd}){
    if(w>width){
      ctx.clearRect(width,0,w-width,step)
      ctx.clearRect(width,entryEnd,w-width,length-entryEnd)
    }
  }
  function point(e){
    const rect=canvas.getBoundingClientRect()
    return [x+(e.clientX-rect.left)*w/rect.width,y+(rect.bottom-e.clientY)*h/rect.height]
  }
  function boxes(list,color){
    ctx.fillStyle=color
    for(const b of list){
      ctx.save()
      ctx.transform(b.i,b.j,-b.j,b.i,b.x,b.y)
      ctx.fillRect(-b.a,-b.b,2*b.a,2*b.b)
      ctx.restore()
    }
  }
  function background(body){
    if(body.kind==='ceiling')return
    const structural=['wall','fixture'].includes(body.kind)
    boxes(body.boxes.filter(b=>b.z-b.h<1900),structural?'#566d69':'#bac8c0')
  }
  function bodyAt(items,[x,y]){
    const hits=items.filter(item=>item.boxes.some(b=>{
      const u=x-b.x,v=y-b.y
      return Math.abs(u*b.i+v*b.j)<=b.a&&Math.abs(v*b.i-u*b.j)<=b.b
    }))
    return hits.sort((a,b)=>b.bounds.z+b.bounds.h-a.bounds.z-a.bounds.h)[0]
  }
  function distance({axis,nearest,at}){
    const target=[...nearest]
    target[axis]=at
    ctx.strokeStyle='#23497a'
    ctx.lineWidth=5/scale
    ctx.beginPath()
    ctx.moveTo(...nearest)
    ctx.lineTo(...target)
    ctx.stroke()
    ctx.fillStyle='#23497a'
    for(const p of [nearest,target]){
      ctx.beginPath()
      ctx.arc(...p,10/scale,0,Math.PI*2)
      ctx.fill()
    }
  }
  return {floor,boxes,point,bodyAt,background,distance}
}
