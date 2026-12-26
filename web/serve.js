import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { renderPage } from './build.js'

const port = Number(process.env.PORT || 5173)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT 应在 1 到 65535 之间')
const source = process.argv[2] || '../private/v01/scene.json'
let data
try {
  data = await readFile(source, 'utf8')
  console.log('正在加载', source)
} catch (error) {
  if (process.argv[2] || error.code !== 'ENOENT') throw error
  console.log('未找到私人场景，使用虚构示例。请参考 web/README.md 恢复 scene.json。')
  data = JSON.stringify((await import('./demo.js')).default)
}
const page = await renderPage(data)
const server = createServer((req,res) => {
  if (!['GET','HEAD'].includes(req.method) || !['/','/home.html'].includes(req.url.split('?')[0])) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
  res.end(page)
})
server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? '端口已占用，可尝试 PORT=5174 npm start' : err.message)
  process.exitCode = 1
})
server.listen(port,'127.0.0.1',()=>console.log('打开 http://127.0.0.1:'+port+'  按 Ctrl+C 停止'))
