import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {lightModes,sunDirection} from './sun.js'
import {shellShadows} from './model.js'
const config=JSON.parse(readFileSync(new URL('../sunlight.json',import.meta.url)))
const base={day:{name:'日光',emission:0}}

test('only oriented rooms offer direct light, with east on +X and north on -Z',()=>{
  assert.deepEqual(lightModes(base,config),base)
  const modes=lightModes(base,config,{windowAzimuth:0,northYaw:0})
  assert.equal(modes.sunLeft.sun.azimuth,315)
  assert.equal(modes.sunLeft.name,'西北光')
  assert.equal(modes.sunRight.name,'东北光')
  for(const [key,sign] of [['sunLeft',-1],['sunFront',0],['sunRight',1]]){
    const [x,y,z]=sunDirection(modes[key].sun)
    assert.equal(Math.sign(x),sign)
    assert.ok(z<0 && y>0 && Math.abs(Math.hypot(x,y,z)-1)<1e-9)
  }
  const tilted=lightModes(base,config,{windowAzimuth:270,northYaw:-90})
  const [x,,z]=sunDirection(tilted.sunFront.sun)
  assert.ok(Math.abs(x)<1e-8 && z>0)
  assert.ok(!base.day.sun && !base.sunLeft)
})

test('cutaways preserve opaque shading only during direct light, including moving frames',()=>{
  const root=new T.Group(),node=new T.Group()
  const frame=new T.Mesh(),pane=new T.Mesh()
  pane.material.transparent=true
  node.add(frame,pane)
  const sync=shellShadows([{node,wall:'window'}],root)
  const [proxy]=root.children
  sync(true)
  assert.equal(proxy.visible,false)
  node.position.x+=180
  node.rotation.z=.3
  node.visible=false
  sync(true)
  assert.equal(proxy.visible,true)
  assert.deepEqual(proxy.position,node.position)
  assert.ok(proxy.quaternion.equals(node.quaternion))
  assert.equal(proxy.children.length,1)
  assert.equal(proxy.children[0].geometry,frame.geometry)
  assert.equal(proxy.children[0].material.depthWrite,false)
  sync(false)
  assert.equal(proxy.visible,false)
})
