import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Bake each component in the shared Z-up millimetre frame before batching.
// XYZ in the input means rotate X first; the equivalent Three.js order is ZYX.
const deg = T.MathUtils.degToRad
function geometry(p) {
  const [x,y,z]=p.size
  let g
  if(p.type==='box') g=p.r>0 ? new RoundedBoxGeometry(x,y,z,p.r>22?2:1,p.r) : new T.BoxGeometry(x,y,z)
  else if(p.type==='cylinder') g=new T.CylinderGeometry(.5,.5,1,20).rotateX(Math.PI/2).scale(x,y,z)
  else if(p.type==='sphere') g=new T.SphereGeometry(.5,20,12).scale(x,y,z)
  else throw Error('未知形体 '+p.type)
  if(g.index) g=g.toNonIndexed()
  const c=new T.Color(p.color), arr=new Float32Array(g.attributes.position.count*3)
  for(let i=0;i<arr.length;i+=3)c.toArray(arr,i)
  g.setAttribute('color',new T.BufferAttribute(arr,3))
  return g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...p.rot.map(deg),'ZYX'))).translate(...p.pos)
}
function noiseMap() {
  const a=new Uint8Array(128*128*4)
  let seed=7
  for(let i=0;i<a.length;i+=4) {
    seed=(seed*16807)%2147483647
    a[i]=a[i+1]=a[i+2]=183+72*seed/2147483647
    a[i+3]=255
  }
  const tex=new T.DataTexture(a,128,128)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=tex.needsUpdate=true
  tex.repeat.set(3,3)
  return tex
}
// Periodic wood grain and stone mottling. Shared mipmapped textures keep
// material detail independent of mesh complexity and require no downloads.
function grainMap(wood) {
  const size=256, pixels=new Uint8Array(size*size*4)
  const {sin,cos,PI}=Math
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i*2*PI/size,v=j*2*PI/size
    const band=sin(u*3+cos(v*2))+sin(v*4+sin(u*5))+.6*cos(u*11+v*7)
    const line=sin(u*38+2*sin(u*6+v)+.7*band)
    const n=wood?240+7*line+4*sin(13*u+band)+3*band:243+4*band+4*sin(3*band+u)
    const k=(j*size+i)*4
    pixels[k]=pixels[k+1]=pixels[k+2]=Math.min(255,n)
    pixels[k+3]=255
  }
  const map=new T.DataTexture(pixels,size,size)
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}
function shadowMap() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=128
  const ctx=canvas.getContext('2d')
  ctx.filter='blur(8px)'
  ctx.fillStyle='#ffffff'
  ctx.fillRect(19,19,90,90)
  return new T.CanvasTexture(canvas)
}

export function model(data,scene) {
  const root=new T.Group()
  scene.add(root)
  root.rotation.x=-Math.PI/2
  const materials=new Map(), groups=[], movable=[], noise=noiseMap()
  const contact=new T.MeshBasicMaterial({map:shadowMap(),color:0x382318,opacity:.23,transparent:true,depthWrite:false})
  for(const g of data.groups) {
    const node=new T.Group()
    node.name=g.id
    const byMat=new Map()
    let largest=0,swatch='#b5b8b0'
    for(const p of g.parts){
      if(!byMat.has(p.mat)) byMat.set(p.mat,[])
      byMat.get(p.mat).push(geometry(p))
      const volume=p.size.reduce((a,b)=>a*b)
      if(volume>largest){largest=volume;swatch=p.color}
    }
    for(const [tag,parts] of byMat){
      if(!materials.has(tag)){
        const metal=tag==='metal', glass=tag==='glass'
        const params={vertexColors:true,roughness:metal?.38:.86,metalness:metal?.16:0}
        if(tag==='wood'||tag==='tile')Object.assign(params,{map:grainMap(tag==='wood'),roughness:tag==='wood'?.52:.31})
        if(tag==='fabric')Object.assign(params,{map:noise,bumpMap:noise,bumpScale:2.5})
        if(glass)Object.assign(params,{opacity:.42,transparent:true,depthWrite:false})
        if(tag==='light')Object.assign(params,{emissive:0xffecc8,emissiveIntensity:.8})
        materials.set(tag,new T.MeshStandardMaterial(params))
      }
      const mesh=new T.Mesh(mergeGeometries(parts),materials.get(tag))
      mesh.castShadow=!['floor','ceiling'].includes(g.kind)&&tag!=='glass'
      mesh.receiveShadow=true
      node.add(mesh)
    }
    const bounds=new T.Box3().setFromObject(node)
    const item={...g,node,swatch,bounds,parts:undefined}
    if(['furniture','joint','prop'].includes(g.kind))movable.push(item)
    if(g.kind==='furniture'){
      const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
      const shadow=new T.Mesh(new T.PlaneGeometry(size.x*1.22+90,size.y*1.22+90),contact)
      shadow.position.set(center.x,center.y,2)
      shadow.raycast=()=>{}
      node.add(shadow)
    }
    groups.push(item)
    node.userData.item=item
    node.position.fromArray(g.pos)
    node.rotation.z=deg(g.yaw)
    root.add(node)
  }
  for(const g of movable) {
    if(g.parent)groups.find(owner=>owner.id===g.parent).node.add(g.node)
  }
  root.updateMatrixWorld()
  return {groups,movable,root}
}

export function lighting(scene,room) {
  const {width:w,length:l}=room
  const sun=new T.DirectionalLight(0xffedd2,1.57)
  sun.position.set(-1800,8800,3400)
  sun.target.position.set(w/2,0,-l/2)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-l,right:l,bottom:-l,top:l,near:10,far:l*4})
  sun.shadow.normalBias=4
  sun.shadow.bias=-.00019
  const fill=new T.DirectionalLight(0xcce2ff,.65)
  fill.position.set(1,1,-1)
  scene.add(sun,sun.target,fill,new T.HemisphereLight(0xfffbf4,0xe1d7cc,2.05))
  const ground=new T.Mesh(new T.PlaneGeometry(55000,55000),new T.ShadowMaterial({color:0x483b31,opacity:.13}))
  ground.rotation.x=-Math.PI/2
  ground.position.y=-112
  ground.receiveShadow=true
  scene.add(ground)
}
