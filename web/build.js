import {sourceFile} from './source.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = fileURLToPath(new URL('.', import.meta.url))
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, destination = '../private/v13/home.html'] = process.argv.slice(2)
  const scene=await sourceFile(input)
  if(!scene)throw Error('请先放好私人场景 scene.json，示例可用 npm start 打开')
  const {data,path:source}=scene
  if (path.resolve(source) === path.resolve(destination)) throw new Error('请另选输出文件')
  await mkdir(path.dirname(path.resolve(destination)), {recursive:true})
  await writeFile(destination, await renderPage(data))
  console.log(destination)
}

export async function renderPage(data) {
  const parsed = JSON.parse(data)
  const { groups, room } = parsed
  if (!room.width || !room.length || !groups.length || new Set(groups.map(g=>g.id)).size !== groups.length) {
    throw new Error('缺少房间尺寸，或存在重复物品编号')
  }
  // Identity follows the source bytes shared with Blender. The browser only
  // needs the JSON values, without the human-readable file's indentation.
  const compact = JSON.stringify(parsed)
  const id = createHash('sha256').update(data).digest('hex').slice(0,16)
  const bundle = await build({ absWorkingDir: root, entryPoints: ['viewer.js'], write:false, bundle:true, format:'iife', target:'es2020', minify:true })
  const load = file => readFile(path.join(root,file),'utf8')
  const licenses = (await Promise.all(['three','lucide'].map(n=>load('node_modules/'+n+'/LICENSE')))).join('\n')
  const css = await load('styles.css')
  return (await load('index.html'))
    .replace('<!--style-->', ()=>'<style>'+css+'</style>')
    .replace('<!--data-->',()=>'<script type="application/json" id="data" data-key="'+id+'">'+compact.replaceAll('<','\\u003c')+'</script>')
    .replace('<!--script-->',()=>'<script>/*\n'+licenses+'\n*/\n'+bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>')
}
