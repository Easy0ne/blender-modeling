import * as T from 'three'
import {motion,toWorld,original} from './layout.mjs'
const $=id=>document.getElementById(id)
const deg=T.MathUtils.degToRad
const degrees=T.MathUtils.radToDeg
const clamp=T.MathUtils.clamp

export function rowFor(g){
  if(g.kind==='joint')return {id:g.id,open:g.open??0}
  const row={id:g.id,pos:g.node.position.toArray(),yaw:degrees(g.node.rotation.z)}
  if(g.kind==='prop')row.parent=g.node.parent.userData.item?.id??null
  return row
}

// Compute the permissible origin interval, taking account of eccentric
// pivots (e.g. a tablet on a stand) and the local rotation on the tabletop.
function limits(g,owner,yaw){
  const [w,d]=owner.surface
  const b=g.bounds.clone().applyMatrix4(new T.Matrix4().makeRotationZ(deg(yaw)))
  return [-w/2-b.min.x,w/2-b.max.x,-d/2-b.min.y,d/2-b.max.y]
}

export function onSurface(g,owner,yaw,point,free){
  const [left,right,bottom,top]=limits(g,owner,yaw)
  if(right<left||top<bottom)return null
  const z=owner.surface[2]
  const candidates=[[clamp(point.x,left,right),clamp(point.y,bottom,top),z]]
  for(let x=left;x<=right;x+=18)for(let y=bottom;y<=top;y+=18)candidates.push([x,y,z])
  candidates.sort(([x,y],[u,v])=>(x-point.x)**2+(y-point.y)**2-(u-point.x)**2-(v-point.y)**2)
  const support=rowFor(owner)
  for(const pos of candidates){
    const row={id:g.id,parent:owner.id,yaw,pos}
    if(free(g.id,toWorld(row,support)))return row
  }
  return null
}

export function details(groups,root,{current,edit,notify,free,record,snapshot,sync,draw}){
  const byId=new Map(groups.map(g=>[g.id,g]))
  const surfaces=groups.filter(g=>g.surface)
  for(const s of surfaces)$('surface').add(new Option(s.name,s.id))
  function place(g,row){
    if(g.kind==='prop'){
      const parent=byId.get(row.parent)?.node??root
      if(parent!==g.node.parent)parent.add(g.node)
    }
    if(g.kind==='joint'){
      g.open=row.open
      row=motion(g,g.open)
      const owner=byId.get(g.parent)
      // A leaf can remain visible when its wall is hidden in plan view.
      if(owner.kind==='wall'){
        if(g.node.parent!==root)root.add(g.node)
        g.wall=owner.id
        row=toWorld(row,owner)
      }
    }
    g.node.position.fromArray(row.pos)
    g.node.rotation.set(deg(row.pitch||0),0,deg(row.yaw),'ZYX')
  }
  for(const g of groups)if(g.kind==='joint')place(g,original(g))

  function constrain(g,before){
    if(g.kind!=='prop')return
    const owner=g.node.parent.userData.item
    if(!owner)return
    const [l,r,b,t]=limits(g,owner,degrees(g.node.rotation.z))
    if(l>r||b>t){
      if(before)place(g,before)
      notify('当前朝向超出台面')
      return
    }
    const p=g.node.position
    p.set(clamp(p.x,l,r),clamp(p.y,b,t),owner.surface[2])
  }
  $('detach').onclick=()=>edit(g=>{
    root.attach(g.node)
    notify('已解除跟随，物品保留原位置和高度')
  })
  $('put').onclick=()=>edit(g=>{
    const owner=byId.get($('surface').value)
    const world=g.node.getWorldPosition(new T.Vector3())
    const yaw=degrees(g.node.rotation.z+(g.node.parent===root?0:g.node.parent.rotation.z))
    if(!owner){
      const p=root.worldToLocal(world)
      place(g,{id:g.id,pos:[p.x,p.y,0],yaw,parent:null})
      return
    }
    const point=owner.node.worldToLocal(world)
    const next=onSurface(g,owner,yaw-degrees(owner.node.rotation.z),point,free)
    if(next)place(g,next)
    else notify('未找到合适的空位，请旋转物品或选择其他台面')
  })
  $('propHome').onclick=()=>edit(g=>place(g,original(g)))
  let start
  const slider=$('openAmount')
  slider.oninput=()=>{
    start??=snapshot()
    place(current(),{open:slider.valueAsNumber/100})
    sync()
    draw()
  }
  slider.onchange=()=>{
    if(start)record(start)
    start=null
  }
  for(const b of document.querySelectorAll('[data-open]')){
    b.onclick=()=>edit(g=>place(g,{open:Number(b.dataset.open)}))
  }
  function update(g){
    const prop=g?.kind==='prop', joint=g?.kind==='joint'
    $('propEdit').hidden=!prop
    $('jointEdit').hidden=!joint
    $('label').textContent=joint?'开合预览':prop?'物品取放':g?'家具编辑':'空间概览'
    if(prop){
      const owner=g.node.parent.userData.item
      $('detach').disabled=!owner
      $('surface').value=owner?.id??''
      $('supports').hidden=!!g.floorOnly
      $('propStatus').textContent=owner?'跟随 · '+owner.name:'独立 · 底面离地 '+Math.round(g.node.position.z)+' mm'
      $('note').textContent=owner?'坐标以所跟随台面为准，可在台面上拖动。':g.source
    }
    if(joint){
      const [dx,dy,angle,tilt]=g.motion
      const readout=angle||tilt?Math.round(Math.abs(angle||tilt)*g.open)+'°':Math.round(Math.hypot(dx,dy)*g.open)+' mm'
      slider.value=g.open*100
      $('opening').textContent=Math.round(g.open*100)+'% · '+readout
      for(const b of document.querySelectorAll('[data-open]'))b.classList.toggle('active',g.open===Number(b.dataset.open))
    }
  }
  return {place,update,constrain}
}
