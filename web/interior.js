import {windowReflection} from './glazing.js'
import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'

// Store a seat or detail camera's local offset in the rest pose. Applying only the change in yaw
// preserves the occupant's own pan and tilt while changing layouts.
export function seatTracker(view,owner,camera){
  const rest=T.MathUtils.degToRad(owner.yaw)
  const eye=new T.Vector3(...view.eye).sub(new T.Vector3(...owner.pos))
  const up=new T.Vector3(0,0,1)
  let previous=rest
  return height=>{
    const {position,rotation}=owner.node
    const point=eye.clone().applyAxisAngle(up,rotation.z-rest).add(position)
    camera.position.set(point.x,view.follow?point.z:height,-point.y)
    camera.rotateOnWorldAxis(T.Object3D.DEFAULT_UP,rotation.z-previous)
    previous=rotation.z
  }
}

// The study never enters layout, picking, clearance or walk calculations.
export function setBalcony(groups,base,depth){
  for(const g of groups){
    if(g.kind!=='study')continue
    g.node.visible=depth>0
    if(g.role==='span')g.node.scale.y=depth?depth/base:1
    if(g.role==='edge')g.node.position.y=g.pos[1]+(depth?base-depth:0)
  }
}

export function displayScale(quality,width,height,deviceScale){
  const [cap,budget]={fast:[1,950000],normal:[1.5,2200000],fine:[1.75,4000000]}[quality]
  return Math.min(deviceScale,cap,Math.sqrt(budget/Math.max(1,width*height)))
}

// One clipped low-resolution reflection, only in the settled interior pass.
// The floor's actual tile faces mask the overlay, including cut tiles and grout.
export function floorPolish(scene,groups,renderer){
  if(!renderer.extensions.has('EXT_color_buffer_float'))return ()=>{}
  const windowPass=windowReflection(scene,groups)
  const floor=groups.find(g=>g.kind==='floor')
  const owner=groups.find(g=>g.mirror)
  const nearMirror=owner?mirrorPass(owner):null
  let layer,tiles
  // A plank preview detaches the tiles, even before the first fine frame.
  // Initialise their reflector on demand without gating mirrors or windows.
  return camera=>{
    if(layer)layer.visible=false
    windowPass?.(false)
    if(nearMirror?.(camera))return 'mirror'
    if(!camera)return
    if(windowPass?.(camera))return 'window'
    if(!tiles){
      tiles=floor?.node.children.find(m=>m.material?.userData.finish==='tile')
      if(tiles)layer=tileReflection(scene,tiles)
    }
    if(!layer||!tiles.parent||!tiles.visible||!floor.node.visible)return 'none'
    layer.visible=true
    return 'tile'
  }
}

function tileReflection(scene,tiles){
  const {position,normal}=tiles.geometry.attributes
  const coords=[]
  for(let i=0;i<position.count;i+=3){
    if([i,i+1,i+2].some(k=>normal.getZ(k)<.999||Math.abs(position.getZ(k))>.01))continue
    for(let k=i;k<i+3;k++)coords.push(position.getX(k),position.getY(k),0)
  }
  if(!coords.length)return null
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const shader={
    uniforms:Reflector.ReflectorShader.uniforms,
    vertexShader:`
      uniform mat4 textureMatrix;
      varying vec4 projected;
      varying float amount;
      void main(){
        projected=textureMatrix*vec4(position,1.);
        vec4 eye=modelViewMatrix*vec4(position,1.);
        float grazing=1.-abs(dot(normalize(eye.xyz),normalMatrix*vec3(0.,0.,1.)));
        amount=.046+.21*pow(grazing,3.);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform sampler2D tDiffuse;
      varying vec4 projected;
      varying float amount;
      void main(){
        vec2 uv=projected.xy/projected.w;
        vec3 rgb=vec3(0.);
        for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
          vec2 d=vec2(float(i),float(j));
          rgb+=texture2D(tDiffuse,uv+d*vec2(.003,.006)).rgb*(3.-abs(d.x))*(3.-abs(d.y));
        }
        gl_FragColor=vec4(rgb/81.,amount);
        #include <colorspace_fragment>
      }`
  }
  const layer=new Reflector(geo,{shader,textureWidth:384,textureHeight:320,multisample:0})
  layer.rotation.x=-Math.PI/2
  layer.position.y=.5
  layer.visible=false
  layer.material.transparent=true
  layer.material.depthWrite=false
  layer.material.polygonOffset=true
  layer.material.polygonOffsetFactor=-1
  layer.material.polygonOffsetUnits=-1
  scene.add(layer)
  return layer
}

function mirrorPass(owner){
  const {bottom,top,radius,front}=owner.mirror
  const shape=new T.Shape()
  shape.moveTo(-radius,bottom)
  shape.lineTo(radius,bottom)
  shape.lineTo(radius,top)
  shape.absarc(0,top,radius,0,Math.PI,false)
  shape.closePath()
  const mirror=new Reflector(new T.ShapeGeometry(shape),{
    textureWidth:512,textureHeight:512,multisample:0,color:0x787e80
  })
  mirror.rotation.x=Math.PI/2
  mirror.position.y=front-1
  mirror.visible=false
  mirror.raycast=()=>{}
  owner.node.add(mirror)
  const frustum=new T.Frustum()
  return camera=>{
    mirror.visible=false
    if(!camera)return
    mirror.updateWorldMatrix(true,false)
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const eye=owner.node.worldToLocal(camera.position.clone())
    mirror.visible=eye.y<front&&eye.length()<4000&&frustum.intersectsObject(mirror)
    return mirror.visible
  }
}
