// All dimensions refer to the immutable original model. A ruler in the live
// scene can give a different result after furniture has moved.
export function sizeOf({start,end}){
  return +Math.hypot(...start.map((v,i)=>v-end[i])).toFixed(2)
}
export function reading(text,scale){
  const mm=Number(text)*scale
  if(!/^\d+(\.\d+)?$/.test(text.trim())||!Number.isFinite(mm)||mm<.1||mm>100000)
    throw Error('请输入大于零的有效尺寸，并检查单位')
  return +mm.toFixed(2)
}
export function surveyFile(items,key,values){
  return {type:'home.measurements',version:1,scene:key,units:'mm',
    records:items.filter(item=>values.has(item.id)).map(item=>({
      id:item.id,title:item.title,endpoints:item.note,model:sizeOf(item),measured:values.get(item.id)
    }))}
}
export function readSurvey(items,key,doc,prior=[]){
  if(doc?.type!=='home.measurements'||doc.version!==1||!(doc.scene===key||prior.includes(doc.scene))||
     doc.units!=='mm'||!Array.isArray(doc.records))throw Error('请导入本版住宅的复尺记录')
  const values=new Map()
  for(const row of doc.records){
    const item=items.find(c=>c.id===row?.id)
    if(!item||values.has(row.id)||row.model!==sizeOf(item)||row.endpoints!==item.note||!Number.isFinite(row.measured))
      throw Error('复尺编号、基准或读数异常，未导入')
    values.set(row.id,reading(String(row.measured),1))
  }
  return values
}

export function pairResult(pair,items,values){
  const model=id=>sizeOf(items.find(i=>i.id===id))
  const diff=(a,b)=>+(a-b).toFixed(2)+' mm'
  const actual=values.has(pair.a)&&values.has(pair.b)?diff(values.get(pair.a),values.get(pair.b)):'请先记录两项读数'
  return pair.name+'　模型 '+diff(model(pair.a),model(pair.b))+'　实测 '+actual+'。'+pair.note
}

const $=id=>document.getElementById(id)
function diagram(item){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 424 184')
  function add(tag,attrs,content=''){
    const el=document.createElementNS(svg.namespaceURI,tag)
    for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value)
    el.textContent=content
    svg.append(el)
  }
  const {rects,start,end}=item
  const xs=rects.flatMap(([x,,w])=>[x,x+w]),ys=rects.flatMap(([,y,,h])=>[y,y+h])
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.max(...ys),bottom=Math.min(...ys)
  const horizontal=start[1]===end[1]
  const scale=Math.min(304/(right-left),131/(top-bottom))
  const x=v=>(horizontal?212:246)+(v-(left+right)/2)*scale
  const y=v=>83-(v-(top+bottom)/2)*scale
  for(const [u,v,w,h,label] of rects){
    add('rect',{x:x(u),y:y(v+h),width:w*scale,height:h*scale,rx:4,fill:'#e2e9df',stroke:'#9cb3a5'})
    if(label)add('text',{x:x(u+w/2),y:y(v+h/2)+4,'text-anchor':'middle'},label)
  }
  add('text',{x:12,y:19,fill:'#67817a'},item.view)
  const a=x(start[0]),b=y(start[1]),c=x(end[0]),d=y(end[1])
  const line={stroke:'#bf551e','stroke-width':2.5}
  add('line',{x1:a,y1:b,x2:c,y2:d,...line})
  for(const [u,v] of [[a,b],[c,d]]){
    add('circle',{cx:u,cy:v,r:4.6,fill:'#fff',...line})
  }
  const tx=horizontal?(a+c)/2:Math.max(48,a-51)
  const ty=horizontal?Math.min(168,Math.max(15,(b+d)/2+21)):(b+d)/2
  add('rect',{x:tx-36,y:ty-11,width:72,height:22,fill:'#fff7ea',rx:6})
  add('text',{x:tx,y:ty+4,fill:'#934019','text-anchor':'middle','font-weight':600},sizeOf(item)+' mm')
  $('diagram').replaceChildren(svg)
}

export function measurements(data,key){
  const items=data.checks
  if(!items?.length)return
  const modal=$('measurements'),field=$('actual'),store='home.checks.'+key
  let values=new Map(items.filter(item=>Number.isFinite(item.measured)).map(item=>[item.id,item.measured]))
  let index=0,scale=1
  const note=msg=>$('surveyNote').textContent=msg
  const tip='仅在此浏览器记录原貌读数。请导出备份，复尺不会改动布局或模型。'
  note(tip)
  try{
    const cached=localStorage.getItem(store)
    if(cached)values=readSurvey(items,key,JSON.parse(cached))
  }catch{note('无法读取本地记录，请先导入备份。')}
  const buttons=items.map((item,i)=>{
    const button=document.createElement('button')
    button.onclick=()=>show(i)
    $('targets').append(button)
    return button
  })
  function status(){
    const item=items[index]
    const msg=$('delta')
    const saved=values.get(item.id)
    msg.classList.remove('warning')
    if(!field.value.trim()){
      msg.textContent=saved?'清空后点记录可删除本项':'输入读数，对比原貌模型'
      return
    }
    try{
      const actual=reading(field.value,scale)
      const diff=+(actual-sizeOf(item)).toFixed(2)
      msg.textContent=(saved===actual?'已记录':'待记录')+' · '+(diff===0?'与模型一致':'比模型'+(diff>0?'大 ':'小 ')+Math.abs(diff)+' mm')
      msg.classList.toggle('warning',Math.abs(diff)>=20)
    }catch(e){msg.textContent=e.message;msg.classList.add('warning')}
  }
  function show(i){
    index=i
    const item=items[i]
    $('progress').textContent='已记录 '+values.size+' / '+items.length
    buttons.forEach((b,n)=>{
      b.classList.toggle('active',n===i)
      b.toggleAttribute('data-recorded',values.has(items[n].id))
      b.textContent=items[n].title
      const label=document.createElement('small')
      label.textContent=values.has(items[n].id)?values.get(items[n].id)+' mm':'待测'
      b.append(label)
    })
    $('instructions').textContent=item.note
    $('readings').textContent='模型 '+sizeOf(item)+' mm · '+item.source+
      (item.reference!=null?'　扫描约 '+item.reference+' mm':'')
    const pair=data.surveyPairs?.find(p=>p.a===item.id||p.b===item.id)
    $('pairNote').hidden=!pair
    if(pair)$('pairNote').textContent=pairResult(pair,items,values)
    diagram(item)
    field.value=values.has(item.id)?+(values.get(item.id)/scale).toFixed(4):''
    $('writeChecks').disabled=!values.size
    status()
  }
  function save(next){
    values=next
    try{
      localStorage.setItem(store,JSON.stringify(surveyFile(items,key,values)))
      note(tip)
    }catch{note('浏览器存储不可用。关闭页面前请导出记录。')}
    show(index)
  }
  $('survey').hidden=false
  $('survey').onclick=()=>{show(index);modal.showModal()}
  $('units').onchange=()=>{
    const next=Number($('units').value)
    if(field.value.trim()){
      try{field.value=+(reading(field.value,scale)/next).toFixed(4)}
      catch{$('units').value=scale;status();return}
    }
    scale=next
    status()
  }
  $('record').onclick=()=>{
    const next=new Map(values),id=items[index].id
    if(!field.value.trim()&&values.has(id)){
      if(!confirm('删除这一项卷尺读数？'))return
      next.delete(id)
    }else{
      try{next.set(id,reading(field.value,scale))}
      catch(e){$('delta').textContent=e.message;field.focus();return}
    }
    save(next)
  }
  field.oninput=status
  field.onkeydown=e=>{if(e.key==='Enter')$('record').click()}
  $('writeChecks').onclick=()=>{
    const doc=surveyFile(items,key,values)
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}))
    a.download='measurements-'+Date.now()+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  }
  $('readChecks').onclick=()=>$('checkFile').click()
  $('checkFile').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    try{
      if(file.size>256*1024)throw Error('文件太大，请选择复尺 JSON')
      const rows=readSurvey(items,key,JSON.parse(await file.text()),data.surveySources)
      if([...rows].some(([id,v])=>values.has(id)&&values.get(id)!==v)&&
         !confirm('导入的读数与当前记录不同，覆盖冲突项？'))return
      save(new Map([...values,...rows]))
    }catch(err){note(err instanceof SyntaxError?'无法解析复尺 JSON':err.message)}
    finally{e.target.value=''}
  }
}
