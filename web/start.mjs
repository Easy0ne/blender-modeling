import {layoutSchema,readFinishes} from './layout.mjs'
// The release bundle runs this file next to home.html with stock Node.js.
import { createServer } from 'node:http'
import { readFile, mkdir, rename, writeFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const limit=256*1024

export function layoutServer(html, root=path.join(homedir(),'.blender-modeling')) {
  const [,key,raw]=html.match(/<script type="application\/json" id="data" data-key="([a-f0-9]{16})">([\s\S]*?)<\/script>/)
  const data=JSON.parse(raw)
  const schema=layoutSchema(data,key)
  function validate(doc) {
    if(typeof doc.name!=='string'||!doc.name.trim()||doc.name.length>36)throw Error('无效方案')
    const finishes=readFinishes(data.finishBook,doc.finishes)
    return {version:schema.version,units:'mm',scene:key,name:doc.name.trim(),groups:schema.read(doc),
      ...(Object.keys(finishes).length?{finishes}:{})}
  }
  const dir=path.join(root,key)
  const file=path.join(dir,'latest.json')
  async function latest() {
    try {
      const doc=JSON.parse(await readFile(file,'utf8'))
      if(typeof doc.revision!=='string'||!doc.revision)throw Error('无效版本')
      return {...validate(doc),revision:doc.revision}
    } catch(e) {
      if(e.code==='ENOENT')return null
      throw e
    }
  }

  // Serialize local writes and reject stale browser tabs before replacing the file.
  let writing=Promise.resolve()
  async function save(doc,base) {
    if(((await latest())?.revision??null)!==base)return null
    const revision=randomUUID()
    const tmp=path.join(dir,revision+'.tmp')
    await mkdir(dir,{recursive:true,mode:0o700})
    await writeFile(tmp,JSON.stringify({...doc,revision}),{flag:'wx',mode:0o600})
    try {await rename(tmp,file)} finally {await unlink(tmp).catch(()=>{})}
    return revision
  }
  return createServer(async (req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    const route=req.url.split('?')[0]
    function reply(status,content='',type='application/json') {
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'})
      res.end(content)
    }
    if(req.headers.host!==host)return reply(403)
    if(['GET','HEAD'].includes(req.method)&&['/','/home.html'].includes(route)) {
      let page=html
      if(!data.demo) {
        let state
        try {state={latest:await latest()}} catch {state={error:true}}
        const json=JSON.stringify(state).replaceAll('<','\\u003c')
        page=page.replace('<!--sync-->',()=>'<script type="application/json" id="shared">'+json+'</script>')
      }
      return reply(200,page,'text/html')
    }
    if(data.demo||req.method!=='POST'||route!=='/layout')return reply(404)
    if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403)
    if(Number(req.headers['content-length'])>limit)return reply(413)
    let doc,base
    try {
      const chunks=[]
      let size=0
      for await(const chunk of req) {
        if((size+=chunk.length)>limit)return reply(413)
        chunks.push(chunk)
      }
      const input=JSON.parse(Buffer.concat(chunks).toString())
      doc=validate(input)
      base=input.base
    } catch {return reply(400)}
    try {
      const task=writing.then(()=>save(doc,base))
      writing=task.catch(()=>{})
      const revision=await task
      if(!revision)return reply(409)
      reply(200,JSON.stringify({revision}))
    } catch {reply(500)}
  })
}

export function start(html) {
  const port=Number(process.env.PORT||5173)
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT 应在 1 到 65535 之间')
  const server=layoutServer(html)
  server.on('error',err=>{
    const command=process.argv[1]===fileURLToPath(import.meta.url)?'node start.mjs':'npm start'
    console.error(err.code==='EADDRINUSE'?`端口已占用，可尝试 PORT=${port===5174?5175:5174} ${command}`:err.message)
    process.exitCode=1
  })
  server.listen(port,'127.0.0.1',()=>console.log('打开 http://127.0.0.1:'+port+'  按 Ctrl+C 停止'))
}
if(process.argv[1]===fileURLToPath(import.meta.url))start(await readFile(new URL('./home.html',import.meta.url),'utf8'))
