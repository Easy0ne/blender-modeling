import test from 'node:test'
import assert from 'node:assert/strict'
import {locate,offset,projected,orderedPlanes} from './reference.js'
import {layoutSchema,original} from './layout.mjs'
import {surveyFile,readSurvey,pairResult} from './measurements.js'
import demo from './demo.js'

test('wall measurements use the rotated asymmetric footprint, without moving the original',()=>{
  const hull=[[-140,-25],[100,-25],[320,170],[-35,220]]
  const pose={pos:[520,640,11],yaw:37}
  for(const xy of [[[0,0,1],[0,2200,-1]],[[0,2200,-1],[0,0,1]]]){
    const target=locate(hull,pose,xy,[63.25,225])
    const points=projected(hull,target)
    assert.ok(Math.abs(offset(points,0,xy[0])-63.25)<1e-7)
    assert.ok(Math.abs(offset(points,1,xy[1])-225)<1e-7)
    assert.equal(target.pos[2],11)
    assert.equal(target.yaw,37)
    assert.equal(locate(hull,pose,xy,[null,0]).pos[0],520)
    for(const value of [-2,NaN,Infinity,200000])assert.throws(()=>locate(hull,pose,xy,[value,0]))
  }
  assert.deepEqual(pose.pos,[520,640,11])
})

test('v2 additions fill just the declared new items on manual import, leaving previous links intact',()=>{
  const data={...demo,compatible:['prev'],layoutAdditions:{scenes:['prev'],ids:['demo-book']}}
  const schema=layoutSchema(data,'now')
  const rows=data.groups.filter(g=>['furniture','joint','prop'].includes(g.kind)).map(original)
  const doc={version:2,scene:'prev',units:'mm',groups:rows.filter(g=>g.id!=='demo-book')}
  doc.groups.find(r=>r.id==='demo-table').pos[0]+=210
  doc.groups.find(r=>r.id==='demo-drawer').open=.41
  assert.deepEqual(schema.read(doc,true),rows)
  assert.throws(()=>schema.read(doc))
  assert.throws(()=>schema.read({...doc,scene:'now'},true))
  assert.throws(()=>schema.read({...doc,groups:rows},true))
  assert.throws(()=>schema.read({...doc,groups:doc.groups.slice(1)},true))
  assert.throws(()=>schema.read({...doc,scene:'untrusted'},true))
})

test('only like endpoints can cross scene versions, paired measurements never mix with estimates',()=>{
  const items=['a','b'].map((id,i)=>({id,title:id,note:'face '+id,start:[0,0],end:[0,60-i]}))
  const pair={name:'compare',a:'a',b:'b',note:'example'}
  const values=new Map([['a',56],['b',60]])
  const file=surveyFile(items,'prior',values)
  assert.deepEqual(readSurvey(items,'now',file,['prior']),values)
  assert.throws(()=>readSurvey(items,'now',file))
  assert.match(pairResult(pair,items,values),/模型 1 mm.*实测 -4 mm/)
  assert.match(pairResult(pair,items,new Map([['a',60]])),/请先记录两项读数/)
  file.records[0].endpoints='other face'
  assert.throws(()=>readSurvey(items,'now',file,['prior']))
})

test('a nearby extension is secondary to a real wall along the same axis',()=>{
  const room={width:3000,length:5000,step:1600,entryEnd:3900}
  const walls=[['side',3000,-1],['outside',4000,-1],['left',0,1]]
  const ends=[['entry',3900,-1],['top',5000,-1],['bottom',0,1]]
  const first=(axis,point)=>orderedPlanes(axis?ends:walls,axis,[point],room)[0][0]
  assert.equal(first(1,[900,3500]),'top')
  assert.equal(first(1,[3300,3500]),'entry')
  assert.equal(first(0,[2900,3500]),'outside')
  assert.equal(first(0,[2900,4200]),'side')
})
