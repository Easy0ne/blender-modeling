// The outline is a conservative polygon of the closed body, in local mm.
// Reference lines [label, coordinate, inward sign] extend beyond wall ends.
export function projected(outline,{pos:[x,y],yaw}){
  const a=yaw*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return outline.map(([u,v])=>[x+c*u-s*v,y+s*u+c*v])
}

export function offset(points,axis,[,at,sign]){
  return Math.min(...points.map(p=>sign*(p[axis]-at)))
}

export function locate(outline,pose,lines,values){
  const points=projected(outline,pose)
  const pos=[...pose.pos]
  for(const [axis,line] of lines.entries()){
    const mm=values[axis]
    if(mm===null)continue
    if(!Number.isFinite(mm)||mm<0||mm>100000)throw Error('距离须在 0 至 100000 毫米之间')
    pos[axis]+=line[2]*(mm-offset(points,axis,line))
  }
  return {...pose,pos}
}

// Prefer a wall facing the furniture to a closer extension of a recessed wall.
export function orderedPlanes(planes,axis,points,room){
  const {width,length,step,entryEnd}=room
  function rank(line){
    const distance=offset(points,axis,line),at=line[1]
    if(distance<-.001)return [2,-distance]
    const faces=points.some(([x,y])=>{
      if(axis===1)return at===0||at===length?x<=width:x>=width
      if(at===0)return true
      const insideEntry=y>step&&y<entryEnd
      return at===width?!insideEntry:insideEntry
    })
    return [faces?0:1,distance]
  }
  return [...planes].sort((a,b)=>{
    const [i,u]=rank(a),[j,v]=rank(b)
    return i-j||u-v
  })
}
