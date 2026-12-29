// Model XY in millimetres. Use the same rotated footprints and sampled
// clearances as the passage overlay, with the current open doors and drawers.
export function walkField({width,height,cols,rows,cells}) {
  const dx=width/cols,dy=height/rows
  function free(x,y){
    return x>=0&&y>=0&&x<width&&y<height&&cells[Math.floor(y/dy)*cols+Math.floor(x/dx)]===2
  }
  function nearest(x,y){
    if(free(x,y))return {x,y}
    let best=null,dist=Infinity
    for(let index=0;index<cells.length;index++){
      if(cells[index]!==2)continue
      const a=(index%cols+.5)*dx,b=(Math.floor(index/cols)+.5)*dy
      const d=(x-a)**2+(y-b)**2
      if(d<dist){dist=d;best={x:a,y:b}}
    }
    return best
  }
  // Test each axis separately to slide along an obstacle. Never skip a
  // sample or cut diagonally between two occupied cells, even at low fps.
  function move({x,y},vx,vy){
    const n=Math.max(1,Math.ceil(Math.max(Math.abs(vx)/dx,Math.abs(vy)/dy)*2))
    for(let i=0;i<n;i++){
      if(free(x+vx/n,y))x+=vx/n
      if(free(x,y+vy/n))y+=vy/n
    }
    return {x,y}
  }
  return {free,nearest,move}
}

const $=id=>document.getElementById(id)
const keys={KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',KeyA:'left',ArrowLeft:'left',
  KeyD:'right',ArrowRight:'right',KeyQ:'turnLeft',KeyE:'turnRight'}

function floorImage({cols,rows,cells}){
  const canvas=document.createElement('canvas')
  canvas.width=cols
  canvas.height=rows
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(cols,rows)
  const palette=[[207,212,202,255],[240,240,232,255],[143,204,184,255]]
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)
    image.data.set(palette[cells[y*cols+x]],((rows-1-y)*cols+x)*4)
  ctx.putImageData(image,0,0)
  return canvas.toDataURL()
}

// The camera and navigation grid belong only to this visit. No layout edits.
export function roaming(draw,exit,notify) {
  let camera,field,grid,frame,last
  const pressed=new Map()
  const map=$('roamMap'),arrow=$('bearing'),eyes=$('eyeLevel'),pad=$('padMove')
  const buttons=[...pad.querySelectorAll('button')]
  const down=action=>Array.from(pressed.values()).includes(action)
  function paint(){
    if(!camera)return
    arrow.style.left=100*camera.position.x/grid.width+'%'
    arrow.style.top=100*(1+camera.position.z/grid.height)+'%'
    arrow.style.transform='translate(-50%,-50%) rotate('+-camera.rotation.y+'rad)'
  }
  function place({x,y}){
    camera.position.set(x,Number(eyes.value),-y)
    paint()
    draw()
  }
  function start(view,cells){
    grid=cells
    field=walkField(grid)
    const point=field.nearest(view.position.x,-view.position.z)
    if(!point)return false
    camera=view
    camera.rotation.reorder('YXZ')
    if(!field.free(camera.position.x,-camera.position.z))notify('起点被挡，已移到附近空地')
    map.querySelector('img').src=floorImage(grid)
    map.style.aspectRatio=grid.width+'/'+grid.height
    place(point)
    return true
  }
  function move(seconds){
    if(!camera)return
    const turn=Number(down('turnLeft'))-Number(down('turnRight'))
    camera.rotation.y+=turn*seconds*1.55
    const a=camera.rotation.y
    const forward=Number(down('up'))-Number(down('down'))
    const side=Number(down('right'))-Number(down('left'))
    const step=seconds*1050/Math.max(1,Math.hypot(forward,side))
    const vx=(side*Math.cos(a)-forward*Math.sin(a))*step
    const vy=(forward*Math.cos(a)+side*Math.sin(a))*step
    const here={x:camera.position.x,y:-camera.position.z}
    const next=field.move(here,vx,vy)
    const blocked=Math.hypot(next.x-here.x,next.y-here.y)<Math.hypot(vx,vy)*.2
    $('blocked').hidden=!blocked
    if(turn||next.x!==here.x||next.y!==here.y)place(next)
  }
  function tick(now){
    if(!pressed.size)return
    move(Math.min(.08,Math.max(0,(now-last)/1000)))
    last=now
    frame=requestAnimationFrame(tick)
  }
  function feedback(){
    for(const b of buttons)b.classList.toggle('active',down(b.dataset.move))
    if(!pressed.size){
      cancelAnimationFrame(frame)
      $('blocked').hidden=true
      if(camera)draw()
    }
  }
  function press(id,key){
    if(!camera||pressed.has(id))return
    pressed.set(id,key)
    feedback()
    if(pressed.size===1){
      last=performance.now()
      move(.035)
      frame=requestAnimationFrame(tick)
    }
  }
  function stop(){
    pressed.clear()
    feedback()
  }
  function release(id){
    if(pressed.delete(id))feedback()
  }
  for(const b of buttons){
    b.onpointerdown=ev=>{
      if(ev.button!==0)return
      ev.preventDefault()
      b.setPointerCapture(ev.pointerId)
      press(ev.pointerId,b.dataset.move)
    }
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=ev=>release(ev.pointerId)
    b.onclick=ev=>{
      if(!ev.detail){press('tap',b.dataset.move);release('tap')}
    }
  }
  document.addEventListener('keydown',ev=>{
    if(!camera||ev.ctrlKey||ev.metaKey||ev.altKey)return
    if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();exit();return}
    if(!keys[ev.code]||['SELECT','INPUT'].includes(ev.target.tagName))return
    ev.preventDefault()
    press(ev.code,keys[ev.code])
  })
  document.addEventListener('keyup',ev=>release(ev.code))
  window.addEventListener('blur',stop)
  document.addEventListener('visibilitychange',stop)
  map.onclick=ev=>{
    if(!camera)return
    const r=map.getBoundingClientRect()
    const x=(ev.clientX-r.left)/r.width*grid.width,y=(r.bottom-ev.clientY)/r.height*grid.height
    if(!field.free(x,y))return notify('请点绿色空地切换站位')
    stop()
    place({x,y})
  }
  eyes.onchange=()=>{
    if(camera){camera.position.y=Number(eyes.value);draw()}
    eyes.blur()
  }
  $('exitRoam').onclick=exit
  return {start,paint,end(){stop();camera=null},moving:()=>pressed.size>0}
}
