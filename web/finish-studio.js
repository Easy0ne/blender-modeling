const $=id=>document.getElementById(id)

export function finishStudio(book,{current,preview,commit,context}){
  if(!book)return
  const {zones,presets}=book
  const dialog=$('studio'),launch=$('decorate')
  launch.hidden=false
  const ids=Object.keys(zones)
  let trial,baseline=false,active=ids[0]
  const pressed=(button,on)=>button.setAttribute('aria-pressed',String(on))
  const same=other=>ids.every(id=>trial[id]===other[id])
  const tabs=[],sections=[],styles=[]
  const button=(parent,name,click)=>{
    const b=document.createElement('button')
    b.textContent=name
    b.onclick=click
    parent.append(b)
    return b
  }
  function select(id){
    active=id
    for(const [zone,tab] of tabs)pressed(tab,id===zone)
    for(const [zone,section] of sections)section.classList.toggle('chosen',zone===id)
    $('finishHint').textContent=zones[id].hint||'原貌保留当前布局，仅对比各区材质。'
  }
  function update(base=false){
    baseline=base
    $('finishContext').textContent=(base?'原貌':'试装')+'　/　'+context()
    pressed($('finishBase'),base)
    pressed($('finishTrial'),!base)
    for(const [style,b] of styles)pressed(b,same(style.finishes))
    for(const [zone,,label,buttons] of sections){
      label.textContent=zones[zone].choices[trial[zone]]?.name??'原貌'
      for(const [key,b] of buttons)pressed(b,key===(trial[zone]??''))
    }
    select(active)
    $('finishInfo').textContent=base?'正在看原貌，试装选择已保留。':
      (same(current())?'仅预览材质，保留摆放与光照。':'应用后可撤销，保存时才同步。')
    $('finishReset').disabled=!Object.keys(trial).length
    $('applyFinish').disabled=base||same(current())
    preview(base?{}:trial)
  }
  for(const [id,style] of Object.entries(presets)){
    const b=button($('styles'),style.name,()=>{trial={...style.finishes};update()})
    b.dataset.style=id
    const strip=document.createElement('span')
    for(const zone of ids){
      const opt=zones[zone].choices[style.finishes[zone]]
      if(!opt)continue
      const tile=document.createElement('i')
      tile.style.backgroundColor=opt.color
      strip.append(tile)
    }
    b.prepend(strip)
    styles.push([style,b])
  }
  for(const id of ids){
    const {name,choices}=zones[id]
    const tab=button($('zoneTabs'),name,()=>select(id))
    tab.dataset.zone=id
    tabs.push([id,tab])
    const section=document.createElement('section')
    const heading=document.createElement('div'),label=document.createElement('span')
    heading.append(name,label)
    const row=document.createElement('div')
    row.className='swatches'
    const buttons=[]
    for(const [key,option] of [['',{name:'原貌'}],...Object.entries(choices)]){
      const b=button(row,option.name,()=>{
        if(key)trial[id]=key
        else delete trial[id]
        active=id
        update()
      })
      b.dataset.choice=key
      b.setAttribute('aria-label',name+' · '+option.name)
      b.title=name+' · '+option.name
      const sample=document.createElement('i')
      sample.className=option.mat??'original'
      if(key)sample.style.backgroundColor=option.color
      b.prepend(sample)
      buttons.push([key,b])
    }
    section.dataset.zone=id
    section.onpointerenter=()=>select(id)
    section.onfocusin=()=>select(id)
    section.append(heading,row)
    $('finishZones').append(section)
    sections.push([id,section,label,buttons])
  }
  launch.onclick=()=>{
    trial={...current()}
    update()
    dialog.showModal()
    dialog.querySelector('.finishBody').scrollTop=0
  }
  $('finishReset').onclick=()=>{trial={};update()}
  $('finishBase').onclick=()=>update(true)
  $('finishTrial').onclick=()=>update()
  $('leaveStudio').onclick=()=>dialog.close()
  dialog.onclose=()=>preview(current())
  $('applyFinish').onclick=()=>{
    if(!baseline&&!same(current()))commit(trial)
    dialog.close()
  }
}
