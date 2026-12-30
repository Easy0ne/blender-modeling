import assert from 'node:assert/strict'
import test from 'node:test'
import {findRoute,cellAt,pointAt} from './route.js'
import {spaceChecker} from './space.js'
import demo from './demo.js'
import {original} from './layout.mjs'

function grid(rows){
  return {cols:rows[0].length,rows:rows.length,width:rows[0].length*20,height:rows.length*20,
    limit:1200,span:new Uint16Array(rows.flat())}
}
test('widest route can take the long way and reports the limiting sample',()=>{
  const g=grid([[700,500,900],[800,0,900],[800,650,900]])
  const r=findRoute(g,[10,10],[50,10])
  assert.deepEqual(r.path,[0,3,6,7,8,5,2])
  assert.equal(r.diameter,650)
  assert.equal(r.index,7)
  for(let i=0;i<9;i++)assert.equal(cellAt(g,pointAt(g,i)),i)
})
test('endpoints stay fixed and isolated corners and row boundaries never connect',()=>{
  const g=grid([[0,0,900],[900,900,0]])
  assert.match(findRoute(g,[0,1],[41,1]).reason,/起点/)
  assert.match(findRoute(g,[41,1],[60,1]).reason,/终点/)
  assert.match(findRoute(g,[41,1],[59,19]).reason,/不同/)
  assert.equal(findRoute(g,[41,1],[10,30]).diameter,0)
  const h=grid([[650,300],[100,740]])
  assert.deepEqual(findRoute(h,[1,1],[30,30]).path,[0,1,3])
  assert.equal(findRoute(h,[1,1],[30,30]).diameter,300)
})
test('distance field follows rotated obstacles, ignores high parts and owns its geometry',()=>{
  const box=(z,dy)=>({size:[1600,dy,100],pos:[0,0,z]})
  const chair={id:'a',name:'屏风',kind:'furniture',parts:[box(100,200),box(2050,1800)]}
  const c=spaceChecker({groups:[chair],room:{width:3000,length:3000}})
  const field=yaw=>c.update([{id:'a',pos:[1500,1500,0],yaw}]).field()
  const across=field(0)
  const r=findRoute(across,[1500,500],[1500,2500])
  assert.ok(r.diameter>=660&&r.diameter<=700)
  assert.equal(findRoute(field(90),[1500,850],[1500,2150]).diameter,0)
  assert.ok(across.nearby(1500,1500).includes('屏风'))
  assert.deepEqual(findRoute(across,[1500,500],[1500,2500]),r)
})
test('no route through a sub-cell wall and no side switch across a thin divider',()=>{
  const data={room:{width:3000,length:2000},groups:[{id:'bar',name:'隔断',kind:'wall',pos:[1500,1000,0],
    parts:[{size:[1,2000,500],pos:[0,0,250]}]}]}
  const field=spaceChecker(data).update([]).field()
  assert.equal(findRoute(field,[700,1000],[2300,1000]).diameter,0)
})
test('demo trial and reservation use the same poses as the clearance overlay',()=>{
  const rows=demo.groups.filter(g=>['prop','joint','furniture'].includes(g.kind)).map(original)
  const {start,end}=demo.routes[0]
  const check=spaceChecker(demo)
  const originalState=check.update(rows)
  const base=findRoute(originalState.field(),start,end)
  assert.ok(base.diameter>0)
  assert.ok(check.update(rows,true).issues.some(i=>i.bed))
  const moved=rows.map(g=>g.id==='demo-table'?demo.routeTrials[0].moves[0]:g)
  const trial=check.update(moved)
  assert.deepEqual(trial.issues,[])
  assert.ok(findRoute(trial.field(),start,end).diameter>0)
})
