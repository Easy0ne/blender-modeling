import test from 'node:test'
import assert from 'node:assert/strict'
import {align,measure,roots,transform} from './arrange.js'
import {spaceChecker} from './space.js'

const poses=[
  {id:'a',pos:[400,200,0],yaw:12},
  {id:'b',parent:null,pos:[700,400,0],yaw:43},
  {id:'fixed',pos:[1400,1200,0],yaw:90},
  {id:'top',parent:'a',pos:[20,30,400],yaw:4},
  {id:'drawer',open:.73}
]
const ids=new Set(['a','b'])
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} does not match ${b}`)
const outlines=new Map([
  ['a',[[-110,-60],[90,-60],[90,80],[-110,80]]],
  ['b',[[-40,-50],[40,-50],[40,70],[-40,70]]],
  ['fixed',[[-150,-40],[90,-40],[90,50],[-150,50]]]
])

test('only independent bodies are selected and the first selection is the pivot',()=>{
  const groups=['furniture','prop','furniture','prop','joint'].map((kind,i)=>({kind,id:poses[i].id}))
  assert.deepEqual(roots({groups},poses).map(g=>g.id),['a','b','fixed'])
  const old=structuredClone(poses)
  const next=transform(poses,new Set(['b','a']),{x:20,y:-80,angle:90})
  close(next[0].pos[0],920)
  close(next[0].pos[1],20)
  assert.deepEqual(next[1].pos,[720,320,0])
  assert.equal(next[0].yaw,102)
  assert.equal(next[1].yaw,133)
  assert.deepEqual(next.slice(2),poses.slice(2))
  assert.deepEqual(poses,old)
  assert.throws(()=>transform(poses,new Set(['top']),{}),/独立/)
  assert.throws(()=>transform(poses,ids,{angle:NaN}),/角度/)
})

test('directional gaps use the facing extreme of a rotated reference and the whole group',()=>{
  const move={x:12,y:28,angle:-30}
  for(const [axis,sign,edge] of [[0,1,1440],[0,-1,1350],[1,1,1290],[1,-1,1050]]){
    const delta=align(poses,ids,outlines,move,{axis,sign,reference:'fixed',gap:76.5})
    const next=transform(poses,ids,delta)
    const result=measure(next,ids,outlines,axis,sign,'fixed')
    close(result.at,edge)
    close(result.gap,76.5)
    close(result.nearest[axis],edge+sign*76.5)
    assert.equal(delta[axis?'x':'y'],move[axis?'x':'y'])
    assert.deepEqual(next[2],poses[2])
  }
  assert.throws(()=>measure(poses,ids,outlines,0,1,'b'),/参照/)
  assert.throws(()=>align(poses,ids,outlines,move,{gap:-10}),/留缝/)
})

test('straightening preserves relative yaw and aligns the most distant member to the wall',()=>{
  const opts={axis:1,sign:-1,reference:2200,gap:0,straight:true}
  const delta=align(poses,ids,outlines,{x:0,y:0,angle:59},opts)
  const next=transform(poses,ids,delta)
  assert.equal(next[0].yaw,90)
  assert.equal(next[1].yaw,121)
  close(measure(next,ids,outlines,1,-1,2200).gap,0)
})

function fixture(motion,box,blocker,yaw=0) {
  const owner={kind:'furniture',name:'柜子',id:'base',pos:[1500,1500,0],yaw,
    parts:[{pos:[0,0,50],size:[40,40,100]}]}
  const joint={id:'leaf',name:'开合件',kind:'joint',parent:'base',pos:[0,0,0],yaw:0,motion,parts:[box]}
  const obstacle={id:'stop',name:'障碍',kind:'furniture',pos:blocker,yaw:0,
    parts:[{pos:[0,0,500],size:[10,10,100]}]}
  return {room:{width:4000,length:4000},groups:[owner,joint,obstacle]}
}

test('drawer hits a narrow obstacle only mid-travel, respecting the cabinet rotation and height',()=>{
  const scene=fixture([1000,0,0,0],{pos:[100,0,500],size:[10,50,100]},[1500,2000,0],90)
  const checker=spaceChecker(scene)
  for(const open of [0,1]){
    const state=checker.update([{id:'leaf',open}])
    assert.deepEqual(state.issues,[])
    const result=state.opening('leaf')
    assert.equal(result.blockerId,'stop')
    close(result.fraction*result.total,390)
    assert.equal(result.unit,'mm')
  }
  const clear=checker.update([{id:'stop',pos:[1500,2000,100],yaw:0}])
  assert.equal(clear.opening('leaf').fraction,1)
  assert.equal(clear.opening('base'),null)
})

test('swept doors in both directions catch an obstacle with both endpoints clear',()=>{
  for(const sign of [1,-1]){
    const scene=fixture([0,0,sign*90,0],{pos:[500,0,500],size:[1000,10,200]},[2100,1500+600*sign,0])
    const checker=spaceChecker(scene)
    for(const open of [0,1]){
      const state=checker.update([{id:'leaf',open}])
      assert.deepEqual(state.issues,[])
      const r=state.opening('leaf')
      assert.equal(r.blockerId,'stop')
      assert.equal(r.unit,'°')
      assert.ok(r.fraction>.48&&r.fraction<.5)
      close(state.trace('leaf',.5)[0].y,1500+sign*500/Math.sqrt(2))
    }
    assert.equal(checker.update([{id:'leaf',open:.5}]).issues.length,1)
    assert.equal(checker.update([{id:'stop',pos:[2300,2300,0],yaw:0}]).opening('leaf').fraction,1)
  }
})

test('the optional bed area blocks travel only during preview, and room doors are excluded',()=>{
  const scene=fixture([1000,0,0,0],{pos:[100,0,500],size:[10,50,100]},[2800,1500,0])
  scene.groups[2].bed={center:[-600,0],size:[300,400],level:400,height:700}
  const checker=spaceChecker(scene)
  assert.equal(checker.update([]).opening('leaf').fraction,1)
  assert.equal(checker.update([],true).opening('leaf').blockerId,'@bed')
  scene.groups[0].kind='fixture'
  assert.equal(spaceChecker(scene).update([]).opening('leaf'),null)
})
