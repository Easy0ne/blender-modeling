import {floorPolish} from './interior.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {footprint,contactShadow} from './contact.js'
import {lightModes,diffuseSun} from './sun.js'
import {windowReflection} from './glazing.js'
import {model} from './model.js'
import demo from './demo.js'

const json=name=>JSON.parse(readFileSync(new URL('../'+name+'.json',import.meta.url)))
const base=json('lighting'),sun=json('sunlight')
const modes=lightModes(base,sun,demo.room.orientation)
test('diffusion reduces direct light but preserves direction, angle, and saved presets',()=>{
  const original=structuredClone(modes)
  for(const key of Object.keys(sun.positions)){
    const p=modes[key]
    for(const t of [0,.45,1]){
      const result=diffuseSun(p,modes.day,100*t,24)
      assert.equal(result.sun.azimuth,p.sun.azimuth)
      assert.equal(result.sun.altitude,24)
      assert.equal(result.web.key,p.web.key*(1-t))
      assert.equal(result.sun.energy,p.sun.energy*(1-t))
      assert.equal(result.watts.window,p.watts.window+(modes.day.watts.window-p.watts.window)*t)
    }
  }
  assert.deepEqual(modes,original)
  for(const p of Object.values(base))assert.equal(diffuseSun(p,modes.day,50,10),p)
})

const block=(x,y,z,w,d,h,rotation=0)=>({type:'box',pos:[x,y,z],size:[w,d,h],rot:[0,0,rotation]})
function alpha({pixels,cols,rows,left,bottom,width,height},x,y){
  const i=Math.floor((x-left)*cols/width),j=Math.floor((y-bottom)*rows/height)
  return i<0||j<0||i>=cols||j>=rows?0:pixels[j*cols+i]
}
test('a chaise casts no contact shadow across its empty corner',()=>{
  const f=footprint([block(0,0,100,1700,500,200),block(-600,700,100,500,900,200)])
  assert.ok(alpha(f,-600,700)>100)
  assert.equal(alpha(f,600,700),0)
  assert.ok(f.cols<=256&&f.rows<=256)
})
test('leg-level shading follows the part orientation, softens with lift and skips a high tabletop',()=>{
  const legs=[-300,300].map(x=>block(x,0,220,160,32,440,90))
  const top=block(0,0,485,1100,800,50)
  const f=footprint([...legs,top])
  assert.equal(alpha(f,0,0),0)
  assert.ok(alpha(f,300,55)>alpha(f,355,0))
  const lifted=footprint([block(300,0,180,100,100,100)])
  assert.ok(alpha(lifted,300,0)<alpha(f,300,0))
  assert.equal(footprint([top]),null)
  const card=contactShadow(legs)
  const hits=[]
  card.raycast(null,hits)
  assert.deepEqual(hits,[])
  assert.equal(card.material.depthWrite,false)
})
test('contact meshes switch with sofa shape but do not alter editable bounds or identities',()=>{
  const data=structuredClone(demo)
  const g=data.groups.find(g=>g.id==='demo-seat')
  g.bedParts=[{...g.parts[0],size:[1100,1300,400]}]
  const item=model(data,new T.Scene()).movable.find(i=>i.id===g.id)
  const size=()=>item.bounds.getSize(new T.Vector3()).toArray()
  const contacts=()=>item.node.children.filter(c=>c.userData.contact)
  const closed=size(),original=contacts()[0]
  item.previewBed(true)
  assert.equal(contacts().length,1)
  assert.notEqual(contacts()[0],original)
  assert.deepEqual(size(),[1100,1300,400])
  item.previewBed(false)
  assert.deepEqual(size(),closed)
  assert.equal(contacts()[0],original)
})
test('window masks follow the sliding panes, omit hidden panes, and release the reflection camera',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,1,8000)
  const root=new T.Group()
  root.rotation.x=-Math.PI/2
  scene.add(root)
  const groups=[-420,420].map(x=>{
    const node=new T.Group()
    const mesh=new T.Mesh(new T.BoxGeometry(740,12,1500))
    mesh.material.userData.finish='glazing'
    node.position.set(x,0,750)
    node.add(mesh)
    root.add(node)
    return {node}
  })
  camera.position.set(0,750,-2600)
  camera.lookAt(0,750,0)
  camera.updateMatrixWorld()
  const paint=windowReflection(scene,groups)
  assert.equal(paint(camera),true)
  const layer=scene.children.find(o=>o.isReflector)
  const left=()=>new T.Vector3().fromBufferAttribute(layer.geometry.attributes.position,0).applyMatrix4(layer.matrixWorld)
  const a=left()
  groups[0].node.position.x+=300
  paint(camera)
  assert.ok(Math.abs(left().x-a.x-300)<1e-5)
  assert.equal(layer.geometry.drawRange.count,12)
  groups[1].node.visible=false
  paint(camera)
  assert.equal(layer.geometry.drawRange.count,6)
  paint(false)
  assert.equal(layer.visible,false)
})

test('starting on a wood floor preserves the mirror and later restores tile reflections',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,1,8000)
  const root=new T.Group(),node=new T.Group(),floor=new T.Group()
  root.rotation.x=-Math.PI/2
  scene.add(root)
  root.add(node,floor)
  const groups=[{kind:'floor',node:floor},{node,mirror:{bottom:0,top:1200,radius:320,front:0}}]
  const reflect=floorPolish(scene,groups,{extensions:{has:()=>true}})
  const view=z=>{
    camera.position.set(0,750,z)
    camera.lookAt(0,750,0)
    camera.updateMatrixWorld()
    return reflect(camera)
  }
  assert.equal(view(2500),'mirror')
  assert.equal(view(5000),'none')
  const tile=new T.Mesh(new T.PlaneGeometry(1100,1100).toNonIndexed())
  tile.material.userData.finish='tile'
  floor.add(tile)
  assert.equal(view(5000),'tile')
  floor.remove(tile)
  assert.equal(view(5000),'none')
  floor.add(tile)
  assert.equal(view(2500),'mirror')
  assert.equal(view(5000),'tile')
  reflect(false)
  scene.traverse(m=>{if(m.isReflector)assert.equal(m.visible,false)})
})
