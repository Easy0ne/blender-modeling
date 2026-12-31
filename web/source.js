import {readFile} from 'node:fs/promises'

// Use the newest complete scene available. An explicit path must exist.
export async function sourceFile(explicit) {
  for(const path of explicit?[explicit]:['../private/v14/scene.json','../private/v13/scene.json','../private/v12/scene.json','../private/v11/scene.json','../private/v10/scene.json','../private/v09/scene.json','../private/v08/scene.json','../private/v07/scene.json','../private/v06/scene.json','../private/v05/scene.json','../private/v04/scene.json','../private/v01/scene.json']){
    try {
      const data=await readFile(path,'utf8')
      console.log('正在加载',path)
      return {data,path}
    } catch(error) {
      if(error.code!=='ENOENT'||explicit)throw error
    }
  }
}
