import assert from 'node:assert/strict'
import test from 'node:test'
import {spaceChecker, suggestion} from './space.js'
import demo from './demo.js'

const room={width:4000,length:4000}
const part=(pos=[0,0,100],size=[200,200,200])=>({pos,size})
const item=(id,x,y,...parts)=>({id,name:id,kind:'furniture',pos:[x,y,0],yaw:0,
  parts:parts.length?parts:[part()]})
const pose=(id,x,y,yaw=0)=>({id,pos:[x,y,0],yaw})
const check=(...groups)=>spaceChecker({room,groups})

test('touching a face permits travel parallel to that face',()=>{
  const c=check(item('a',500,500),item('b',700,500))
  const state=c.update([])
  assert.deepEqual(state.issues,[])
  assert.deepEqual(state.travel('a').map(d=>d.free),[400,0,3400,400])
  assert.equal(c.update([pose('a',501,500)]).issues.length,1)
})

test('the recess of an L and the space below a tabletop stay usable',()=>{
  const l=item('seat',1000,1000,part([0,-300,200],[800,200,400]),part([-300,0,200],[200,800,400]))
  const table=item('table',1000,1000,part([0,0,500],[900,900,100]))
  const c=check(l,table,item('box',1000,1000))
  const state=c.update([])
  assert.deepEqual(state.issues,[])
  assert.equal(state.travel('box')[0].free,100)
  assert.equal(state.travel('box')[3].free,100)
  assert.equal(c.update([pose('box',899,1000)]).issues.length,1)
})

test('rotated parts and furniture use their own axes and first contact distance',()=>{
  const rod={...part([0,0,100],[1000,100,200]),rot:[0,0,45]}
  const c=check(item('rod',1500,1500,rod),item('box',1250,1750))
  const state=c.update([])
  assert.deepEqual(state.issues,[])
  assert.ok(Math.abs(state.travel('box')[1].free-(300-50*Math.SQRT2))<1e-5)
  assert.equal(c.update([pose('rod',1500,1500,90)]).issues.length,1)
})

test('the side room is open only within its span, even past the wall',()=>{
  const c=spaceChecker({room:{...room,entryEdge:5000,step:1100,entryEnd:2100},
    groups:[item('box',3900,1500)]})
  assert.equal(c.update([]).travel('box')[1].free,1000)
  assert.equal(c.update([pose('box',3900,1150)]).travel('box')[1].free,0)
  assert.equal(c.update([pose('box',4400,1500)]).issues.length,0)
  assert.ok(c.update([pose('box',5400,1500)]).issues[0].limit)
})

test('a hidden wall and room boundary produce one warning',()=>{
  const wall={...item('wall',0,1500),kind:'wall',visible:false}
  const c=check(wall,item('box',50,1500))
  const state=c.update([])
  assert.equal(state.issues.length,1)
  assert.deepEqual(state.issues[0].ids,['box'])
  assert.equal(suggestion(state.travel('box')).mm,170)
})

test('no shift is proposed through a new obstacle or outside the room',()=>{
  const c=check(item('a',100,100),item('b',100,100),item('c',400,100),item('d',100,400))
  assert.equal(suggestion(c.update([]).travel('a')),undefined)
})

test('bed preview follows the seat and clears with a reversible trial shift',()=>{
  const c=spaceChecker(demo)
  const id='demo-table'
  assert.deepEqual(c.update([]).issues,[])
  const open=c.update([],true)
  assert.equal(open.issues.length,1)
  assert.deepEqual(open.issues[0].ids,[id,c.bed.id])
  const move=suggestion(open.travel(id))
  assert.deepEqual([move.x,move.y,move.exit,move.mm],[0,-1,70,90])
  const clear=c.update([pose(id,2100,2100-move.mm)],true)
  assert.deepEqual(clear.issues,[])
  assert.equal(clear.travel(id)[2].free,20)
  assert.equal(c.update([],true).issues.length,1)
  const turned=c.update([pose(c.bed.id,1800,2250,90),pose(id,3250,2250)],true)
  assert.ok(turned.issues.some(i=>i.bed))
  assert.deepEqual(c.update([]).issues,[])
})

test('passage mask changes with corridor width and ignores overhead parts',()=>{
  const c=check(item('pole',1000,2000),item('high',2000,2000,part([0,0,2300])))
  const state=c.update([])
  const sample=(size,x,y)=>{
    const {cells,cols}=state.map(size)
    return cells[Math.floor(x/20)+cols*Math.floor(y/20)]
  }
  assert.equal(sample(600,1000,2000),0)
  assert.equal(sample(600,2000,2000),2)
  assert.equal(sample(600,1490,2000),2)
  assert.equal(sample(900,1490,2000),1)
  assert.equal(sample(600,200,1000),1)
})

test('release snapping rechecks both axes and respects collisions and threshold',async()=>{
  const {snapPose}=await import('./space.js')
  const checker=check(item('a',120,138),item('b',1500,1400))
  const snap=(x,y)=>snapPose(checker,[pose('a',x,y)],'a')
  assert.deepEqual(snap(120,138).pos,[100,100,0])
  assert.equal(snap(141,141),null)
  assert.equal(snap(1350,1400),null)
  assert.deepEqual(snap(1290,1400).pos,[1300,1400,0])
})
