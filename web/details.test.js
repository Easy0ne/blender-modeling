import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import demo from './demo.js'
import {layoutSchema,motion,toWorld,original} from './layout.mjs'
import {onSurface} from './details.js'
import {spaceChecker} from './space.js'

const data={...demo,previous:['previous']}
const schema=layoutSchema(data,'current')
const rows=data.groups.filter(g=>['furniture','prop','joint'].includes(g.kind)).map(original)
const layout={groups:rows,scene:'current',version:2,units:'mm'}
const get=(list,id)=>list.find(g=>g.id===id)
const book=get(data.groups,'demo-book')
const drawer=get(data.groups,'demo-drawer')

test('one-level support rotates and carries an object, detach preserves its pose',()=>{
  const holder={pos:[340,860,30],yaw:90}
  const attached=toWorld(original(book),holder)
  assert.deepEqual(attached.pos,[340,1095,455])
  assert.equal(attached.yaw,90)
  assert.deepEqual(toWorld({...attached,parent:null},null).pos,attached.pos)
  assert.deepEqual(toWorld(motion(drawer,.5),holder).pos,[170,860,30])
})

test('closed, partial and fully open drawer follows a moved cabinet in clearance checks',()=>{
  const checker=spaceChecker(data)
  const groups=structuredClone(rows)
  const cab=get(groups,'demo-cabinet')
  cab.pos=[1650,1100,0]
  const d=get(groups,'demo-drawer')
  const gap=()=>checker.update(groups).travel(cab.id)[2].free
  const start=gap()
  d.open=.5
  assert.equal(gap(),start-170)
  d.open=1
  assert.equal(gap(),start-340)
  cab.pos[1]+=80
  assert.ok(checker.update(groups).issues.some(i=>i.ids.includes(d.id)))
  d.open=0
  assert.deepEqual(checker.update(groups).issues,[])
})

test('only declared predecessor layouts can be migrated, original rows remain intact',()=>{
  const old={...layout,version:1,scene:'previous',groups:rows.filter(g=>!('open' in g||'parent' in g))}
  assert.throws(()=>schema.read(old))
  assert.deepEqual(schema.read(old,true),rows)
  assert.equal(old.groups.length,3)
  assert.throws(()=>schema.read({...old,scene:'other'},true))
  assert.throws(()=>schema.read({...layout,groups:rows.slice(1)}))
  for(const bad of [{parent:book.id},{parent:'demo-seat'},{pos:[NaN,0,0]}]){
    const groups=structuredClone(rows)
    Object.assign(get(groups,book.id),bad)
    assert.throws(()=>schema.read({...layout,groups}))
  }
  for(const open of [-1,1.01,null,'0',NaN]){
    const groups=structuredClone(rows)
    get(groups,drawer.id).open=open
    assert.throws(()=>schema.read({...layout,groups}))
  }
})

test('placement checks a rotated footprint and searches for an unoccupied spot',()=>{
  const g={id:'book',bounds:new T.Box3(new T.Vector3(-100,-60,0),new T.Vector3(100,60,20))}
  const owner={id:'surface',surface:[300,230,540],node:new T.Group()}
  owner.node.position.set(800,600,0)
  const point={x:0,y:0}
  const row=onSurface(g,owner,90,point,(id,p)=>p.pos[0]>820)
  assert.equal(row.parent,owner.id)
  assert.equal(row.pos[2],540)
  assert.ok(row.pos[0]>20&&row.pos[0]<=90&&Math.abs(row.pos[1])<=15)
  assert.equal(onSurface(g,owner,90,point,()=>false),null)
})
