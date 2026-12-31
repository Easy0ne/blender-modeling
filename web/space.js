import {motion,toWorld} from './layout.mjs'
// Layout checks in the model's millimetre / Z-up frame. A group is a union of
// vertical prisms, never a single box spanning a chair's legs or a chaise's L.
import { Euler, Matrix4 } from 'three'

const rad = Math.PI / 180
const EPS = 1e-5
export const directions = [
  { x: -1, y: 0, key: '左', arrow: '←' },
  { x: 1, y: 0, key: '右', arrow: '→' },
  { x: 0, y: 1, key: '上', arrow: '↑' },
  { x: 0, y: -1, key: '下', arrow: '↓' }
]

// Explicit configurations are group-local. Existing v0.1 scenes already
// describe the folded sofa's centre and the usable sleeping surface.
export function bedFor(data) {
  const custom = data.groups.find(g => g.kind === 'furniture' && g.bed)
  if (custom) return { ...custom.bed, id: custom.id }
  const f = data.friheten
  const sofa = data.groups.find(g => g.kind === 'furniture' && /弗瑞顿|FRIHETEN/i.test(g.name))
  if (!sofa || !f) return null
  return { id: sofa.id, center: [(f.bedWidth - f.depth)/2, 0],
    size: [f.bedWidth, f.bedLength], level: f.seatHeight, height: f.height }
}

// Retain in-plane part rotations. Enclose tilted legs, curved shapes and
// bevels conservatively in local boxes before applying the furniture yaw.
function localBox({pos, size, rot = [0,0,0]}) {
  const [rx,ry,rz] = rot.map(v => v*rad)
  const m = new Matrix4().makeRotationFromEuler(new Euler(rx,ry,0,'ZYX')).elements
  const half = [0,1,2].map(i => size.reduce((s,v,j)=>s+Math.abs(m[4*j+i])*v/2,0))
  return { pos, half, rz }
}

function worldBox(part, [x,y,z], yaw) {
  const {pos:[u,v,w], half:[a,b,h], rz} = part
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const i = Math.cos(yaw+rz), j = Math.sin(yaw+rz)
  return {x:x+c*u-s*v, y:y+s*u+c*v, z:z+w, a,b,h, i,j,
    hx:Math.abs(i)*a+Math.abs(j)*b, hy:Math.abs(j)*a+Math.abs(i)*b}
}

function bounds(boxes) {
  const axis = (key,half) => {
    let lo=Infinity, hi=-Infinity
    for(const b of boxes) {
      lo=Math.min(lo,b[key]-b[half])
      hi=Math.max(hi,b[key]+b[half])
    }
    return [(lo+hi)/2,(hi-lo)/2]
  }
  const [x,hx]=axis('x','hx'), [y,hy]=axis('y','hy'), [z,h]=axis('z','h')
  return {x,y,z,hx,hy,h}
}

function overlaps(a,b) {
  return Math.abs(a.x-b.x)<a.hx+b.hx-EPS &&
    Math.abs(a.y-b.y)<a.hy+b.hy-EPS && Math.abs(a.z-b.z)<a.h+b.h-EPS
}

// Distances t for which A + direction*t overlaps B. Intersect four open
// intervals (separating axes of both rectangles). Touching is permitted.
function sweep(a,b,dir) {
  if(Math.abs(a.z-b.z)>=a.h+b.h-EPS) return null
  let lo=-Infinity, hi=Infinity
  for(const r of [a,b]) for(let k=0;k<2;k++) {
    const i=k ? -r.j : r.i, j=k ? r.i : r.j
    const d=(b.x-a.x)*i+(b.y-a.y)*j
    const t=dir.x*i+dir.y*j
    const span=a.a*Math.abs(a.i*i+a.j*j)+a.b*Math.abs(a.i*j-a.j*i)
             + b.a*Math.abs(b.i*i+b.j*j)+b.b*Math.abs(b.i*j-b.j*i)
    if(Math.abs(t)<1e-10) {
      if(Math.abs(d)>=span-EPS)return null
    } else {
      lo=Math.max(lo,d/t-span/Math.abs(t))
      hi=Math.min(hi,d/t+span/Math.abs(t))
      if(hi-lo<=EPS)return null
    }
  }
  return {lo,hi}
}

function hits(a,b) {
  if(!overlaps(a.bounds,b.bounds))return false
  for(const p of a.boxes) for(const q of b.boxes) {
    if(!overlaps(p,q))continue
    const s=sweep(p,q,directions[1])
    if(s && s.lo < -EPS && s.hi > EPS)return true
  }
  return false
}

// Model the complement of the main rectangle and optional entry wing.
// Include gaps without wall meshes, so dragging past a wall still warns.
function perimeter(room) {
  const {width:w,length:l,entryEdge:e=w,step,entryEnd}=room
  const limit=1e8
  const parts=[]
  function add(x1,y1,x2,y2) {
    parts.push(localBox({pos:[(x1+x2)/2,(y1+y2)/2,0],size:[x2-x1,y2-y1,limit]}))
  }
  add(-limit,-limit,0,limit)
  add(e,-limit,limit,limit)
  add(0,-limit,e,0)
  add(0,l,e,limit)
  if(e>w) {
    add(w,0,e,step)
    add(w,entryEnd,e,l)
  }
  return {id:'@bounds', name:'房间边界', kind:'limit', pos:[0,0,0], yaw:0, parts}
}

// Conservatively enclose an X-tilted sash, including its off-centre hinge.
function tilted(parts,angle) {
  const c=Math.cos(angle),s=Math.sin(angle)
  return parts.map(({pos:[x,y,z],half:[a,b,h],rz})=>{
    const u=Math.abs(Math.cos(rz)),v=Math.abs(Math.sin(rz))
    const depth=v*a+u*b
    return {pos:[x,c*y-s*z,s*y+c*z],rz:0,half:[u*a+v*b,Math.abs(c)*depth+Math.abs(s)*h,Math.abs(s)*depth+Math.abs(c)*h]}
  })
}

// Test a drawer's entire translation analytically. For a hinged cabinet
// door, bound each angular interval by expanding the midpoint boxes by
// the longest possible arc swept by a corner. Only subdivide near contact.
function cabinetTravel(g,owner,others) {
  const [dx,dy,angle,tilt]=g.motion
  if(tilt||angle&&(dx||dy))return null
  const start=toWorld(motion(g,0),owner),yaw=start.yaw*rad
  const at=t=>g.parts.map(part=>worldBox(part,start.pos,yaw+angle*rad*t))
  const boxes=at(0)
  const z=bounds(boxes)
  const obstacles=others.filter(o=>o!==g&&o.id!==g.mount&&Math.abs(o.bounds.z-z.z)<o.bounds.h+z.h-EPS)
  const length=Math.hypot(dx,dy)
  let fraction=1,blocker=null
  if(!angle){
    if(!length)return null
    const a=owner.yaw*rad
    const dir={x:(dx*Math.cos(a)-dy*Math.sin(a))/length,y:(dx*Math.sin(a)+dy*Math.cos(a))/length}
    for(const other of obstacles)for(const p of boxes)for(const q of other.boxes){
      if(Math.abs(q.x-p.x)>p.hx+q.hx+Math.abs(dir.x)*length||
         Math.abs(q.y-p.y)>p.hy+q.hy+Math.abs(dir.y)*length)continue
      const hit=sweep(p,q,dir)
      if(!hit||hit.hi<=EPS||hit.lo>=fraction*length-EPS)continue
      fraction=Math.max(0,hit.lo/length)
      blocker=other
    }
  }else{
    const radii=g.parts.map(({pos:[x,y],half:[u,v]})=>Math.hypot(x,y)+Math.hypot(u,v))
    const maxRadius=Math.max(...radii)
    function visit(lo,hi,candidates){
      const mid=(lo+hi)/2, halfArc=Math.abs(angle)*rad*(hi-lo)/2
      const parts=at(mid)
      for(const [i,b] of parts.entries()){
        const pad=radii[i]*halfArc
        b.a+=pad;b.b+=pad
        b.hx+=pad*(Math.abs(b.i)+Math.abs(b.j))
        b.hy+=pad*(Math.abs(b.i)+Math.abs(b.j))
      }
      const envelope={boxes:parts,bounds:bounds(parts)}
      const possible=candidates.filter(o=>hits(envelope,o))
      if(!possible.length)return false
      if(halfArc*maxRadius<=.25){
        fraction=lo
        blocker=possible[0]
        return true
      }
      return visit(lo,mid,possible)||visit(mid,hi,possible)
    }
    visit(0,1,obstacles)
  }
  return {id:g.id,name:g.name,fraction,blocker:blocker?.name,blockerId:blocker?.id,
    total:Math.abs(angle)||length,unit:angle?'°':'mm'}
}

export function spaceChecker(data) {
  const bed=bedFor(data)
  const entries=data.groups.filter(g=>['furniture','wall','fixture','ceiling','prop','joint'].includes(g.kind))
    .map(g=>({...g,parts:g.parts.map(localBox)}))
  entries.push(perimeter(data.room))
  if(bed) {
    entries.push({id:'@bed',name:'沙发床预留区',kind:'bed',
      parts:[localBox({pos:[...bed.center,bed.height/2],size:[...bed.size,bed.height]})]})
  }
  const byId=new Map(entries.map(g=>[g.id,g]))
  function update(poses,preview=false) {
    const poseById=new Map(poses.map(p=>[p.id,p]))
    const entriesNow=entries.filter(g=>g.kind!=='bed'||preview)
    const conflicts=[]
    for(const g of entriesNow) {
      const target=g.kind==='bed'?byId.get(bed.id):g
      const local=poseById.get(target.id) || target
      g.mount=g.kind==='joint'?g.parent:g.kind==='prop'?local.parent:null
      const owner=poseById.get(g.mount) || byId.get(g.mount)
      const joint=g.kind==='joint'
      const {pos,yaw=0,pitch=0}=toWorld(joint?motion(g,local.open??0):local,owner)
      if(g.pitch0===pitch && g.yaw0===yaw && pos.every((p,i)=>p===g.last[i])) continue
      g.last=[...pos]
      g.yaw0=yaw
      g.pitch0=pitch
      const parts=pitch?tilted(g.parts,pitch*rad):g.parts
      g.boxes=parts.map(p=>worldBox(p,pos,yaw*rad))
      g.bounds=bounds(g.boxes)
    }
    const isBody=g=>['furniture','prop','bed'].includes(g.kind)||
      (g.kind==='joint'&&byId.get(g.mount)?.kind==='furniture')
    for(let i=0;i<entriesNow.length;i++) {
      for(let j=i+1;j<entriesNow.length;j++) {
        const a=entriesNow[i], b=entriesNow[j]
        if(!isBody(a)&&!isBody(b))continue
        if(b.kind==='bed'&&a.id===bed.id)continue
        if(a.kind==='joint'&&a.mount===b.id||b.kind==='joint'&&b.mount===a.id)continue
        if(a.kind==='joint'&&b.kind==='joint'&&a.mount===b.mount)continue
        if(!hits(a,b))continue
        const pair=[a,b]
        const isBed=b.kind==='bed'
        const ids=pair.filter(g=>isBody(g)&&g.kind!=='bed').map(g=>g.id)
        if(isBed)ids.push(bed.id)
        conflicts.push({ids,bed:isBed, names:pair.map(g=>g.name), limit:pair.some(g=>g.kind==='limit')})
      }
    }
    // Report a wall and its exterior boundary only once per item.
    const issues=conflicts.filter(c=>!(c.bed&&conflicts.some(other=>
      other.bed&&other.ids[0]===byId.get(c.ids[0]).mount))).filter(c=>!c.limit||!conflicts.some(other=>
      !other.limit&&other.ids.length===1&&other.ids[0]===c.ids[0]&&other.bed===c.bed))
    function travel(id) {
      const moving=[byId.get(id),...entriesNow.filter(g=>g.mount===id)]
      if(preview && id===bed?.id)moving.push(byId.get('@bed'))
      const rest=entriesNow.filter(g=>!moving.includes(g))
      return directions.map(dir=>{
        let free=Infinity, exit=0, blocker='', blockerId
        for(const m of moving)for(const g of rest) {
          if(dir.x ? Math.abs(m.bounds.y-g.bounds.y)>=m.bounds.hy+g.bounds.hy :
                     Math.abs(m.bounds.x-g.bounds.x)>=m.bounds.hx+g.bounds.hx)continue
          for(const p of m.boxes)for(const q of g.boxes) {
            if(dir.x ? Math.abs(p.y-q.y)>=p.hy+q.hy : Math.abs(p.x-q.x)>=p.hx+q.hx)continue
            const s=sweep(p,q,dir)
            if(!s || s.hi<=EPS)continue
            if(s.lo < -EPS)exit=Math.max(exit,s.hi)
            else if(s.lo<free) {free=Math.max(0,s.lo);blocker=g.name;blockerId=g.id}
          }
        }
        return {...dir,free,exit,blocker,blockerId}
      })
    }
    function free(id,pose) {
      const boxes=byId.get(id).parts.map(p=>worldBox(p,pose.pos,pose.yaw*rad))
      const proposed={boxes,bounds:bounds(boxes)}
      return !entriesNow.some(g=>g.id!==id&&hits(g,proposed))
    }
    const map=diameter=>clearances(data.room,entriesNow.flatMap(g=>g.boxes),diameter)
    // Compute the more expensive distance field only on explicit route checks.
    const field=()=>clearances(data.room,entriesNow.flatMap(g=>g.boxes.map(b=>({...b,label:g.name,kind:g.kind}))),1200,true)
    function opening(id) {
      const g=byId.get(id)
      if(g?.kind!=='joint'||byId.get(g.mount)?.kind!=='furniture')return null
      return cabinetTravel(g,poseById.get(g.mount)??byId.get(g.mount),entriesNow)
    }
    function plan(){
      return entriesNow.filter(g=>g.kind!=='limit'&&g.kind!=='ceiling').map(g=>({
        id:g.id,owner:g.kind==='bed'?bed.id:g.mount,kind:g.kind,boxes:g.boxes,
        name:g.name,bounds:g.bounds
      }))
    }
    function trace(id,t){
      const g=byId.get(id)
      const pose=toWorld(motion(g,t),poseById.get(g.mount)??byId.get(g.mount))
      return g.parts.map(p=>worldBox(p,pose.pos,pose.yaw*rad))
    }
    return {issues,travel,map,free,field,opening,plan,trace}
  }
  return {bed,update}
}

// Only propose straight shifts which clear every starting overlap, without
// crossing a new obstacle. Keep 20 mm beyond the overlap, round up to 10 mm.
export function suggestion(travel) {
  return travel.filter(d=>d.exit>0)
    .map(d=>({...d,mm:Math.ceil((d.exit+20-EPS)/10)*10}))
    .filter(d=>d.mm <= Math.min(d.free,3000))
    .sort((a,b)=>a.mm-b.mm)[0]
}

// Classify floor samples by the radius of a vertical cylinder that fits there.
// Restrict each part to its expanded AABB, then use the true oriented distance.
export function clearances(room, boxes, diameter, distances=false) {
  const width=room.entryEdge??room.width, height=room.length
  const step=Math.max(20, Math.max(width,height)/640)
  const cols=Math.ceil(width/step), rows=Math.ceil(height/step)
  const dx=width/cols, dy=height/rows, r=distances?Math.hypot(diameter,dx,dy)/2:diameter/2
  const cells=new Uint8Array(cols*rows).fill(2)
  const squared=distances?new Float64Array(cells.length).fill(Infinity):null
  for(const b of boxes) {
    if(b.z-b.h>=1900 || b.z+b.h<=0)continue
    const left=Math.max(0,Math.floor((b.x-b.hx-r)/dx))
    const right=Math.min(cols,Math.ceil((b.x+b.hx+r)/dx))
    const low=Math.max(0,Math.floor((b.y-b.hy-r)/dy))
    const high=Math.min(rows,Math.ceil((b.y+b.hy+r)/dy))
    for(let y=low;y<high;y++)for(let x=left;x<right;x++) {
      const index=y*cols+x
      if(!cells[index])continue
      const u=(x+.5)*dx-b.x, v=(y+.5)*dy-b.y
      const ax=Math.max(0,Math.abs(u*b.i+v*b.j)-b.a)
      const ay=Math.max(0,Math.abs(v*b.i-u*b.j)-b.b)
      const distance=ax*ax+ay*ay
      if(squared&&distance<squared[index])squared[index]=distance
      if(distance<r*r)cells[index]=distance===0?0:1
    }
  }
  const result={cols,rows,cells,width,height}
  if(!distances)return result
  // Along any edge between samples, squared clearance to a convex solid
  // can drop by at most edgeLength²/4 below the smaller endpoint value.
  // This bound also covers diagonal edges. Round down to whole cm later.
  const span=new Uint16Array(cells.length)
  for(let i=0;i<cells.length;i++){
    span[i]=Math.min(diameter,Math.floor(2*Math.sqrt(Math.max(0,squared[i]-(dx*dx+dy*dy)/4))+EPS))
  }
  function nearby(x,y){
    const names=new Map()
    for(const b of boxes){
      if(b.z-b.h>=1900||b.z+b.h<=0)continue
      const u=x-b.x,v=y-b.y
      const d=Math.hypot(Math.max(0,Math.abs(u*b.i+v*b.j)-b.a),Math.max(0,Math.abs(v*b.i-u*b.j)-b.b))
      if(d<(names.get(b.label)??Infinity))names.set(b.label,d)
    }
    const sorted=[...names].sort((a,b)=>a[1]-b[1])
    return sorted.filter(([,d])=>d<=sorted[0][1]+Math.max(dx,dy)*2).slice(0,2).map(([name])=>name)
  }
  const blocks=boxes.filter(b=>b.kind!=='limit'&&b.z-b.h<1900&&b.z+b.h>0)
  return {...result,span,nearby,blocks,limit:diameter}
}

// Move at most one small step per axis on release. Recheck after each step
// so snapping in a corner cannot introduce a new overlap on the other axis.
export function snapPose(checker,poses,id,preview=false,range=40) {
  const next=poses.map(p=>p.id===id?{...p,pos:[...p.pos]}:p)
  const target=next.find(p=>p.id===id)
  const state=()=>checker.update(next,preview)
  let current=state()
  if(current.issues.some(i=>i.ids.includes(id)))return null
  let changed=false
  for(const axis of [0,1]) {
    const moves=current.travel(id).slice(axis*2,axis*2+2).sort((a,b)=>a.free-b.free)
    const move=moves[0]
    if(move.free<.01||move.free>range)continue
    const prev=target.pos[axis]
    target.pos[axis]+=move.free*(axis?move.y:move.x)
    current=state()
    if(current.issues.some(i=>i.ids.includes(id))) {
      target.pos[axis]=prev
      current=state()
    }else changed=true
  }
  return changed?target:null
}
