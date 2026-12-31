import {contactShadow} from './contact.js'
import * as T from 'three'
import {sunDirection} from './sun.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Bake each component in the shared Z-up millimetre frame before batching.
// XYZ in the input means rotate X first; the equivalent Three.js order is ZYX.
const deg = T.MathUtils.degToRad
function geometry(p,profiles) {
  const [x,y,z]=p.size
  let g
  if(p.profile){
    const {vertices,faces}=profiles[p.profile]
    g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices.flat(),3))
    g.setAttribute('uv',new T.Float32BufferAttribute(vertices.flatMap(([,y,z])=>[y+.5,z+.5]),2))
    g.setIndex(faces.flat())
    g.scale(x,y,z)
    g.computeVertexNormals()
  }else if(p.type==='box') g=p.r>0 ? new RoundedBoxGeometry(x,y,z,p.r>22?2:1,p.r) : new T.BoxGeometry(x,y,z)
  else if(p.type==='cylinder') g=new T.CylinderGeometry(.5,.5,1,20).rotateX(Math.PI/2).scale(x,y,z)
  else if(p.type==='sphere') g=new T.SphereGeometry(.5,20,12).scale(x,y,z)
  else throw Error('未知形体 '+p.type)
  if(g.index) g=g.toNonIndexed()
  // Keep physical texture scale consistent across cut tiles and different cushions.
  if(p.zone||['wood','tile','fabric','linen','plaid','satin','quilt','plaster'].includes(p.mat)){
    const {uv,position,normal}=g.attributes
    const period={wood:640,tile:1760,plaster:190,plaid:400,fabric:270,linen:320,quilt:52,satin:270}[p.mat]??640
    for(let i=0;i<uv.count;i++){
      const side=Math.abs(normal.getX(i))>.65
      const top=Math.abs(normal.getZ(i))>.65
      const u=(side?position.getY(i):position.getX(i))+p.pos[side?1:0]
      const v=(top?position.getY(i):position.getZ(i))+p.pos[top?1:2]
      // Offset separate slabs, so a vein stops at a grout line.
      const tile=p.mat==='tile'
      const wood=p.mat==='wood'||p.zone==='cabinet'
      // Slightly different grain phase on adjoining boards and panels.
      uv.setXY(i,u/period+(tile?p.pos[1]/839:wood?p.pos[1]/907:0),
        v/period+(tile?p.pos[0]/491:wood?p.pos[0]/473:0))
    }
  }
  const c=new T.Color(p.color), arr=new Float32Array(g.attributes.position.count*3)
  for(let i=0;i<arr.length;i+=3)c.toArray(arr,i)
  g.setAttribute('color',new T.BufferAttribute(arr,3))
  return g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...p.rot.map(deg),'ZYX'))).translate(...p.pos)
}
// Warp and weft alternate their over/under order. The yarn density and
// irregularity are stable at every quality setting and stay in object space.
function weaveMap(tag){
  const n=256,data=new Uint8Array(n*n*4)
  const stride=tag==='linen'?8:4
  let seed=7
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    seed=(seed*16807)%2147483647
    const u=2*Math.PI*i/n,v=2*Math.PI*j/n
    const x=(i+.26*Math.sin(v*7))/stride,y=(j+.19*Math.sin(u*5))/stride
    const over=(Math.floor(x)+Math.floor(y))&1
    const yarn=.5-.5*Math.cos(2*Math.PI*(over?x:y))
    const nap=6*Math.sin(3*u+Math.sin(v*3))+5*Math.sin(5*v+2*Math.cos(2*u))
    const stripe=tag==='plaid'?((i>>6)%2+(j>>6)%2)*38:0
    const value=189+yarn*36+over*6+20*seed/2147483647+nap-stripe
    const k=(j*n+i)*4
    data[k]=data[k+1]=data[k+2]=Math.min(255,value)
    data[k+3]=255
  }
  const tex=new T.DataTexture(data,n,n)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=tex.needsUpdate=true
  if(tag!=='plaid')tex.repeat.set(2,2)
  return tex
}
// Periodic wood grain and stone mottling. Shared mipmapped textures keep
// material detail independent of mesh complexity and require no downloads.
function grainMap(wood) {
  const size=512, pixels=new Uint8Array(size*size*4)
  const {sin,cos,PI}=Math
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i*2*PI/size,v=j*2*PI/size
    const band=sin(u*3+cos(v*2))+sin(v*4+sin(u*5))+.6*cos(u*11+v*7)
    const growth=u*21+3.3*sin(2*u+sin(v))+.8*sin(5*u+v)+.27*band
    const line=sin(growth)+.54*cos(growth*2)+.29*sin(growth*7+v)
    const drift=.09*sin(23*u+19*v+band)+.05*cos(47*u-38*v)+.024*sin(92*u+81*v)
    const veins=sin(3*u-4*v+sin(2*u+v)+.6*band+drift)
    const crack=sin(4*u+5*v+1.4*band+2*drift)
    const n=wood?229+14*line+6*sin(13*u+band)+5*band+4*sin(176*u+5*sin(3*v+growth)):
      209+10*band+7*sin(3*band+u)+34*drift+67*Math.exp(-180*veins*veins)+30*Math.exp(-430*crack*crack)
    const k=(j*size+i)*4
    pixels[k]=pixels[k+1]=pixels[k+2]=Math.min(255,n)
    pixels[k+3]=255
  }
  const map=new T.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}
function quiltMap(){
  const n=128,buf=new Uint8Array(n*n*4)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=(j*n+i)*4
    const v=Math.min(Math.cos(2*Math.PI*(i+j)/n),Math.cos(2*Math.PI*(i-j)/n))
    buf[k]=buf[k+1]=buf[k+2]=218+36*v
    buf[k+3]=255
  }
  const t=new T.DataTexture(buf,n,n)
  t.wrapS=t.wrapT=T.RepeatWrapping
  t.magFilter=T.LinearFilter
  t.minFilter=T.LinearMipmapLinearFilter
  t.generateMipmaps=t.needsUpdate=true
  return t
}

// Only visible in interior views. No geometry or distances implied outside.
export function skyDome(scene){
  const geo=new T.SphereGeometry(30000,48,80)
  const verts=geo.attributes.position,colors=[]
  const stops=[[-1,'#798981'],[-.1,'#b3c3be'],[.03,'#fff9e9'],[.17,'#daefff'],[.62,'#75afe0'],[1,'#75afe0']]
  for(let i=0;i<verts.count;i++){
    const h=verts.getY(i)/30000
    const n=Math.max(1,stops.findIndex(([lo])=>lo>=h))
    const [lo,a]=stops[n-1],[hi,b]=stops[n]
    colors.push(...new T.Color(a).lerp(new T.Color(b),(h-lo)/(hi-lo)).toArray())
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true,depthWrite:false}))
  mesh.renderOrder=-10
  scene.add(mesh)
  return (camera,visible,day)=>{
    mesh.visible=visible
    if(visible){
      mesh.position.copy(camera.position)
      mesh.material.color.set(day?0xffffff:0x1b2834)
    }
  }
}

export function model(data,scene) {
  const root=new T.Group()
  scene.add(root)
  root.rotation.x=-Math.PI/2
  const materials=new Map(), groups=[], movable=[], noise=weaveMap('fabric')
  function standard(tag){
    if(!materials.has(tag)){
      const metal=tag==='metal', glass=tag==='glass'||tag==='glazing'
      const params={vertexColors:true,roughness:metal?.38:.86,metalness:metal?.16:0}
      if(tag==='wood'||tag==='tile'){
        const wood=tag==='wood',map=grainMap(wood)
        Object.assign(params,{map,roughnessMap:map,roughness:wood?.51:.32})
        if(wood)Object.assign(params,{bumpMap:map,bumpScale:.55})
      }
      const cloth=['fabric','plaid','satin','linen'].includes(tag)
      if(cloth){
        const map=tag==='plaid'||tag==='linen'?weaveMap(tag):noise
        Object.assign(params,{map,bumpMap:map,bumpScale:.85,roughness:tag==='satin'?.42:.86,
          sheen:tag==='satin'?.31:.13,sheenColor:0xe0d8c9,sheenRoughness:.58})
      }
      if(tag==='mirror')Object.assign(params,{color:0x819698,roughness:.18,metalness:.32})
      if(tag==='plaster')Object.assign(params,{bumpMap:noise,bumpScale:.34,roughness:.83})
      if(tag==='quilt'){
        const map=quiltMap()
        Object.assign(params,{map,bumpMap:map,bumpScale:5})
      }
      if(tag==='keys'||tag==='lacquer')params.roughness=tag==='keys'?.34:.45
      if(glass)Object.assign(params,{opacity:.42,transparent:true,depthWrite:false})
      if(tag==='light')Object.assign(params,{emissive:0xffecc8,emissiveIntensity:.8})
      materials.set(tag,cloth?new T.MeshPhysicalMaterial(params):new T.MeshStandardMaterial(params))
      materials.get(tag).userData.finish=tag
    }
    return materials.get(tag)
  }
  const changes=[],variants=new Map()
  function finish(mesh,zone,tone){
    const original=mesh.material
    changes.push(values=>{
      const option=data.finishBook.zones[zone].choices[values[zone]]
      const key=[zone,values[zone],tone].join('/')
      if(option&&!variants.has(key)){
        const mat=standard(option.mat).clone()
        mat.vertexColors=false
        mat.color.set(option.color).multiplyScalar(tone)
        variants.set(key,mat)
      }
      const next=option?variants.get(key):original
      // A collision highlight has its own material. Keep its base in sync
      // even when this mesh is temporarily detached (the folded sofa).
      const state=mesh.userData
      if(state.normal){
        state.normal=next
        state.alert.copy(next)
        state.alert.needsUpdate=true
        state.alert.emissive.setHex(0xe03c1a)
        state.alert.emissiveIntensity=.65
        if(mesh.material===state.alert)return
      }
      mesh.material=next
    })
  }
  for(const g of data.groups) {
    const node=new T.Group()
    node.name=g.id
    if(g.kind==='study')node.visible=false
    let largest=0,swatch='#b5b8b0'
    function buildMeshes(source){
      const meshes=[]
      const byMat=new Map()
      for(const p of source){
        const {mat:tag,zone,tone=1}=p
        const key=JSON.stringify([tag,zone,tone])
        if(!byMat.has(key))byMat.set(key,{tag,zone,tone,parts:[]})
        byMat.get(key).parts.push(geometry(p,data.profiles))
        const volume=p.size.reduce((a,b)=>a*b)
        if(volume>largest){largest=volume;swatch=p.color}
      }
      for(const {tag,zone,tone,parts} of byMat.values()){
        const mesh=new T.Mesh(mergeGeometries(parts),standard(tag))
        if(zone)finish(mesh,zone,tone)
        mesh.castShadow=!['floor','ceiling'].includes(g.kind)&&!['glass','glazing'].includes(tag)
        mesh.receiveShadow=true
        meshes.push(mesh)
      }
      return meshes
    }
    const closed=buildMeshes(g.parts)
    node.add(...closed)
    const bounds=new T.Box3().setFromObject(node)
    const item={...g,node,swatch,bounds,parts:undefined}
    if(g.plankParts){
      let planks=null
      changes.push(values=>{
        const wood=data.finishBook.zones.floor.choices[values.floor]?.mat==='wood'
        if(wood&&!planks)planks=buildMeshes(g.plankParts)
        if(wood===!!closed[0].parent){
          node.remove(...(wood?closed:planks))
          node.add(...(wood?planks:closed))
        }
      })
    }
    if(g.kind==='furniture'){
      const contact=contactShadow(g.parts)
      if(contact){
        closed.push(contact)
        node.add(contact)
      }
    }
    if(g.bedParts){
      const open=buildMeshes(g.bedParts)
      const closedBox=bounds.clone(),openBox=new T.Box3()
      for(const mesh of open)openBox.expandByObject(mesh)
      const contact=contactShadow(g.bedParts)
      if(contact)open.push(contact)
      // Keep the same object, attachments and coordinate frame. Detached
      // meshes cannot intercept clicks or ruler rays from the other state.
      item.previewBed=enabled=>{
        node.remove(...(enabled?closed:open))
        node.add(...(enabled?open:closed))
        item.bounds.copy(enabled?openBox:closedBox)
        item.warning=undefined
      }
    }
    if(['furniture','joint','prop'].includes(g.kind))movable.push(item)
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
  function showFinishes(values){
    for(const change of changes)change(values)
  }
  return {groups,movable,root,materials,showFinishes}
}

// Cutaway views hide the shell for picking and viewing. In directional
// sunlight its opaque parts must still shade the room, even in plan view.
export function shellShadows(groups,root) {
  const material=new T.MeshBasicMaterial({colorWrite:false,depthWrite:false})
  const shell=groups.filter(g=>g.kind==='wall'||g.wall||g.kind==='ceiling').map(g=>{
    const proxy=new T.Group(),opaque=g.node.children.filter(m=>m.isMesh&&!m.material.transparent)
    for(const mesh of opaque){
      const shadow=new T.Mesh(mesh.geometry,material)
      shadow.castShadow=true
      shadow.raycast=()=>{}
      proxy.add(shadow)
    }
    root.add(proxy)
    return {g,proxy,opaque}
  })
  return enabled=>{
    for(const {g,proxy,opaque} of shell){
      if(g.kind==='ceiling')for(const m of opaque)m.castShadow=enabled
      proxy.visible=enabled&&!g.node.visible
      if(proxy.visible){
        proxy.position.copy(g.node.position)
        proxy.quaternion.copy(g.node.quaternion)
      }
    }
  }
}

export function lighting(scene,{room,lights=[]},materials) {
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
  const hemisphere=new T.HemisphereLight()
  scene.add(sun,sun.target,fill,hemisphere)
  // Only the key light casts a shadow map. Secondary bulbs give local
  // highlights with inverse-square falloff in the scene's millimetre units.
  const fixtures=lights.map(({key,pos:[x,y,z]})=>{
    // Aim the daylight source inward. A point light beside the glazing
    // would put a bright disk on the glass even with no direct sunlight.
    const bulb=key==='window'?new T.SpotLight():new T.PointLight()
    bulb.position.set(x,z,-y)
    if(bulb.isSpotLight){
      bulb.target.position.set(w/2,840,-(room.step??l)/2)
      bulb.angle=1.43
      bulb.penumbra=.65
      scene.add(bulb.target)
    }
    scene.add(bulb)
    return {key,bulb}
  })
  const ground=new T.Mesh(new T.PlaneGeometry(55000,55000),new T.ShadowMaterial({color:0x483b31,opacity:.13}))
  ground.rotation.x=-Math.PI/2
  ground.position.y=-112
  ground.receiveShadow=true
  scene.add(ground)
  function resolution(size){
    if(size===sun.shadow.mapSize.x)return
    sun.shadow.mapSize.set(size,size)
    sun.shadow.map?.dispose()
    sun.shadow.map=null
  }
  function relight({lamp,sky,web,emission,sun:beam,soft=0}){
    const day=!emission
    ground.visible=!beam
    if(beam)sun.position.copy(sun.target.position).addScaledVector(new T.Vector3(...sunDirection(beam)),l*2)
    else sun.position.set(day ? w*.35 : w*.9,day ? 5600 : 8800,day ? 8100 : -l*.21)
    sun.color.set(beam?.color??(day?sky:lamp))
    // Keep one depth map. Increase PCF spread while the sun fades into
    // a wide sky fill. Bounced light is independent of the selected azimuth.
    sun.intensity=web.key
    sun.shadow.radius=beam?1+soft*6:2.5
    fill.intensity=day ? .42+soft*.86 : .21
    fill.position.set(day?0:1,1,day?1:-1)
    fill.color.set(day?sky:lamp)
    hemisphere.intensity=web.ambient+soft*.50+(fixtures.length?0:1.4)
    hemisphere.color.set(day?sky:lamp)
    hemisphere.groundColor.set(0xd7c5b9)
    for(const {key,bulb} of fixtures){
      bulb.color.set(key==='window'?sky:lamp)
      bulb.intensity=1e6*(key==='window'?web.window:web.bulb*({main:1,desk:.51,entry:.19}[key]??0))
    }
    const light=materials.get('light')
    if(light){
      light.emissive.set(lamp)
      light.emissiveIntensity=emission*.27
    }
    for(const tag of ['glass','glazing']){
      const glass=materials.get(tag)
      if(!glass)continue
      glass.opacity=tag==='glazing'?(day?.13:.37):(day?.44:.93)
      glass.color.set(day?0xffffff:0x445263)
    }
  }
  return {relight,resolution}
}
