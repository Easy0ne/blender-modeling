import test from 'node:test'
import assert from 'node:assert/strict'
import {reading,sizeOf,surveyFile,readSurvey} from './measurements.js'
import {layoutSchema,original} from './layout.mjs'
import demo from './demo.js'

test('convert tape readings to millimetres and reject ambiguous entries',()=>{
  assert.equal(reading(' 70.2 ',10),702)
  assert.equal(reading('701.55',1),701.55)
  for(const value of ['0','-50','2.1 cm','0x12','Infinity','','.','1e20','300000'])
    assert.throws(()=>reading(value,1))
})

test('survey is keyed by immutable scene and endpoints, independent of layout data',()=>{
  const items=[{id:'a',title:'edge',start:[55,60],end:[25,20],note:'test'}]
  const values=new Map([['a',48.4]])
  const file=surveyFile(items,'hash',values)
  assert.equal(file.records[0].model,50)
  assert.deepEqual(readSurvey(items,'hash',file),values)
  assert.throws(()=>readSurvey(items,'wrong',file))
  for(const invalid of [{records:[...file.records,...file.records]}, {units:'cm'}, {version:0},
    {records:[{id:'a',model:40,measured:51}]},{records:[{id:'a',model:50,measured:null}]}])
    assert.throws(()=>readSurvey(items,'hash',{...file,...invalid}))
  assert.equal(sizeOf({start:[0,0],end:[0,25.5]}),25.5)
})

test('explicitly importing a compatible same-version layout keeps detached items and travel',()=>{
  const schema=layoutSchema({...demo,compatible:['old']},'current')
  const groups=demo.groups.filter(g=>['furniture','prop','joint'].includes(g.kind)).map(original)
  groups.find(g=>g.id==='demo-drawer').open=.42
  groups.find(g=>g.id==='demo-book').parent=null
  const doc={scene:'old',version:2,units:'mm',groups}
  assert.deepEqual(schema.read(doc,true),groups)
  assert.throws(()=>schema.read(doc))
  assert.throws(()=>schema.read({...doc,version:1},true))
  assert.throws(()=>schema.read({...doc,scene:'other'},true))
})
