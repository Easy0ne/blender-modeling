import {spaceChecker} from './space.js'
import {pointAt,cellAt,findRoute} from './route.js'
import {layoutSchema} from './layout.mjs'

const $=id=>document.getElementById(id)
const asWidth=({result,field})=>result.diameter?
  (result.diameter===field.limit?'≥ ':'≈ ')+result.diameter/10+' cm':'未连通'

// Keep this map independent of the WebGL camera, selection and undo stack.
function paint(canvas,field,result,points,width){
  const {cols,rows,span,blocks,width:w,height:h}=field
  const ctx=canvas.getContext('2d')
  const k=1350/Math.max(w,h)
  canvas.width=Math.round(w*k)
  canvas.height=Math.round(h*k)
  ctx.setTransform(k,0,0,-k,0,h*k)
  const raster=document.createElement('canvas')
  raster.width=cols;raster.height=rows
  const pixels=raster.getContext('2d'),img=pixels.createImageData(cols,rows)
  const green=[195,228,215,255],empty=[250,248,241,255]
  for(let i=0;i<span.length;i++)if(span[i])img.data.set(span[i]>=width?green:empty,i*4)
  pixels.putImageData(img,0,0)
  ctx.drawImage(raster,0,0,w,h)
  for(const b of blocks){
    ctx.save()
    ctx.transform(b.i,b.j,-b.j,b.i,b.x,b.y)
    ctx.fillStyle=b.kind==='bed'?'#bfaaa0':b.kind==='prop'?'#a7b1ab':
      b.kind==='furniture'?'#889e97':'#647a75'
    ctx.beginPath()
    ctx.roundRect(-b.a,-b.b,2*b.a,2*b.b,Math.min(b.a,b.b,45))
    ctx.fill()
    ctx.restore()
  }
  const {index,path,diameter}=result
  const ok=diameter>=width
  const color=ok?'#076551':'#aa461c'
  ctx.lineJoin=ctx.lineCap='round'
  if(path.length){
    ctx.beginPath()
    for(const i of path)ctx.lineTo(...pointAt(field,i))
    ctx.strokeStyle='#ffffffde';ctx.lineWidth=93;ctx.stroke()
    ctx.strokeStyle=color;ctx.lineWidth=54
    if(!ok)ctx.setLineDash([95,100])
    ctx.stroke()
    ctx.setLineDash([])
    if(diameter<field.limit){
      ctx.beginPath()
      ctx.arc(...pointAt(field,index),diameter/2,0,2*Math.PI)
      ctx.strokeStyle='#c67928'
      ctx.fillStyle='#ecab422e'
      ctx.lineWidth=28
      ctx.fill();ctx.stroke()
    }
  }
  points.forEach((p,i)=>{
    const cell=cellAt(field,p)
    if(cell<0)return
    ctx.save()
    ctx.translate(...pointAt(field,cell))
    ctx.scale(1,-1)
    ctx.beginPath()
    ctx.arc(0,0,192,0,2*Math.PI)
    ctx.fillStyle=span[cell]?(i?'#2c495b':'#086556'):'#a44122'
    ctx.strokeStyle='white';ctx.lineWidth=22
    ctx.fill();ctx.stroke()
    ctx.fillStyle='white'
    ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font='bold 225px system-ui'
    ctx.fillText(i?'B':'A',0,4)
    ctx.restore()
  })
}

export function routeDialog(data,{snapshot,initial,bedVisible,trial}){
  const open=$('routes'),presets=data.routes||[]
  if(!presets.length){open.hidden=true;return}
  const modal=$('routeDialog'),picker=$('routePreset'),canvas=$('routePlan')
  const slider=$('routeWidth'),options=$('routeOptions'),apply=$('tryRoute')
  const pins=[$('pickStart'),$('pickEnd')]
  const key=$('data').dataset.key, schema=layoutSchema(data,key)
  const checker=spaceChecker(data)
  const custom=new Option('自选两点','custom')
  custom.disabled=true
  presets.forEach(({name},i)=>picker.add(new Option(name,i)))
  picker.add(custom)
  let variants=[],active=0,pin=0,points
  function pick(i){
    pin=i
    pins.forEach((btn,j)=>btn.setAttribute('aria-pressed',i===j))
  }
  function show(){
    const width=Number(slider.value)*10
    $('routeGoal').textContent=slider.value+' cm'
    const v=variants[active]
    for(const [i,{button,result,issues}] of variants.entries()){
      button.setAttribute('aria-pressed',i===active)
      button.classList.toggle('tight',result.diameter<width||issues.length>0)
    }
    const {field,result,issues}=v
    paint(canvas,field,result,points,width)
    const {diameter,index,reason}=result
    const delta=(diameter-width)/10
    const summary=$('routeResult')
    summary.classList.toggle('tight',delta<0||issues.length>0)
    const conflict=issues[0]
    const status=delta<0?'比目标窄约 '+(-delta)+' cm':
      diameter===field.limit?'达到估算上限':delta===0?'刚好达到目标，请复尺':'比目标宽约 '+delta+' cm'
    summary.textContent=conflict?'有重叠 · '+conflict.names.join(' 与 '):reason||status
    let location=''
    if(index>=0&&diameter<field.limit){
      const mark=index===cellAt(field,points[0])?'起点':index===cellAt(field,points[1])?'终点':'较窄处'
      location=mark+'附近 · '+field.nearby(...pointAt(field,index)).join('、')
    }
    $('routeLocation').textContent=location||reason||'本次仅估算到 120 cm'
    $('routeTip').textContent=v.note
    apply.hidden=!v.canApply
    apply.disabled=!!conflict
    apply.textContent=conflict?'请先消除重叠':'应用到试摆 · 可撤销'
  }
  function calculate(){
    for(const variant of variants){
      variant.result=findRoute(variant.field,...points)
      variant.button.lastChild.textContent=asWidth(variant)
    }
    show()
  }
  function reset(){
    const {start,end}=presets[picker.selectedIndex]
    points=[start,end]
    pick(0)
    calculate()
  }
  picker.onchange=reset
  slider.oninput=show
  pins.forEach((button,i)=>button.onclick=()=>pick(i))
  canvas.onclick=e=>{
    const r=canvas.getBoundingClientRect()
    const field=variants[active].field
    const pos=[(e.clientX-r.left)*field.width/r.width,(r.bottom-e.clientY)*field.height/r.height]
    const cell=cellAt(field,pos)
    if(cell<0)return
    points[pin]=pointAt(field,cell)
    picker.value='custom'
    pick(1-pin)
    calculate()
  }
  apply.onclick=()=>{
    const v=variants[active]
    if(!v.canApply||v.issues.length)return
    modal.close()
    trial(v.rows,v.bed)
  }
  function add(name,rows,bed,note,canApply=false){
    const state=checker.update(rows,bed)
    const button=document.createElement('button')
    const label=document.createElement('span'),amount=document.createElement('b')
    label.textContent=name+(bed&&!name.includes('展开')?' · 展开':'')+(state.issues.length?' · 重叠':'')
    button.append(label,amount)
    options.append(button)
    const index=variants.length
    button.onclick=()=>{active=index;show()}
    variants.push({rows,bed,note,button,canApply,field:state.field(),issues:state.issues})
  }
  open.onclick=()=>{
    const current=snapshot()
    variants=[];active=0;options.replaceChildren()
    add('当前',current,bedVisible(),'选不同摆法查看同一条路线。点击地图设置 A、B，原地被挡时会保留端点。')
    add('原貌',initial,false,'按初始家具位置和关闭状态估算，未改动当前试摆。')
    for(const t of data.routeTrials||[]){
      const moves=new Map(t.moves.map(m=>[m.id,m]))
      const groups=current.map(g=>moves.has(g.id)?{...g,...moves.get(g.id)}:g)
      const rows=schema.read({scene:key,version:schema.version,units:'mm',groups})
      add(t.name,rows,t.bed,t.note+' 保存仅同步摆位。',true)
    }
    slider.value=$('width').value/10
    if(points)calculate()
    else reset()
    modal.showModal()
  }
  modal.onclose=()=>{variants=[];options.replaceChildren()}
}
