import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'

// One virtual camera shared by the parallel panes. Keep the actual depth
// of each track when drawing the masks so frames and open gaps stay clear.
export function windowReflection(scene,groups){
  const panes=groups.flatMap(g=>g.node.children.filter(m=>m.isMesh&&m.material.userData.finish==='glazing'))
  if(!panes.length)return null
  const geometry=new T.BufferGeometry()
  const vertices=new T.Float32BufferAttribute(new Float32Array(18*panes.length),3)
  geometry.setAttribute('position',vertices)
  const shader={
    name:'Window reflection',
    uniforms:Reflector.ReflectorShader.uniforms,
    vertexShader:`
      uniform mat4 textureMatrix;
      varying vec4 projected;
      varying vec3 eye;
      varying vec3 facing;
      void main(){
        projected=textureMatrix*vec4(position,1.);
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        facing=normalMatrix*vec3(0.,0.,1.);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec4 projected;
      varying vec3 eye;
      varying vec3 facing;
      uniform sampler2D tDiffuse;
      void main(){
        float grazing=1.-clamp(abs(dot(normalize(eye),normalize(facing))),0.,1.);
        float reflectance=.041+.959*pow(grazing,5.);
        vec2 uv=projected.xy/projected.w;
        vec3 rgb=texture2D(tDiffuse,uv).rgb;
        gl_FragColor=vec4(rgb,min(.68,2.*reflectance/(1.+reflectance)));
        #include <colorspace_fragment>
      }`
  }
  const layer=new Reflector(geometry,{shader,textureWidth:640,textureHeight:480,multisample:0})
  layer.visible=false
  layer.frustumCulled=false
  layer.renderOrder=4
  layer.material.transparent=true
  layer.material.depthWrite=false
  layer.raycast=()=>{}
  scene.add(layer)
  const frustum=new T.Frustum()
  const unitZ=new T.Vector3(0,0,1)
  return camera=>{
    layer.visible=false
    if(!camera)return false
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    let count=0
    const normal=new T.Vector3(),inverse=new T.Matrix4()
    for(const pane of panes){
      if(!pane.visible||!pane.parent?.visible)continue
      pane.updateWorldMatrix(true,false)
      if(!frustum.intersectsObject(pane))continue
      const box=new T.Box3().setFromObject(pane)
      if(!frustum.intersectsBox(box))continue
      if(!pane.geometry.boundingBox)pane.geometry.computeBoundingBox()
      const local=pane.geometry.boundingBox
      const size=local.getSize(new T.Vector3())
      const face=new T.Vector3(size.x<size.y?1:0,size.x<size.y?0:1,0).transformDirection(pane.matrixWorld)
      const center=box.getCenter(new T.Vector3())
      const toEye=camera.position.clone().sub(center)
      if(face.dot(toEye)<0)face.negate()
      if(face.dot(toEye)<10)continue
      if(!count){
        normal.copy(face)
        layer.position.copy(center)
        layer.quaternion.setFromUnitVectors(unitZ,normal)
        layer.updateMatrixWorld(true)
        inverse.copy(layer.matrixWorld).invert()
      }
      if(normal.dot(face)<.999)continue
      const width=Math.max(size.x,size.y)
      const vertical=new T.Vector3(0,0,1).transformDirection(pane.matrixWorld)
      const across=vertical.clone().cross(face)
      center.addScaledVector(face,Math.min(size.x,size.y)/2+.5)
      for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
        const point=center.clone().addScaledVector(across,u*width/2).addScaledVector(vertical,v*size.z/2)
        point.applyMatrix4(inverse)
        vertices.setXYZ(count++,point.x,point.y,point.z)
      }
    }
    layer.visible=count>0
    geometry.setDrawRange(0,count)
    vertices.needsUpdate=true
    return layer.visible
  }
}
