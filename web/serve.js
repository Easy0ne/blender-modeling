import { start } from './start.mjs'
import { readFile } from 'node:fs/promises'
import { renderPage } from './build.js'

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
start(await renderPage(data))
