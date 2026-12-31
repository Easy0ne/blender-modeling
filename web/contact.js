import * as T from 'three'

// Approximate the shadow immediately under a piece of furniture in its own
// millimetre coordinates. Raised components cast a wider, fainter shadow.
// Only the parts close to the floor contribute; the rest use scene lighting.
export function footprint(parts){
  const shapes=[]
  let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity
  for(const part of parts){
    const [rx,ry,rz]=(part.rot??[0,0,0]).map(T.MathUtils.degToRad)
    const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,0,'ZYX')).elements
    const [x,y,z]=part.pos
    const [a,b,h]=[0,1,2].map(i=>part.size.reduce((s,d,k)=>s+Math.abs(m[i+k*4])*d*.5,0))
    const lift=Math.max(0,z-h)
    if(lift>=360)continue
    const blur=16+lift*.31,c=Math.cos(rz),s=Math.sin(rz)
    const dx=Math.abs(c)*a+Math.abs(s)*b+blur*3
    const dy=Math.abs(s)*a+Math.abs(c)*b+blur*3
    left=Math.min(left,x-dx)
    right=Math.max(right,x+dx)
    bottom=Math.min(bottom,y-dy)
    top=Math.max(top,y+dy)
    const round=part.type==='box'?Math.min(a,b,part.r??0):Math.min(a,b)
    shapes.push({x,y,c,s,a,b,blur,round,opacity:.52*Math.exp(-lift/125)*(1-lift/360)})
  }
  if(!shapes.length)return null
  const width=right-left,height=top-bottom
  const step=Math.max(5,width/256,height/256)
  const cols=Math.ceil(width/step),rows=Math.ceil(height/step)
  const pixels=new Uint8Array(cols*rows)
  for(const {x,y,c,s,a,b,blur,round,opacity} of shapes){
    const rx=Math.abs(c)*a+Math.abs(s)*b+blur*3
    const ry=Math.abs(s)*a+Math.abs(c)*b+blur*3
    const x0=Math.max(0,Math.floor((x-rx-left)*cols/width))
    const x1=Math.min(cols,Math.ceil((x+rx-left)*cols/width))
    const y0=Math.max(0,Math.floor((y-ry-bottom)*rows/height))
    const y1=Math.min(rows,Math.ceil((y+ry-bottom)*rows/height))
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
      const dx=left+(i+.5)*width/cols-x,dy=bottom+(j+.5)*height/rows-y
      const u=Math.max(0,Math.abs(c*dx+s*dy)-a+round)
      const v=Math.max(0,Math.abs(c*dy-s*dx)-b+round)
      const d=Math.max(0,Math.sqrt(u*u+v*v)-round)/blur
      const k=j*cols+i
      pixels[k]=Math.max(pixels[k],Math.round(255*opacity*Math.exp(-.5*d*d)))
    }
  }
  return {pixels,cols,rows,left,bottom,width,height}
}

export function contactShadow(parts){
  const field=footprint(parts)
  if(!field)return null
  const {pixels,cols,rows,left,bottom,width,height}=field
  // AlphaMap samples the green channel (not red) in Three.js.
  const rgba=new Uint8Array(pixels.length*4)
  for(let i=0;i<pixels.length;i++)rgba[i*4+1]=pixels[i]
  const alphaMap=new T.DataTexture(rgba,cols,rows)
  alphaMap.magFilter=T.LinearFilter
  alphaMap.minFilter=T.LinearMipmapLinearFilter
  alphaMap.generateMipmaps=alphaMap.needsUpdate=true
  const mat=new T.MeshBasicMaterial({alphaMap,color:0x281d19,transparent:true,depthWrite:false})
  const mesh=new T.Mesh(new T.PlaneGeometry(width,height),mat)
  mesh.position.set(left+width/2,bottom+height/2,1.2)
  mesh.raycast=()=>{}
  mesh.userData.contact=true
  return mesh
}
