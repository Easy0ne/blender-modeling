import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {displayScale,seatTracker,setBalcony} from './interior.js'
import {spaceChecker} from './space.js'
import {original} from './layout.mjs'
import demo from './demo.js'

test('a seated eye follows an initially rotated seat, preserving head turns and selected height',()=>{
  const owner={pos:[1200,2000,0],yaw:90,node:new T.Group()}
  owner.node.position.set(...owner.pos)
  owner.node.rotation.z=Math.PI/2
  const camera=new T.PerspectiveCamera()
  const view={eye:[1200,2100,1130]}
  const follow=seatTracker(view,owner,camera)
  follow(1130)
  assert.deepEqual(camera.position.toArray(),[1200,1130,-2100])
  camera.rotation.set(.21,.29,0,'YXZ')
  const look=camera.quaternion.clone()
  owner.node.position.x+=230
  owner.node.rotation.z+=Math.PI/2
  for(let i=0;i<20;i++)follow(1240)
  assert.ok(camera.position.distanceTo(new T.Vector3(1330,1240,-2000))<1e-6)
  const turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2)
  assert.ok(camera.quaternion.angleTo(turn.multiply(look))<1e-6)
  owner.node.rotation.z-=Math.PI/2
  owner.node.position.x-=230
  follow(1130)
  assert.ok(camera.quaternion.angleTo(look)<1e-6)
  assert.deepEqual(view.eye,[1200,2100,1130])
})

test('study depth moves the outer edge and scales the slab from the inner edge without drift',()=>{
  const groups=['span','edge'].map((role,i)=>({role,kind:'study',node:new T.Group(),pos:[0,-120-i*1300,0]}))
  const [slab,rail]=groups
  for(const depth of [600,1650,2400,0]){
    setBalcony(groups,1300,depth)
    assert.equal(slab.node.visible,depth!==0)
    assert.equal(rail.node.visible,depth!==0)
    assert.equal(rail.node.position.y,-120-(depth||1300))
    assert.equal(slab.node.scale.y,(depth||1300)/1300)
  }
  assert.equal(rail.pos[1],-1420)
})

test('study geometry contributes no layout or walk obstacles even if its bounds cross the room',()=>{
  const rows=demo.groups.filter(g=>['furniture','joint','prop'].includes(g.kind)).map(original)
  const invalid={...demo.groups[0],kind:'study',id:'test',pos:[0,0,800]}
  const project={...demo,groups:[...demo.groups,invalid]}
  const result=data=>spaceChecker(data).update(rows).map(460).cells
  assert.deepEqual(result(demo),result(project))
})

test('display budgets cap HiDPI cost and keep the logical size independent of quality',()=>{
  for(const [mode,budget] of [['fast',950000],['normal',2200000],['fine',4000000]]){
    const ratio=displayScale(mode,3840,2160,2)
    assert.ok(3840*2160*ratio*ratio<=budget+.01)
    assert.equal(displayScale(mode,600,400,1),1)
  }
  assert.equal(displayScale('fast',320,700,3),1)
  assert.equal(displayScale('fine',320,700,3),1.75)
})

test('detail camera follows a rotated piece of furniture independently of seated height',()=>{
  const owner={pos:[1100,1400,0],yaw:30,node:new T.Group()}
  owner.node.position.set(1500,2000,0)
  owner.node.rotation.z=120*Math.PI/180
  const camera=new T.PerspectiveCamera()
  const track=seatTracker({eye:[1300,1400,680],follow:'sample'},owner,camera)
  track(1450)
  const first=camera.quaternion.clone()
  assert.ok(camera.position.distanceTo(new T.Vector3(1500,680,-2200))<1e-6)
  track(820)
  assert.ok(first.angleTo(camera.quaternion)<1e-6)
  assert.equal(camera.position.y,680)
})
