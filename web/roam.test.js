import test from 'node:test'
import assert from 'node:assert/strict'
import {walkField} from './roam.js'
import {spaceChecker} from './space.js'
import {original} from './layout.mjs'
import demo from './demo.js'

const grid=(cells,cols)=>walkField({cells,cols,rows:cells.length/cols,width:cols*20,height:cells.length/cols*20})

test('camera starts on empty floor and cannot cross an obstacle or cut a blocked corner',()=>{
  const field=grid([2,0,2,1,2,2,0,2,2],3)
  assert.equal(field.free(62,2),false)
  assert.equal(field.free(4,22),false)
  assert.deepEqual(field.nearest(23,7),{x:10,y:10})
  assert.equal(grid([1,0],2).nearest(0,0),null)
  const p={x:10,y:10}
  assert.deepEqual(field.move(p,400,400),p)
  assert.deepEqual(field.move(p,400,0),p)
  const along=field.move({x:50,y:10},90,35)
  assert.ok(along.y>44&&along.x<60)
})

test('walk grid includes opened drawers, boundary and a moved table, without editing poses',()=>{
  const checker=spaceChecker(demo)
  const poses=demo.groups.filter(g=>['furniture','prop','joint'].includes(g.kind)).map(original)
  const before=structuredClone(poses)
  const current=()=>walkField(checker.update(poses).map(460))
  const first=current()
  assert.equal(first.free(900,1020),true)
  assert.equal(first.free(2100,2100),false)
  assert.equal(first.free(30,1100),false)
  assert.deepEqual(poses,before)
  poses.find(p=>p.id==='demo-drawer').open=1
  poses.find(p=>p.id==='demo-table').pos[0]+=1100
  const second=current()
  assert.equal(second.free(900,1020),false)
  assert.equal(second.free(2100,2100),true)
  assert.equal(first.free(900,1020),true)
})
