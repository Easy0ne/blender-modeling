import {finishStudio} from './finish-studio.js'
import {arrangeDialog} from './arrange-dialog.js'
import {cabinets} from './cabinet.js'
import {routeDialog} from './route-dialog.js'
import {positioning} from './positioning.js'
import {measurements} from './measurements.js'
import baseLights from '../lighting.json'
import sunlight from '../sunlight.json'
import {directions,lightModes,diffuseSun} from './sun.js'
import {details,rowFor} from './details.js'
import {layoutSchema,original,readFinishes} from './layout.mjs'
import {passage} from './passage.js'
import {seatTracker} from './interior.js'
import {viewSettings} from './view-settings.js'
import {roaming} from './roam.js'
import {savedLayouts} from './sync.js'
import {contactShading} from "./ambient.js"
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createIcons,Palette,Box,Armchair,Footprints,SquareDashed,Undo2,Redo2,Layers,BookmarkPlus,
  Plus,Minus,Scan,PanelsTopLeft,PanelTop,Ruler,X,RotateCcw,RotateCw,History,Download,Upload,
  Route,Magnet,BedDouble,Sofa,Monitor,Table2,Piano,LibraryBig,Archive,Trash2,ChevronUp,Lightbulb,ClipboardList,Navigation,SlidersHorizontal } from 'lucide'
import {inspection} from './inspection.js'
import {model,lighting,shellShadows,skyDome} from './model.js'
const $=id=>document.getElementById(id)
const scene=new T.Scene(), stage=$('stage'), data=JSON.parse($('data').textContent)
const room=data.room, {width:w,length:l,entryEdge:e=w}=room
const canvas=document.createElement('canvas')
const context=canvas.getContext('webgl2',{alpha:true,antialias:true})
if(!context){$('unsupported').hidden=false;throw Error('WebGL 2 unavailable')}
const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true})
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
stage.append(canvas)
const {groups,movable,root,materials,showFinishes}=model(data,scene)
const presets=lightModes(baseLights,sunlight,room.orientation)
const {relight,resolution}=lighting(scene,data,materials)
const backdrop=skyDome(scene)
const altitude=$('altitude'),diffusion=$('diffusion')
altitude.value=sunlight.altitude
for(const [key,preset] of Object.entries(presets))$('illumination').add(new Option(preset.name,key))
function updateLights(){
  const key=$('illumination').value
  const preset=presets[key]
  relight(diffuseSun(preset,presets.day,diffusion.valueAsNumber,altitude.valueAsNumber))
  renderer.shadowMap.needsUpdate=true
  stage.dataset.light=key
  updateLightInfo()
  draw()
}
$('illumination').onchange=ev=>{updateLights();ev.target.blur()}
altitude.oninput=updateLights
altitude.onchange=()=>altitude.blur()
diffusion.oninput=updateLights
diffusion.onchange=()=>diffusion.blur()
$('sunReset').onclick=()=>{altitude.value=sunlight.altitude;diffusion.value=0;updateLights()}
relight(presets.evening)
measurements(data,$('data').dataset.key)
let camera,controls,mode,wallMode,showTop,selected,gesture,ruler=false
const vector=(x,y,z)=>new T.Vector3(x,z,-y)
const inside=()=>['inside','seat','roam'].includes(mode)
let returnView='overview'
const tour=roaming(draw,()=>initView(returnView),notify)
const deg=T.MathUtils.degToRad
const toDeg=T.MathUtils.radToDeg
const round=Math.round
const aspect=()=>stage.clientWidth/stage.clientHeight
const corners=groups.filter(g=>g.kind==='floor').flatMap(g=>{
  const b=new T.Box3().setFromObject(g.node)
  return [b.min.x,b.max.x].flatMap(x=>[b.min.z,b.max.z].flatMap(z=>[-90,room.height??3000].map(y=>new T.Vector3(x,y,z))))
})
function syncWalls(){
  const {x,z}=camera.position
  const beam=presets[$('illumination').value].sun
  const blocked={west:x<0,east:x>w,south:z>0,north:-z>l,entry:x>e||-z<room.step||-z>room.entryEnd}
  for(const g of groups) {
    if(g.kind==='ceiling')g.node.visible=showTop
    if(g.kind==='wall'||g.wall){
      const id=g.wall||g.id
      g.node.visible=wallMode===1||(wallMode===0&&!blocked[id])||g.kind==='joint'&&(g.open>0||selected===g)
    }
  }
  shadeShell(!!beam)
  $('walls').querySelector('span').textContent=['自动墙','全墙','无墙'][wallMode]
  $('walls').classList.toggle('active',wallMode!==2)
  $('ceiling').classList.toggle('active',showTop)
}
const shade=contactShading(renderer,scene)
const settings=viewSettings({scene,renderer,groups,data,draw,resize,changeFov,resolution})
let trackView=null
let dirty=false,redrawTimer
function draw(){
  if(dirty)return
  dirty=true
  requestAnimationFrame(()=>{
    dirty=false
    trackView?.(settings.height())
    syncWalls()
    backdrop(camera,inside(),!presets[$('illumination').value].emission)
    if(mode==='roam')tour.paint()
    renderer.render(scene,camera)
    clearTimeout(redrawTimer)
    if(mode!=='plan'&&!tour.moving())redrawTimer=setTimeout(()=>{
      if(!dirty&&!gesture)settings.settle(camera,shade,inside())
    },220)
  })
}
const target=vector(e/2,l/2,600)
const viewpoint=$('viewpoint')
const seatpoint=$('seatpoint')
for(const [i,v] of (data.views||[]).entries()){
  viewpoint.add(new Option(v.name,i))
  if(v.anchor)seatpoint.add(new Option(v.name,i))
  if(v.follow){
    const button=document.createElement('button')
    button.dataset.follow=v.follow
    button.textContent=v.name
    button.title='特写随家具移动 · '+v.name
    button.onclick=()=>{
      viewpoint.value=i
      initView('inside')
      aside.classList.remove('expanded')
    }
    $('detailViews').append(button)
  }
}
seatpoint.onchange=()=>initView('seat')
viewpoint.onchange=()=>initView('inside')
function updateLightInfo(){
  const beam=presets[$('illumination').value].sun
  const info=$('sunInfo')
  $('sunAdjust').hidden=$('softAdjust').hidden=!beam
  $('softAmount').textContent=diffusion.value+'%'
  $('sunAngle').textContent=altitude.value+'°'
  info.hidden=!beam&&!(mode==='plan'&&room.orientation)
  if(info.hidden)return
  const {windowAzimuth,northYaw}=room.orientation
  const label='窗朝'+directions(sunlight,windowAzimuth)
  info.textContent=beam?label+' · 光源 '+beam.azimuth+'° · 示意':label+' · '+windowAzimuth+'°'
  if(beam&&diffusion.valueAsNumber===100)info.textContent=label+' · 仅漫射'
  if(mode==='plan'){
    const arrow=document.createElement('b')
    arrow.textContent='↑'
    arrow.style.transform='rotate('+northYaw+'deg)'
    info.prepend(arrow,'北　')
  }
}
function initView(view){
  if(gesture&&mode==='roam'){
    const pointer=gesture.pointer
    gesture=null
    if(canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer)
  }
  if(gesture||view==='roam'&&comparison)return
  const entering=view==='roam'
  const start=entering&&inside()&&mode!=='roam'?{eye:camera.position.clone(),rotation:camera.quaternion.clone()}:null
  if(entering&&mode!=='roam'){
    returnView=mode
    if(ruler)toggleMeasure()
  }
  if(mode==='roam')tour.end()
  document.body.classList.toggle('roaming',entering)
  renderer.shadowMap.autoUpdate=!['inside','seat','roam'].includes(view)
  renderer.shadowMap.needsUpdate=true
  trackView=null
  seatpoint.hidden=view!=='seat'||seatpoint.length<2
  viewpoint.hidden=view!=='inside'||viewpoint.length<2
  if(view!=='plan')walk.close()
  mode=view
  updateLightInfo()
  outline.visible=!inside()
  clearMeasure()
  controls?.dispose()
  const top=view==='plan', ar=aspect()
  inspector.view(top)
  camera=top?new T.OrthographicCamera(-1,1,1,-1,5,96000):new T.PerspectiveCamera(32,ar,8,96000)
  controls=new OrbitControls(camera,canvas)
  controls.target.copy(target)
  controls.maxPolarAngle=Math.PI/2-.045
  controls.maxDistance=36000
  controls.minDistance=700
  controls.zoomToCursor=true
  controls.minZoom=.3
  controls.maxZoom=16
  wallMode=inside()?1:top?2:0
  showTop=inside()
  if(top){
    const h=Math.max(l,e/ar)*1.27
    Object.assign(camera,{top:h/2,bottom:-h/2,left:-h*ar/2,right:h*ar/2})
    camera.position.copy(target).add(new T.Vector3(0,19000,.01))
    controls.enableRotate=false
    controls.mouseButtons.LEFT=T.MOUSE.PAN
    controls.touches.ONE=T.TOUCH.PAN
  } else if(inside()){
    controls.enabled=false
    const v=data.views?.[view==='seat'?Number(seatpoint.value||1):entering?0:Number(viewpoint.value)]
    const eye=v?.eye||(view==='seat'?[w*.84,l*.25,1120]:[w*.43,l*.84,1500])
    const aim=v?.target||(view==='seat'?[0,l*.25,1200]:[w*.5,0,990])
    camera.fov=v?.fov||68
    camera.position.copy(vector(...eye))
    camera.lookAt(vector(...aim))
    if(!entering&&(v?.anchor||v?.follow)){
      const owner=movable.find(g=>g.id===(v.anchor||v.follow))
      if(owner)trackView=seatTracker(v,owner,camera)
    }
    if(entering){
      camera.fov=65
      if(start){
        camera.position.copy(start.eye)
        camera.quaternion.copy(start.rotation)
      }
      if(!tour.start(camera,walk.walkMap())){
        notify('当前布局中没有可站立的空地')
        return initView(returnView)
      }
    }
  } else {
    const toward=new T.Vector3(-1.27,1.53,.8).normalize()
    camera.position.copy(target).add(toward)
    camera.lookAt(target)
    // Fit the projected endpoints, leaving room for controls on narrow displays.
    const inverse=camera.quaternion.clone().invert()
    const tan=Math.tan(deg(camera.fov/2))
    const distance=Math.max(...corners.map(p=>{
      const q=p.clone().sub(target).applyQuaternion(inverse)
      return Math.max(Math.abs(q.x)*1.09/ar,Math.abs(q.y)*1.16)/tan+q.z
    }))
    camera.position.copy(target).addScaledVector(toward,distance)
  }
  camera.updateProjectionMatrix()
  settings.view(!!trackView&&(view==='seat'||!!data.views[viewpoint.value].anchor),inside()?camera.fov:null)
  if(!inside())controls.update()
  controls.addEventListener('change',draw)
  document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===mode))
  hint()
  draw()
}
function resize(){
  const {clientWidth:width,clientHeight:height}=stage
  const ratio=settings.scale(width,height)
  if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
  renderer.setSize(width,height,false)
  if(!camera)return
  if(camera.isOrthographicCamera){
    const h=Math.max(l,e/aspect())*1.27
    Object.assign(camera,{top:h/2,bottom:-h/2,left:-h*aspect()/2,right:h*aspect()/2})
  }else camera.aspect=aspect()
  camera.updateProjectionMatrix()
  draw()
}
function changeFov(value){
  camera.fov=value
  settings.fov(value)
  camera.updateProjectionMatrix()
  draw()
}
function zoom(k){
  if(inside())return changeFov(T.MathUtils.clamp(camera.fov/k,30,100))
  else if(camera.isOrthographicCamera)camera.zoom=T.MathUtils.clamp(camera.zoom*k,.3,16)
  else{
    const d=camera.position.clone().sub(controls.target)
    camera.position.copy(controls.target).add(d.multiplyScalar(1/k))
    controls.update()
  }
  camera.updateProjectionMatrix()
  draw()
}
$('plus').onclick=()=>zoom(1.25)
$('minus').onclick=()=>zoom(.8)
$('fit').onclick=()=>initView(mode)
$('walls').onclick=()=>{renderer.shadowMap.needsUpdate=true;wallMode=(wallMode+1)%3;draw()}
$('ceiling').onclick=()=>{renderer.shadowMap.needsUpdate=true;showTop=!showTop;draw()}
document.querySelectorAll('[data-view]').forEach(el=>el.onclick=()=>initView(el.dataset.view))
new ResizeObserver(resize).observe(stage)
function hint(){
  $('hint').textContent=mode==='roam'?'WASD 移动 · 拖动环视 · Q / E 转向 · Esc 退出':ruler?'依次点选两个表面测量直线距离 · Esc 结束':inside()?'拖动环视 · 滚轮调视野 · 试摆请切回立体或俯视':mode==='plan'?'拖家具试摆 · 拖空白平移 · 滚轮缩放':'拖家具试摆 · 拖空白旋转 · 右键平移 · 滚轮缩放'
}
let timer
function notify(msg){
  clearTimeout(timer)
  $('notice').hidden=false
  $('notice').textContent=msg
  timer=setTimeout(()=>$('notice').hidden=true,2500)
}

const schema=layoutSchema(data,$('data').dataset.key)
const initial=movable.map(original)
const snapshot=()=>movable.map(rowFor)
let finishes={}
function previewFinishes(values){
  showFinishes(values)
  draw()
}
function setFinishes(values){
  finishes=readFinishes(data.finishBook,values)
  $('decorate').classList.toggle('active',!!Object.keys(finishes).length)
  previewFinishes(finishes)
}
finishStudio(data.finishBook,{
  current:()=>finishes,preview:previewFinishes,
  context:()=>{
    const view=mode==='seat'?seatpoint:mode==='inside'?viewpoint:null
    const name=view?.selectedOptions[0]?.textContent??(mode==='plan'?'俯视':'全景')
    return name+'　·　'+$('illumination').selectedOptions[0].textContent
  },
  commit:values=>{
    const before=finishes
    setFinishes(values)
    record(snapshot(),undefined,before)
    notify('材质已应用到试摆，可撤销')
  }
})
const undo=[],redo=[]
function historyState(){
  $('undo').disabled=!undo.length
  $('redo').disabled=!redo.length
}
function record(before,preview,previous=finishes){
  if((preview===undefined||preview===bedVisible())&&JSON.stringify(previous)===JSON.stringify(finishes)
     &&JSON.stringify(before)===JSON.stringify(snapshot()))return
  undo.push({rows:before,preview,finishes:previous})
  if(undo.length>100)undo.shift()
  redo.length=0
  historyState()
  clearMeasure()
}
function apply(list){
  for(const g of movable)place(g,list.find(a=>a.id===g.id))
  clearMeasure()
  syncPanel()
  historyState()
  draw()
}
function step(src,dst){
  if(!src.length)return
  const {rows,preview,finishes:target}=src.pop()
  dst.push({rows:snapshot(),finishes,preview:preview===undefined?undefined:bedVisible()})
  setFinishes(target)
  apply(rows)
  if(preview!==undefined&&preview!==bedVisible())$('bed').click()
}
$('undo').onclick=()=>step(undo,redo)
$('redo').onclick=()=>step(redo,undo)
$('reset').onclick=()=>{
  const previous=snapshot()
  apply(initial)
  record(previous)
  notify('已恢复原始布局，可撤销')
}
function edit(editFn){
  if(!selected||comparison)return
  const previous=snapshot()
  editFn(selected)
  detail.constrain(selected,previous.find(p=>p.id===selected.id))
  record(previous)
  syncPanel()
  draw()
}
function turn(angle){
  edit(g=>{
    if(g.kind==='prop'){g.node.rotation.z+=deg(angle);return}
    // Rotate about the middle of the model, also for off-centre origins.
    const offset=g.bounds.getCenter(new T.Vector3()).applyQuaternion(g.node.quaternion)
    g.node.position.add(offset)
    g.node.rotation.z+=deg(angle)
    g.node.position.sub(g.bounds.getCenter(new T.Vector3()).applyQuaternion(g.node.quaternion))
  })
}
$('ccw').onclick=()=>turn(90)
$('cw').onclick=()=>turn(-90)
$('restore').onclick=()=>edit(g=>place(g,original(g)))
for(const key of ['px','py','yaw']){
  $(key).onchange=event=>{
    const v=event.target.valueAsNumber
    if(!Number.isFinite(v)||Math.abs(v)>100000){syncPanel();return}
    edit(g=>{
      if(key==='px')g.node.position.x=v
      if(key==='py')g.node.position.y=v
      if(key==='yaw')g.node.rotation.z=deg(v)
    })
  }
}
function select(g){
  if(selected)selected.node.remove(outline)
  selected=g
  if(g){
    category(g.kind)
    const {min:a,max:b}=g.bounds, gap=g.kind==='prop'?7:18
    outline.geometry.dispose()
    outline.geometry=new T.BufferGeometry().setFromPoints([
      [a.x-gap,a.y-gap],[b.x+gap,a.y-gap],[b.x+gap,b.y+gap],[a.x-gap,b.y+gap]
    ].map(([x,y])=>new T.Vector3(x,y,a.z+6)))
    g.node.add(outline)
  }
  syncPanel()
  if(matchMedia('(max-width:720px)').matches)aside.scrollTop=0
  else g?.button.scrollIntoView({block:'nearest'})
  draw()
}
const outline=new T.LineLoop(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x007b66,depthTest:false,transparent:true}))
outline.raycast=()=>{}
outline.renderOrder=80
function syncPanel(){
  // A layout edit can invalidate indoor shadows even if the camera never moved.
  renderer.shadowMap.needsUpdate=true
  const g=selected
  $('position').hidden=!(data.axes&&g?.outline)
  $('clear').hidden=$('focus').hidden=!g
  const closeups=$('detailViews')
  closeups.hidden=true
  for(const b of closeups.children){
    b.hidden=b.dataset.follow!==g?.id
    if(!b.hidden)closeups.hidden=false
  }
  $('edit').hidden=!g||g.kind==='joint'
  $('restore').hidden=g?.kind==='prop'&&!g.floorOnly
  $('label').textContent=g?'家具编辑':'空间概览'
  $('title').textContent=g?.name||(data.demo?'示例客厅':'客厅与玄关')
  const {x,y,z}=g?.bounds.getSize(new T.Vector3())||{}
  const arr=g?[[round(x),'X 外廓'],[round(y),'Y 外廓'],[round(z),'高度']]:[[w,'主区净宽'],['≈ '+l,'估算纵深']]
  $('dimensions').replaceChildren(...arr.map(([val,label])=>{
    const div=document.createElement('div'),n=document.createElement('strong'),u=document.createElement('small')
    n.textContent=val
    u.textContent=label+' / mm'
    div.append(n,u)
    return div
  }))
  $('note').textContent=g?(g.source||'位置与外廓为模型参考值'):data.demo?'虚构场景，仅用于试用布局工具。':'净宽为实测值，纵深按地砖估算。家具位置仍需复尺。'
  if(g){
    $('px').value=round(g.node.position.x)
    $('py').value=round(g.node.position.y)
    $('yaw').value=round(toDeg(g.node.rotation.z)*100)/100
  }
  for(const item of movable)item.button.classList.toggle('active',item===g)
  detail.update(g)
  inspector.sync(g,ruler,gesture?.moved)
  outline.material.color.setHex(g?.warning?0xb23211:0x007b66)
}
const aside=document.querySelector('aside')
$('toggle').onclick=()=>{
  aside.classList.toggle('expanded')
  aside.scrollTop=0
  inspector.dockReport()
}
document.querySelector('.pad').onclick=ev=>{
  if(!ev.target.closest('button,input')&&matchMedia('(max-width:720px)').matches&&!aside.classList.contains('expanded'))$('toggle').click()
}
$('clear').onclick=()=>select(null)
let kind='furniture'
function category(next) {
  kind=next
  let n=0
  for(const item of movable) {
    item.button.hidden=item.kind!==kind
    if(!item.button.hidden)n++
  }
  $('count').textContent=n
  for(const b of document.querySelectorAll('[data-kind]'))b.classList.toggle('active',b.dataset.kind===kind)
}
for(const b of document.querySelectorAll('[data-kind]')){
  b.hidden=!movable.some(g=>g.kind===b.dataset.kind)
  b.onclick=()=>{select(null);category(b.dataset.kind);$('list').scrollTop=0}
}
$('focus').onclick=()=>{
  if(!selected)return
  initView('overview')
  const g=selected
  g.node.updateWorldMatrix(true,false)
  const center=g.bounds.getCenter(new T.Vector3()).applyMatrix4(g.node.matrixWorld)
  const parent=g.node.parent.userData.item
  const motion=g.motion
  let dir=vector(-1,-.6,1.1)
  if(g.kind==='joint'){
    const [dx,dy]=motion
    if(!g.wall)dir=vector(dx||(!dy?-1:0),dy||0,0).normalize().add(vector(.23,-.35,.75))
    else {
      const toward=new T.Vector3(e/2,0,-l/2).sub(center)
      toward.y=0
      dir=toward.normalize().add(vector(.22,-.15,.7))
    }
  }
  if(parent)dir.applyAxisAngle(new T.Vector3(0,1,0),parent.node.rotation.z)
  const distance=Math.max(g.kind==='prop'?1230:1900,g.bounds.getSize(new T.Vector3()).length()*2.3)
  controls.target.copy(center)
  camera.position.copy(center).addScaledVector(dir.normalize(),distance)
  wallMode=2
  controls.update()
  draw()
}

for(const g of movable){
  const icon = /沙发|弗瑞顿/.test(g.name)?'sofa':/琴/.test(g.name)?'piano':/桌|几/.test(g.name)?'table-2':/柜|书架/.test(g.name)?'library-big':/投影|电脑/.test(g.name)?'monitor':/椅/.test(g.name)?'armchair':'archive'
  const b=document.createElement('button'),i=document.createElement('i')
  i.dataset.lucide=icon
  b.style.setProperty('--swatch',g.swatch)
  b.append(i,g.name)
  b.onclick=()=>select(g)
  $('list').append(b)
  g.button=b
}
category(kind)

const walk=passage(scene,()=>{if(mode!=='plan')initView('plan')},draw)
const inspector=inspection(data,movable,select,(item,dx,dy)=>{
  select(item)
  edit(g=>{g.node.position.x+=dx;g.node.position.y+=dy})
},walk,snapshot)
positioning(data,{current:()=>selected,snapshot,apply:row=>edit(g=>place(g,row))})
const detail=details(groups,root,{current:()=>selected,edit,notify,free:inspector.free,record,snapshot,sync:syncPanel,draw})
const {place}=detail
const bedVisible=()=>$('bed').classList.contains('active')
const tools={current:()=>selected,snapshot,bedVisible,commit:(rows,id)=>{
  if(gesture||comparison)return
  const before=snapshot()
  apply(rows)
  record(before)
  select(movable.find(item=>item.id===id))
  notify('已应用到试摆，可撤销')
}}
arrangeDialog(data,movable,tools)
cabinets(data,tools)
routeDialog(data,{snapshot,initial,bedVisible,trial:(rows,preview)=>{
  if(comparison||gesture)return
  const before=snapshot(),wasOpen=bedVisible()
  apply(rows)
  if(preview!==wasOpen)$('bed').click()
  record(before,wasOpen)
  notify('已应用到试摆，可撤销。保存只同步摆位。')
}})
const shadeShell=shellShadows(groups,root)

// Surface measurement. Distances are taken directly in scene units.
const ray=new T.Raycaster(), markers=new T.Group()
scene.add(markers)
function clearMeasure(){
  for(const m of markers.children){m.geometry.dispose();m.material.dispose()}
  markers.clear()
  $('distance').hidden=true
  draw()
}
function toggleMeasure(){
  ruler=!ruler
  clearMeasure()
  $('ruler').classList.toggle('active',ruler)
  canvas.style.cursor=ruler?'crosshair':''
  syncPanel()
  hint()
}
$('ruler').onclick=toggleMeasure
function measure(point){
  if(markers.children.length>1)clearMeasure()
  const dot=new T.Mesh(new T.SphereGeometry(21,12,10),new T.MeshBasicMaterial({color:0xff7122,depthTest:false,transparent:true}))
  dot.renderOrder=100
  dot.position.copy(point)
  markers.add(dot)
  if(markers.children.length===2){
    const start=markers.children[0].position,delta=start.clone().sub(point)
    const line=new T.Line(new T.BufferGeometry().setFromPoints([start,point]),new T.LineBasicMaterial({color:0xff7122,depthTest:false,transparent:true}))
    line.renderOrder=100
    markers.add(line)
    $('distance').textContent='直线 '+round(delta.length())+' mm  ·  水平 '+round(Math.hypot(delta.x,delta.z))+' mm'
    $('distance').hidden=false
  }
  draw()
}
function setRay(ev){
  const rect=canvas.getBoundingClientRect()
  camera.updateMatrixWorld()
  ray.setFromCamera(new T.Vector2(2*(ev.clientX-rect.x)/rect.width-1,1-2*(ev.clientY-rect.y)/rect.height),camera)
}
canvas.addEventListener('pointerdown',ev=>{
  if(comparison&&!inside())return
  if(ev.button!==0||gesture||ev.ctrlKey||ev.metaKey||ev.shiftKey||(!ev.isPrimary&&mode!=='roam'))return
  if(mode==='roam'){
    ev.stopImmediatePropagation()
    canvas.setPointerCapture(ev.pointerId)
    gesture={pointer:ev.pointerId,x:ev.clientX,y:ev.clientY,eye:camera.rotation.clone()}
    return
  }
  setRay(ev)
  const hit=ray.intersectObjects(groups.filter(g=>g.kind!=='study'&&g.node.visible&&g.node.parent===root).map(g=>g.node),true)[0]
  let item=hit?.object.parent.userData.item
  if(kind==='furniture'&&item?.node.parent.userData.item?.kind==='furniture')item=item.node.parent.userData.item
  const start={pointer:ev.pointerId,x:ev.clientX,y:ev.clientY,moved:false}
  if(ruler&&hit){ev.stopImmediatePropagation();measure(hit.point);return}
  if(item?.kind==='joint'&&!inside()){
    ev.stopImmediatePropagation()
    canvas.setPointerCapture(ev.pointerId)
    gesture={...start,item}
    select(item)
  }else if(['furniture','prop'].includes(item?.kind)&&!inside()){
    ev.stopImmediatePropagation()
    canvas.setPointerCapture(ev.pointerId)
    select(item)
    gesture={...start,plane:new T.Plane(new T.Vector3(0,1,0),-hit.point.y),start:hit.point,origin:item.node.position.clone(),previous:snapshot()}
  }else if(inside()){
    ev.stopImmediatePropagation()
    canvas.setPointerCapture(ev.pointerId)
    gesture={...start,eye:new T.Euler().setFromQuaternion(camera.quaternion,'YXZ'),item}
  }else gesture=start
},true)
canvas.addEventListener('pointermove',ev=>{
  if(gesture?.pointer!==ev.pointerId)return
  const {x,y,plane,start,origin,eye}=gesture
  const dx=ev.clientX-x,dy=ev.clientY-y
  if(!gesture.moved&&Math.hypot(dx,dy)<3)return
  gesture.moved=true
  if(plane){
    setRay(ev)
    const p=ray.ray.intersectPlane(plane,new T.Vector3())
    if(!p)return
    p.sub(start)
    if(selected.node.parent!==root)p.applyAxisAngle(new T.Vector3(0,1,0),-selected.node.parent.rotation.z)
    const snap=ev.altKey?1:10
    selected.node.position.x=round((origin.x+p.x)/snap)*snap
    selected.node.position.y=round((origin.y-p.z)/snap)*snap
    detail.constrain(selected)
    syncPanel()
    draw()
  }
  if(eye){
    camera.rotation.set(T.MathUtils.clamp(eye.x-dy*.004,-1.5,1.5),eye.y-dx*.004,0,'YXZ')
    draw()
  }
})
function endDrag(ev){
  if(gesture?.pointer!==ev.pointerId)return
  if(mode==='roam'){gesture=null;draw();return}
  if(gesture.plane){
    if(selected.kind==='furniture'&&gesture.moved&&!ev.altKey&&ev.type==='pointerup')inspector.snap(selected)
    record(gesture.previous)
    draw()
  }
  else if(!comparison&&!gesture.moved)select(movable.includes(gesture.item)?gesture.item:null)
  gesture=null
  syncPanel()
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,endDrag)
canvas.addEventListener('wheel',ev=>{if(inside()){ev.preventDefault();zoom(ev.deltaY<0?1.08:1/1.08)}},{passive:false})
document.addEventListener('keydown',ev=>{
  if(mode==='roam')return
  if(['INPUT','SELECT'].includes(ev.target.tagName)||document.querySelector('dialog[open]')||gesture)return
  if(comparison){
    if(ev.key==='Escape')endCompare()
    return
  }
  if(ev.key==='Escape')ruler?toggleMeasure():select(null)
  if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='z'){ev.preventDefault();$(ev.shiftKey?'redo':'undo').click()}
  const arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,-1],ArrowUp:[0,1]}[ev.key]
  if(arrow&&selected&&selected.kind!=='joint'){
    ev.preventDefault()
    edit(g=>{
      const v=new T.Vector3(...arrow,0)
      if(g.node.parent!==root)v.applyAxisAngle(new T.Vector3(0,0,1),-g.node.parent.rotation.z)
      g.node.position.addScaledVector(v,ev.shiftKey?100:10)
    })
  }
})

const key='home.layouts.'+$('data').dataset.key
let slots=[]
function readSlots(){
  const saved=JSON.parse(localStorage.getItem(key)||'[]')
  if(!Array.isArray(saved))throw Error('历史记录格式异常')
  return saved
}
function refreshSlots(){
  try{slots=readSlots()}catch{notify('浏览器储存不可用，请导出文件留存')}
}
refreshSlots()
function persist(update){
  try{
    const next=update(readSlots())
    localStorage.setItem(key,JSON.stringify(next))
    slots=next
    return true
  }catch{
    notify('无法写入浏览器，请在方案中导出布局')
    return false
  }
}
function layout(){
  return {version:schema.version,units:'mm',scene:$('data').dataset.key,groups:snapshot(),
    ...(Object.keys(finishes).length?{finishes}:{})}
}
function validateLayout(obj){
  return schema.read(obj,true)
}
function loadLayout(obj){
  const rows=validateLayout(obj)
  if(!rows)return
  const old=snapshot(),previous=finishes
  setFinishes(obj.finishes)
  apply(rows)
  record(old,undefined,previous)
  notify(data.layoutAdditions?.scenes.includes(obj.scene)?'已保留旧布局并补入新增物品，请检查重叠':schema.revision(obj)?'已按新版台面调整跟随物品，请检查摆放':schema.legacy(obj)?'已迁移旧方案，新增物品按初始位置放置':'布局已载入，可撤销')
}
// Two read-only views share one camera. Leaving always returns to the draft
// without adding a history entry or publishing either layout.
let comparison=null
function compare(name,rows,target={}) {
  if(!rows)return
  const draft=snapshot()
  const count=draft.filter(g=>{
    const other=rows.find(o=>o.id===g.id)
    if('open' in g)return Math.abs(other.open-g.open)>.00001
    return g.parent!==other.parent||Math.abs(other.yaw-g.yaw)>.001||other.pos.some((n,i)=>Math.abs(n-g.pos[i])>.01)
  }).length
  const changed=Object.keys(data.finishBook?.zones??{}).filter(k=>finishes[k]!==target[k]).length
  comparison={draft,rows,finishes,target}
  $('library').close()
  if(ruler)toggleMeasure()
  $('difference').textContent=count+' 件有变化'+(changed?' · '+changed+' 处材质':'')
  $('other').textContent=name
  $('other').title=name
  document.body.classList.add('comparing')
  aside.inert=$('check').inert=true
  $('compareBar').hidden=false
  switchLayout(true)
}
function switchLayout(other) {
  $('current').classList.toggle('active',!other)
  $('other').classList.toggle('active',other)
  setFinishes(other?comparison.target:comparison.finishes)
  apply(other?comparison.rows:comparison.draft)
}
function endCompare(){
  switchLayout(false)
  comparison=null
  document.body.classList.remove('comparing')
  aside.inert=$('check').inert=false
  $('compareBar').hidden=true
}
$('current').onclick=()=>switchLayout(false)
$('other').onclick=()=>switchLayout(true)
$('endCompare').onclick=endCompare
$('baseline').onclick=()=>compare('原始布局',initial)
function listSlots(){
  const list=$('slots')
  list.replaceChildren()
  for(const previous of [...data.previous||[],...data.compatible||[],...(data.surfaceRevisions||[]).map(r=>r.scene)]){
    try{
      const old=JSON.parse(localStorage.getItem('home.layouts.'+previous)||'[]')
      for(const doc of old){
        try{schema.read(doc,true)}catch{continue}
        const b=document.createElement('button')
        b.textContent='载入旧版 · '+doc.name
        b.onclick=()=>{$('library').close();try{loadLayout(doc)}catch(e){notify(e.message)}}
        list.append(b)
      }
    }catch{}
  }
  if(!slots.length&&!list.childElementCount)list.textContent='尚无保存的方案'
  slots.forEach(s=>{
    const row=document.createElement('div')
    const open=document.createElement('button'),del=document.createElement('button')
    open.textContent=s.name
    open.title='载入此方案'
    open.onclick=()=>{
      $('library').close()
      try{loadLayout(s)}catch(e){notify(e.message)}
    }
    del.textContent='删除'
    del.onclick=()=>{
      if(!confirm('删除方案「'+s.name+'」？'))return
      if(persist(saved=>{
        const i=saved.findIndex(x=>JSON.stringify(x)===JSON.stringify(s))
        if(i!==-1)saved.splice(i,1)
        return saved
      }))listSlots()
    }
    const diff=document.createElement('button')
    diff.textContent='对比'
    diff.onclick=()=>{
      try{compare(s.name,validateLayout(s),s.finishes)}catch(e){$('library').close();notify(e.message)}
    }
    row.append(open,diff,del)
    list.append(row)
  })
}
$('plans').onclick=()=>{refreshSlots();listSlots();$('library').showModal()}
const prepareSave=savedLayouts({loadLayout,layout,notify,saveLocal:doc=>{
  return persist(saved=>JSON.stringify(saved[0])===JSON.stringify(doc)?saved:[doc,...saved])
}})
$('save').onclick=()=>prepareSave('方案 '+(slots.length+1))
$('export').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(layout(),null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url
  a.download='layout-'+Date.now()+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),20000)
}
$('load').onclick=()=>$('file').click()
$('file').onchange=async ev=>{
  const file=ev.target.files[0]
  if(!file)return
  $('library').close()
  try{
    if(file.size>2_000_000)throw Error('文件过大')
    loadLayout(JSON.parse(await file.text()))
  }catch{notify('导入失败，请检查 JSON 布局与本房间的物品编号是否匹配')}
  ev.target.value=''
}
createIcons({icons:{Palette,Box,Armchair,Footprints,SquareDashed,Undo2,Redo2,Layers,BookmarkPlus,
  Plus,Minus,Scan,PanelsTopLeft,PanelTop,Ruler,X,RotateCcw,RotateCw,History,Download,Upload,
  Route,Magnet,BedDouble,Sofa,Monitor,Table2,Piano,LibraryBig,Archive,Trash2,ChevronUp,Lightbulb,ClipboardList,Navigation,SlidersHorizontal}})
resize()
initView('overview')
syncPanel()
