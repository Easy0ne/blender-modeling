// Only a page delivered by the local app contains the shared state.
const $=id=>document.getElementById(id)

export function savedLayouts({loadLayout,layout,notify,saveLocal}) {
  const state=JSON.parse($('shared')?.textContent||'null')
  const badge=$('connection')
  const dialog=$('new')
  const submit=$('nameForm').querySelector('.solid')
  let busy=false,latest=state?.latest
  function status(text,warning=false) {
    badge.hidden=false
    badge.textContent=text
    badge.title=text
    badge.classList.toggle('warning',warning)
  }
  function showLatest() {
    $('latest').hidden=!latest
    if(latest)$('latest').textContent='共享布局 · '+latest.name
  }
  $('latest').onclick=()=>{
    $('library').close()
    loadLayout(latest)
  }
  if(state) {
    $('libraryNote').textContent='本机共享最近保存的布局。下方历史方案保存在此浏览器，重要方案请导出备份。'
    if(state.error)status('共享文件异常',true)
    else if(latest) {
      loadLayout(latest)
      status('已载入 · '+latest.name)
      showLatest()
    } else status('保存时同步 Blender')
  }
  function prepare(name) {
    $('name').value=name
    $('saveNote').textContent=state?'保存到本机。Blender 的「我的家」插件会读取这次保存的家具位置与角度。':'仅保存在当前浏览器。用本机服务打开真实场景可同步 Blender。'
    $('saveError').hidden=true
    submit.textContent=state?'保存并同步':'保存'
    dialog.showModal()
    $('name').select()
  }
  dialog.oncancel=ev=>{if(busy)ev.preventDefault()}
  $('cancel').onclick=()=>dialog.close()
  $('nameForm').onsubmit=async ev=>{
    ev.preventDefault()
    const name=$('name').value.trim()
    if(!name||busy)return
    const doc={name,...layout()}
    busy=submit.disabled=$('name').disabled=$('cancel').disabled=true
    let error=''
    if(state){
      submit.textContent='正在保存…'
      const abort=new AbortController()
      const timer=setTimeout(()=>abort.abort(),8000)
      try{
        const result=await fetch('/layout',{method:'POST',signal:abort.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({...doc,base:latest?.revision??null})})
        if(result.status===409)error='其他页面已更新共享布局。请刷新后从「方案」找回本次试摆，再保存。'
        else if(!result.ok)error='共享布局写入失败，请检查本机服务和文件权限。'
        else{
          const {revision}=await result.json()
          if(!revision)throw Error()
          latest={...doc,revision}
          showLatest()
          status('已共享 · '+name)
        }
      }catch{error='未确认写入共享布局，请检查本机服务后刷新。'}
      finally{clearTimeout(timer)}
    }
    const stored=saveLocal(doc)
    busy=submit.disabled=$('name').disabled=$('cancel').disabled=false
    if(error || (!stored&&!state)){
      if(state)status('共享未确认',true)
      $('saveError').textContent=(stored?'已保存在当前浏览器。':'浏览器保存失败，请导出备份。')+error
      $('saveError').hidden=false
      submit.textContent='重试'
      return
    }
    dialog.close()
    notify(state?(stored?'已写入 Blender 共享布局':'已共享，浏览器历史保存失败，请导出备份'):'已另存为「'+name+'」')
  }
  return prepare
}
