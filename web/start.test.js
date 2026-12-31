import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { layoutServer } from './start.mjs'

const key='0011223344556677'
const page=(demo,finishBook)=>'<!--sync--><script type="application/json" id="data" data-key="'+key+'">'+
  JSON.stringify({groups:[{kind:'furniture',id:'a'}],demo,finishBook})+'</script>'
const layout={scene:key,name:'a</script>',version:1,units:'mm',base:null,groups:[{id:'a',pos:[0,1,2],yaw:10}]}

async function setup(t,demo=false,book) {
  const root=await mkdtemp(join(tmpdir(),'home-test-'))
  const server=layoutServer(page(demo,book),root)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.close()
    server.closeAllConnections()
    await rm(root,{recursive:true,force:true})
  })
  const url='http://127.0.0.1:'+server.address().port
  const save=(changes={},origin=url)=>fetch(url+'/layout',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
    body:JSON.stringify({...layout,...changes})})
  return {file:join(root,key,'latest.json'),save,url}
}
test('only a valid same-origin save changes the shared file',async t=>{
  const {url,save,file}=await setup(t)
  assert.equal((await fetch(url+'/latest.json')).status,404)
  assert.equal((await save({},'null')).status,403)
  assert.equal((await save({units:'m'})).status,400)
  assert.equal((await save({scene:'wrong'})).status,400)
  assert.equal((await save({groups:[]})).status,400)
  assert.equal((await save({groups:[{id:'a',pos:[0,Infinity,0],yaw:45}]})).status,400)
  await assert.rejects(readFile(file),{code:'ENOENT'})
  const statuses=(await Promise.all([save(),save()])).map(r=>r.status).sort()
  assert.deepEqual(statuses,[200,409])
  const {revision,groups}=JSON.parse(await readFile(file))
  assert.deepEqual(groups,layout.groups)
  const body=await (await fetch(url)).text()
  assert.ok(body.includes(revision)&&!body.includes(layout.name))
  assert.equal((await save({base:revision,name:'B'})).status,200)
  assert.equal(JSON.parse(await readFile(file)).name,'B')
  await writeFile(file,'invalid')
  assert.equal((await save()).status,500)
  assert.equal(await readFile(file,'utf8'),'invalid')
})
test('demo remains browser-only',async t=>{
  const {url,save}=await setup(t,true)
  assert.equal(await (await fetch(url)).text(),page(true))
  assert.equal((await save()).status,404)
})

test('server preserves valid finishes on reload and rejects malformed choices before writing',async t=>{
  const book={zones:{paint:{choices:{white:{name:'White'}}}}}
  const {file,save,url}=await setup(t,false,book)
  const finishes={paint:'white'}
  assert.equal((await save({finishes})).status,200)
  const raw=await readFile(file,'utf8')
  const saved=JSON.parse(raw)
  assert.deepEqual(saved.finishes,finishes)
  assert.match(await (await fetch(url)).text(),/"finishes":\{"paint":"white"\}/)
  for(const invalid of [null,[],{paint:'oak'},{wall:'white'}]){
    assert.equal((await save({finishes:invalid,base:saved.revision})).status,400)
    assert.equal(await readFile(file,'utf8'),raw)
  }
  assert.equal((await save({base:saved.revision})).status,200)
  assert.equal(JSON.parse(await readFile(file,'utf8')).finishes,undefined)
})
