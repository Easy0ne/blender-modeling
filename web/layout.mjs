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

// Rotated local bounds may be asymmetric when the prop's origin is off centre.
export function surfaceLimits([x0,y0,x1,y1],[w,d],yaw) {
  const a=yaw*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  const xs=[],ys=[]
  for(const x of [x0,x1])for(const y of [y0,y1]){
    xs.push(x*c-y*s)
    ys.push(x*s+y*c)
  }
  return [-w/2-Math.min(...xs),w/2-Math.max(...xs),-d/2-Math.min(...ys),d/2-Math.max(...ys)]
}

function refit({pos,yaw},footprint,surface) {
  const bounds=surfaceLimits(footprint,surface,yaw)
  function fit(value,lo,hi) {
    if(lo>hi+1e-6)throw Error('物品超出新版台面，请在原方案中先解除跟随')
    const inset=Math.min(6,(hi-lo)/2)
    return value<lo ? lo+inset : value>hi ? hi-inset : value
  }
  return [fit(pos[0],bounds[0],bounds[1]),fit(pos[1],bounds[2],bounds[3]),surface[2]]
}

// Only canonical zone/choice IDs may travel with the layout. No shader code,
// arbitrary material parameters or texture URLs come from an imported file.
export function readFinishes(book,values={}){
  if(!values||typeof values!=='object'||Array.isArray(values))throw Error('材质清单无效')
  const zones=book?.zones??{},has=(obj,id)=>Object.prototype.hasOwnProperty.call(obj,id)
  for(const [zone,key] of Object.entries(values)){
    if(!has(zones,zone)||typeof key!=='string'||!has(zones[zone].choices,key))throw Error('材质选项无效')
  }
  return Object.fromEntries(Object.keys(zones).filter(k=>has(values,k)).map(k=>[k,values[k]]))
}

export function layoutSchema(data,key) {
  const items=data.groups.filter(g=>['furniture','prop','joint'].includes(g.kind))
  const props=items.filter(g=>g.kind!=='furniture')
  const version=props.length?2:1
  const supports=new Map(items.filter(g=>g.kind==='furniture'&&g.surface).map(g=>[g.id,g.surface]))
  const revision=doc=>doc.version===version&&doc.scene!==key&&data.surfaceRevisions?.find(r=>r.scene===doc.scene)
  const legacy=doc=>doc.version===1&&data.previous?.includes(doc.scene)
  const compatible=doc=>doc.version===version&&data.compatible?.includes(doc.scene)
  function read(doc,allowLegacy=false) {
    if(doc?.units!=='mm'||!Array.isArray(doc.groups))throw Error('布局格式或单位无效')
    readFinishes(data.finishBook,doc.finishes)
    const change=allowLegacy&&revision(doc)
    let rows=doc.groups
    if(allowLegacy&&legacy(doc))rows=[...rows,...props.map(original)]
    else if(doc.version!==version||(doc.scene!==key&&!change&&!(allowLegacy&&compatible(doc))))throw Error('场景或布局版本不匹配')
    const extra=data.layoutAdditions
    if(allowLegacy && doc.version===2 && doc.scene!==key && extra?.scenes.includes(doc.scene))
      rows=[...rows,...items.filter(g=>extra.ids.includes(g.id)).map(original)]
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
        const next=parent&&change?.parents?.includes(parent)?refit(row,g.footprint,supports.get(parent)):[...pos]
        return {id,pos:next,yaw,parent}
      }
      return {id,pos:[...pos],yaw}
    })
  }
  return {version,read,legacy,revision}
}
