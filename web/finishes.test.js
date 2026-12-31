import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three'
import {readFinishes,layoutSchema,original} from './layout.mjs'
import {boards} from './boards.mjs'
import {model} from './model.js'
import demo from './demo.js'

const book=demo.finishBook
const rows=demo.groups.filter(g=>['furniture','prop','joint'].includes(g.kind)).map(original)
const base={version:2,scene:'test',units:'mm',groups:rows}

test('finish selections use only the current scene catalogue, in stable order',()=>{
  assert.deepEqual(readFinishes(book),{})
  const mixed={sofa:'oat',paint:'milk'}
  const clean=readFinishes(book,mixed)
  assert.deepEqual(Object.keys(clean),['paint','sofa'])
  assert.notEqual(clean,mixed)
  for(const preset of Object.values(book.presets)){
    assert.deepEqual(Object.keys(readFinishes(book,preset.finishes)),Object.keys(book.zones))
  }
  for(const invalid of [null,42,[],false,'oak',{floor:'unknown'},{paint:'oak'},{floor:null},
    {floor:['oak']},{floor:'constructor'},{toString:'x'},JSON.parse('{"__proto__":"test"}')]){
    assert.throws(()=>readFinishes(book,invalid),/材质/)
  }
  assert.throws(()=>readFinishes(null,mixed),/材质/)
})

test('old layouts default to original finishes and selected finishes never change the poses',()=>{
  const schema=layoutSchema({...demo,compatible:['old']},base.scene)
  assert.deepEqual(schema.read({...base,scene:'old'},true),rows)
  assert.deepEqual(schema.read({...base,finishes:{floor:'oak'}}),rows)
  assert.throws(()=>schema.read({...base,finishes:{floor:'bad'}}),/材质/)
})

test('staggered boards fit the two patches and preserve floor level',()=>{
  const rects=[[0,0,2020,3400],[2020,1540,3100,3300]]
  const planks=boards(rects).filter(p=>p.zone==='floor')
  assert.ok(planks.length>25)
  const starts=new Set()
  for(const {pos:[x,y,z],size:[w,h,d]} of planks){
    assert.ok(w>0&&w<=180&&h>0&&h<=1200)
    assert.equal(z+d/2,0)
    assert.ok(rects.some(([l,b,r,t])=>x-w/2>=l&&x+w/2<=r&&y-h/2>=b&&y+h/2<=t))
    starts.add(Math.round(y-h/2))
  }
  assert.ok(starts.size>5)
})

test('web materials and floor alternatives switch without altering shared paint, attachments or geometry',()=>{
  // Only the contact shadow needs a canvas. This test exercises the real model
  // batching and material swaps, without a WebGL context.
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
  })})}
  try{
    const {groups,showFinishes}=model(demo,new Scene())
    const get=id=>groups.find(g=>g.id===id).node
    const tiles=get('floor').children[0],north=get('north').children[0],east=get('east').children[0]
    const originalMaterial=north.material,drawer=get('demo-drawer')
    assert.equal(north.material,east.material)
    showFinishes({accent:'sage',floor:'oak',cabinet:'walnut'})
    const wood=get('floor').children.find(m=>m.material.userData.finish==='wood')
    assert.ok(wood)
    assert.equal(tiles.parent,null)
    assert.equal(east.material,originalMaterial)
    assert.equal(north.material.color.getHexString(),'9ba999')
    assert.equal(drawer.parent,get('demo-cabinet'))
    assert.equal(drawer.children[0].material.userData.finish,'wood')
    const oak=wood.material
    showFinishes({floor:'smoke'})
    assert.notEqual(wood.material,oak)
    showFinishes({floor:'shell'})
    assert.equal(wood.parent,null)
    assert.equal(tiles.parent,get('floor'))
    showFinishes({floor:'oak'})
    assert.equal(wood.material,oak)
    showFinishes({})
    assert.equal(north.material,originalMaterial)
    assert.equal(tiles.parent,get('floor'))
    assert.equal(tiles.material.vertexColors,true)
  }finally{
    if(old===undefined)delete globalThis.document
    else globalThis.document=old
  }
})
