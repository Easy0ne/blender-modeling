// Shared by the browser and the Node launcher. Furniture uses world mm;
// props have a single optional support, joints store only a fraction of travel.
export function original(g) {
  if(g.kind==='joint')return {id:g.id,open:0}
  const row={id:g.id,pos:[...g.pos],yaw:g.yaw}
  if(g.kind==='prop')row.parent=g.parent
  return row
}

export function motion(g,open) {
  const [dx,dy,angle,tilt]=g.motion
  const [x,y,z]=g.pos
  return {pos:[x+dx*open,y+dy*open,z],yaw:g.yaw+angle*open,pitch:tilt*open}
}

export function toWorld(p,owner) {
  if(!owner)return p
  const a=owner.yaw*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  const [x,y,z]=p.pos,[u,v,w]=owner.pos
  return {...p,pos:[u+c*x-s*y,v+s*x+c*y,w+z],yaw:p.yaw+owner.yaw}
}

export function layoutSchema(data,key) {
  const items=data.groups.filter(g=>['furniture','prop','joint'].includes(g.kind))
  const props=items.filter(g=>g.kind!=='furniture')
  const version=props.length?2:1
  const supports=new Set(items.filter(g=>g.kind==='furniture'&&g.surface).map(g=>g.id))
  const legacy=doc=>doc.version===1&&data.previous?.includes(doc.scene)
  const compatible=doc=>doc.version===version&&data.compatible?.includes(doc.scene)
  function read(doc,allowLegacy=false) {
    if(doc?.units!=='mm'||!Array.isArray(doc.groups))throw Error('布局格式或单位无效')
    let rows=doc.groups
    if(allowLegacy&&legacy(doc))rows=[...rows,...props.map(original)]
    else if(doc.version!==version||(doc.scene!==key&&!(allowLegacy&&compatible(doc))))throw Error('场景或布局版本不匹配')
    const map=new Map(rows.map(row=>[row.id,row]))
    if(map.size!==items.length||rows.length!==items.length)throw Error('物品清单不完整或重复')
    return items.map(g=>{
      const id=g.id, row=map.get(id)
      if(!row)throw Error('找不到对应物品')
      if(g.kind==='joint'){
        if(!Number.isFinite(row.open)||row.open<0||row.open>1)throw Error('开合超出范围')
        return {id,open:row.open}
      }
      const {pos,yaw,parent}=row
      if(!Array.isArray(pos)||pos.length!==3||![...pos,yaw].every(v=>Number.isFinite(v)&&Math.abs(v)<1e6))
        throw Error('位置或角度无效')
      if(g.kind==='prop'){
        if(parent!==null&&(g.floorOnly||!supports.has(parent)))throw Error('关联的台面无效')
        return {id,pos:[...pos],yaw,parent}
      }
      return {id,pos:[...pos],yaw}
    })
  }
  return {version,read,legacy}
}
