import {offset,projected} from './reference.js'

// Explicit selection contains roots only. Children keep their local poses.
export function roots(data,rows){
  const poses=new Map(rows.map(r=>[r.id,r]))
  return data.groups.filter(g=>g.kind==='furniture' ||
    g.kind==='prop'&&poses.get(g.id)?.parent===null&&Math.abs(poses.get(g.id).pos[2])<.01)
}

export function transform(rows,ids,{x=0,y=0,angle=0}){
  if(![x,y,angle].every(Number.isFinite))throw Error('请填入有效的移动量和角度')
  if(!ids.size)return rows
  const pivot=rows.find(r=>r.id===ids.values().next().value)
  const [u,v]=pivot.pos
  const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return rows.map(r=>{
    if(!ids.has(r.id))return r
    if(!r.pos||r.parent)throw Error('只可移动独立家具与落地物品')
    const dx=r.pos[0]-u,dy=r.pos[1]-v
    return {...r,pos:[u+x+c*dx-s*dy,v+y+s*dx+c*dy,r.pos[2]],yaw:r.yaw+angle}
  })
}

// Offsets to either a wall line or the extreme of a stationary reference.
// Furniture uses its closed outline. Loose floor items use local bounds.
export function measure(rows,ids,outlines,axis,sign,reference){
  const points=r=>projected(outlines.get(r.id),r)
  let at=reference
  if(typeof at==='string'){
    if(ids.has(at))throw Error('参照家具不能一起移动')
    const target=rows.find(r=>r.id===at)
    at=-sign*offset(points(target),axis,['',0,-sign])
  }
  const line=['',at,sign]
  const body=rows.filter(r=>ids.has(r.id)).flatMap(points)
  const nearest=body.reduce((a,b)=>sign*b[axis]<sign*a[axis]?b:a)
  return {at,axis,sign,nearest,gap:offset(body,axis,line)}
}

export function align(rows,ids,outlines,move,{axis,sign,reference,gap,straight=false}){
  if(!ids.size||!Number.isFinite(gap)||gap<0||gap>100000)throw Error('请选择物品，留缝须在 0 到 100000 毫米之间')
  const next={...move}
  if(straight){
    const yaw=rows.find(r=>r.id===ids.values().next().value).yaw
    next.angle=90*Math.round((yaw+move.angle)/90)-yaw
  }
  const current=measure(transform(rows,ids,next),ids,outlines,axis,sign,reference)
  next[axis?'y':'x']+=sign*(gap-current.gap)
  return next
}
