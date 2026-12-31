import * as T from 'three'
import {motion,toWorld,original,surfaceLimits} from './layout.mjs'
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
function placement(g,owner,yaw){
  const {min,max}=g.bounds
  const rect=g.footprint??[min.x,min.y,max.x,max.y]
  const [l,r,b,t]=surfaceLimits(rect,owner.surface,yaw)
  if(l>r||b>t)return null
  const [w,d,z]=owner.surface,radius=owner.surfaceRadius??0
  const a=deg(yaw),c=Math.cos(a),s=Math.sin(a),corners=[]
  if(radius)for(const x of [rect[0],rect[2]])for(const y of [rect[1],rect[3]]){
    corners.push([x*c-y*s,x*s+y*c])
  }
  const fits=(x,y)=>corners.every(([u,v])=>{
    const dx=Math.max(0,Math.abs(x+u)-w/2+radius)
    const dy=Math.max(0,Math.abs(y+v)-d/2+radius)
    return dx*dx+dy*dy<=radius*radius+1e-6
  })
  // Both shapes are convex and centrally symmetric. If the centred prop
  // doesn't fit then no translation will fit at this angle.
  const cx=(l+r)/2,cy=(b+t)/2
  if(!fits(cx,cy))return null
  function constrain(point){
    const x=clamp(point.x,l,r),y=clamp(point.y,b,t)
    if(fits(x,y))return [x,y,z]
    let lo=0,hi=1
    for(let i=0;i<24;i++){
      const m=(lo+hi)/2
      if(fits(cx+(x-cx)*m,cy+(y-cy)*m))lo=m
      else hi=m
    }
    return [cx+(x-cx)*lo,cy+(y-cy)*lo,z]
  }
  return {l,r,b,t,fits,constrain}
}

export function onSurface(g,owner,yaw,point,free){
  const area=placement(g,owner,yaw)
  if(!area)return null
  const {l,r,b,t}=area
  const candidates=[area.constrain(point)]
  for(let x=l;x<=r;x+=18)for(let y=b;y<=t;y+=18){
    if(area.fits(x,y))candidates.push([x,y,owner.surface[2]])
  }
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
    const area=placement(g,owner,degrees(g.node.rotation.z))
    if(!area){
      if(before)place(g,before)
      notify('当前朝向超出台面')
      return
    }
    const p=g.node.position
    p.fromArray(area.constrain(p))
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
      if(owner?.surfaceRadius){
        const area=placement(g,owner,degrees(g.node.rotation.z)),p=g.node.position
        if(!area||area.constrain(p).some((v,i)=>Math.abs(v-p.getComponent(i))>.05))
          $('note').textContent='物品可能探出台面圆角，请拖回桌内核对。'
      }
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
