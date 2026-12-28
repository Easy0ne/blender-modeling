import {start} from './start.mjs'
import {renderPage} from './build.js'
import {sourceFile} from './source.js'

const scene=await sourceFile(process.argv[2])
if(!scene)console.log('未找到私人场景，使用虚构示例。请参考 web/README.md 恢复 scene.json。')
start(await renderPage(scene?.data??JSON.stringify((await import('./demo.js')).default)))
