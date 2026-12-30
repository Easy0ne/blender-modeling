import * as T from 'three'
import {spaceChecker, suggestion, snapPose} from './space.js'

const $ = id => document.getElementById(id)

// This is a temporary clearance overlay, not a physical bed mechanism.
// Parenting to the sofa keeps all marks in the same frame under drag/turn.
function bedMarker(item, spec) {
  const [w,l]=spec.size
  const marker=new T.Group()
  marker.position.set(...spec.center,spec.level+8)
  const shape=new T.PlaneGeometry(w,l)
  const fill=new T.Mesh(shape,new T.MeshBasicMaterial({
    transparent:true, opacity:.36, color:0x47cbb9, depthWrite:false,
    side:T.DoubleSide, depthTest:false
  }))
  fill.renderOrder=51
  const edge=new T.LineSegments(new T.EdgesGeometry(shape),new T.LineBasicMaterial({
    color:0x066760,depthTest:false,transparent:true,depthWrite:false
  }))
  edge.renderOrder=52
  const points=[]
  // Diagonal lines clipped to the sleeping surface.
  for(let t=120;t<w+l;t+=103){
    points.push(new T.Vector3(Math.max(0,t-l)-w/2,Math.min(t,l)-l/2,0),
      new T.Vector3(Math.min(w,t)-w/2,Math.max(0,t-w)-l/2,0))
  }
  const stripes=new T.LineSegments(new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.76,depthTest:false,depthWrite:false}))
  stripes.renderOrder=53
  marker.add(fill,edge,stripes)
  for(const part of marker.children)part.raycast=()=>{}
  item.node.add(marker)
  marker.visible=false
  return marker
}

function tint(item,warn){
  if(item.warning===warn)return
  item.warning=warn
  item.button.classList.toggle('conflict',warn)
  for(const mesh of item.node.children){
    if(!mesh.isMesh||!mesh.material.isMeshStandardMaterial)continue
    if(warn){
      // Base materials are batched per surface and shared by many objects.
      if(!mesh.userData.normal){
        mesh.userData.normal=mesh.material
        mesh.userData.alert=mesh.material.clone()
        mesh.userData.alert.emissive.setHex(0xe03c1a)
        mesh.userData.alert.emissiveIntensity=.65
      }
      mesh.material=mesh.userData.alert
    }else if(mesh.userData.normal)mesh.material=mesh.userData.normal
  }
}

export function inspection(data, movable, select, shift, passage, poses) {
  const checker=spaceChecker(data)
  const {bed}=checker
  const items=new Map(movable.map(g=>[g.id,g]))
  const marker=bed && bedMarker(items.get(bed.id),bed)
  const stage=$('stage')
  // On phones an open drawer shortens the canvas. Put the report in the
  // drawer so it cannot cover the bed or the measurement tools.
  const narrow=matchMedia('(max-width:720px)')
  function dockReport(){
    const dock=narrow.matches && document.querySelector('aside').classList.contains('expanded')
    if(dock)$('title').parentElement.after($('check'))
    else stage.append($('check'))
  }
  narrow.addEventListener('change',dockReport)
  let active=false, focus=0, action, issues=[]
  let plan=false
  function view(top){
    plan=top
    if(marker)marker.visible=active&&(plan||!items.get(bed.id).previewBed)
  }
  const cells=[]
  for(let i=0;i<4;i++) {
    const cell=document.createElement('div')
    const arrow=document.createElement('b'), name=document.createElement('span'), n=document.createElement('strong')
    cell.append(arrow,name,n)
    $('steps').append(cell)
    cells.push({arrow,name,n})
  }
  $('bed').hidden=!bed
  $('bed').onclick=()=>{
    if($('ruler').classList.contains('active'))$('ruler').click()
    active=!active
    items.get(bed.id).previewBed?.(active)
    view(plan)
    $('bed').classList.toggle('active',active)
    $('bed').setAttribute('aria-pressed',String(active))
    const state=checker.update(poses(),active)
    focus=Math.max(0,state.issues.findIndex(c=>c.bed))
    const hit=active&&state.issues[focus]?.bed&&state.issues[focus]
    select(active?items.get(hit?hit.ids[0]:bed.id):null)
  }
  $('resolve').onclick=()=>{
    if(action)shift(action.item,action.x*action.mm,action.y*action.mm)
  }
  $('nextIssue').onclick=()=>{
    focus=(focus+1)%issues.length
    select(items.get(issues[focus].ids[0]))
  }
  let free
  function canShift(g){
    return g.kind==='furniture'||g.kind==='prop'&&!g.node.parent.userData.item
  }
  function sync(selected, measuring, dragging) {
    const state=checker.update(poses(),active)
    free=state.free
    passage.sync(state,dragging)
    issues=state.issues
    const conflicts=new Set(issues.flatMap(c=>c.ids))
    // Highlight the obstruction. The striped preview already marks the sofa.
    const warnings=new Set(issues.flatMap(c=>c.bed&&c.ids.length>1?[c.ids[0]]:c.ids))
    for(const g of movable)tint(g,warnings.has(g.id))
    const clash=conflicts.has(selected?.id)
    const travel=selected && canShift(selected) && !clash ? state.travel(selected.id) : null
    $('range').hidden=!travel
    travel?.forEach((d,i)=>{
      const cell=cells[i]
      cell.arrow.textContent=d.arrow
      cell.name.textContent=d.blocker.split(' · ')[0]
      cell.name.title=d.blocker
      cell.n.textContent=Number.isFinite(d.free)?Math.floor(d.free+.00001):'—'
    })
    const alert=issues.length>0
    const show=!measuring && (alert||active)
    stage.classList.toggle('inspecting',show)
    $('check').hidden=!show
    $('report').classList.toggle('warning',alert)
    $('report').textContent=alert?issues.length+' 处重叠':'未见重叠'
    $('report').title=issues.map(c=>c.names.join(' / ')).join('\n')||'按模型外廓估算，使用前请现场复核'
    action=null
    if(!show)return
    if(focus>=issues.length)focus=0
    if(clash&&!issues[focus].ids.includes(selected.id))focus=issues.findIndex(c=>c.ids.includes(selected.id))
    const issue=issues[focus]
    $('check').classList.toggle('warning',alert)
    $('nextIssue').hidden=issues.length<2
    $('nextIssue').textContent=(focus+1)+' / '+issues.length+' ›'
    $('checkTitle').textContent=active?'沙发床预览 · '+[...bed.size].sort((a,b)=>b-a).join(' × ')+' mm':'布局检查'
    const roomToBed=travel?.find(d=>d.blockerId==='@bed')
    $('checkText').textContent=alert ? issue.names.join(' 与 ')+' 重叠' :
      roomToBed ? selected.name.split(' · ')[0]+' 距预留区约 '+Math.floor(roomToBed.free+.00001)+' mm' : '预留区内未发现其他家具'
    $('checkTip').textContent=active?'仅预览展开占地，未检查机械行程。':'按零件外廓估算，可继续拖动调整。'
    if(!active&&selected?.kind==='joint')$('checkTip').textContent='请检查当前开合位置，尝试关小或移动附近家具。'
    if(alert&&!dragging){
      // When checking a bed, prefer moving the obstruction to moving the sofa.
      const key=issue.bed ? issue.ids[0] : clash ? selected.id : issue.ids[0]
      const item=items.get(key)
      const move=canShift(item)&&suggestion(state.travel(key))
      if(move){
        action={item,...move}
        $('checkTip').textContent='按俯视图向'+move.key+'至少移 '+Math.ceil(move.exit-.00001)+' mm，请现场复尺。'
        $('resolve').textContent='试移'+item.name.split(' · ')[0]+'  '+move.arrow+' '+move.mm+' mm'
        $('resolve').title='按俯视方向试移，超出重叠约 20 mm，可撤销。仅检查模型内已知障碍。'
      }
    }
    $('resolve').hidden=!action
  }
  const magnet=$('magnet')
  magnet.onclick=()=>magnet.setAttribute('aria-pressed',String(magnet.classList.toggle('active')))
  function snap(item){
    if(!magnet.classList.contains('active'))return
    const target=snapPose(checker,poses(),item.id,active)
    if(target)item.node.position.fromArray(target.pos)
  }
  return {view,sync,dockReport,snap,free:(id,row)=>free(id,row)}
}
