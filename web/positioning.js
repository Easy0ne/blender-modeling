import {projected,offset,locate,orderedPlanes} from './reference.js'
import {spaceChecker} from './space.js'

const $=id=>document.getElementById(id)
const fmt=v=>+v.toFixed(2)
function sketch(room,points,before,lines){
  const {width:w,length:l,entryEdge:e=w,step:s=l,entryEnd:t=l}=room
  const svg=$('referencePlan')
  svg.replaceChildren()
  const x=p=>30+p*scale, y=p=>287-p*scale
  const scale=Math.min(255/e,260/l)
  function shape(tag,attrs){
    const n=document.createElementNS(svg.namespaceURI,tag)
    for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value)
    svg.append(n)
    return n
  }
  function polygon(coords,style){
    shape('polygon',{points:coords.map(([u,v])=>x(u)+','+y(v)).join(' '),...style})
  }
  polygon([[0,0],[w,0],[w,s],[e,s],[e,t],[w,t],[w,l],[0,l]],{fill:'#fff',stroke:'#789389','stroke-width':2})
  polygon(before,{fill:'#ebeeea',stroke:'#9ca99e','stroke-dasharray':'4 3'})
  polygon(points,{fill:'#8ccdb7',stroke:'#075e54','stroke-width':1.6})
  for(const [axis,[,at,sign]] of lines.entries()){
    const p=points.reduce((a,b)=>sign*b[axis]<sign*a[axis]?b:a)
    const a=axis?x(p[0]):x(at),b=axis?y(at):y(p[1])
    const color=axis?'#ae5b21':'#245d99'
    shape('line',{x1:axis?x(0):a,y1:axis?b:y(0),x2:axis?x(e):a,y2:axis?b:y(l),stroke:color,'stroke-width':2,'stroke-dasharray':'5 3'})
    shape('line',{x1:a,y1:b,x2:x(p[0]),y2:y(p[1]),stroke:color,'stroke-width':2.4})
    shape('circle',{cx:x(p[0]),cy:y(p[1]),r:3.6,fill:color})
    shape('text',{x:axis?12:a,y:axis?b+4:16,'text-anchor':'middle',fill:color,'font-weight':700}).textContent=axis?'Y':'X'
  }
}

export function positioning(data,{current,snapshot,apply}){
  if(!data.axes)return
  const modal=$('positioning')
  const fields=[$('offsetX'),$('offsetY')],ranges=[$('planeX'),$('planeY')]
  const units=$('positionUnits')
  // Keep the editor's cached walk map and live transforms untouched while previewing.
  const checker=spaceChecker(data)
  let outline,pose,before,rows,axes,proposal,scale
  const selected=()=>ranges.map((el,k)=>axes[k][el.selectedIndex])
  function resetField(i){
    fields[i].value=fmt(offset(before,i,selected()[i])/scale)
    fields[i].dataset.initial=fields[i].value
  }
  function update(){
    const label=$('positionFeedback')
    label.classList.remove('caution')
    proposal=null
    try{
      const lines=selected()
      const values=fields.map(f=>{
        if(f.value==='')throw Error('请填写两个方向的距离')
        return f.value===f.dataset.initial?null:f.valueAsNumber*scale
      })
      const result=locate(outline,pose,lines,values)
      const points=projected(outline,result)
      sketch(data.room,points,before,lines)
      const test=rows.map(r=>r.id===pose.id?result:r)
      const affected=new Set([pose.id,...rows.filter(r=>r.parent===pose.id).map(r=>r.id),
        ...data.groups.filter(g=>g.kind==='joint'&&g.parent===pose.id).map(g=>g.id)])
      const issue=checker.update(test,$('bed').classList.contains('active')).issues.find(r=>r.ids.some(id=>affected.has(id)))
      const [dx,dy]=result.pos.map((v,i)=>fmt(v-pose.pos[i]))
      label.textContent='移动量　X '+dx+' mm　Y '+dy+' mm'
      if(issue){
        label.textContent+='。可能重叠或越界，涉及'+issue.names.join('、')
        label.classList.add('caution')
      }else if(dx||dy)proposal=result
    }catch(error){
      label.classList.add('caution')
      label.textContent=error.message
    }
    $('applyPosition').disabled=!proposal
  }
  $('position').onclick=()=>{
    const g=current()
    if(!g?.outline)return
    rows=snapshot()
    pose=rows.find(r=>r.id===g.id)
    outline=g.outline
    before=projected(outline,pose)
    scale=Number(units.value)
    $('positionName').textContent=g.name
    axes=data.axes.map((planes,i)=>orderedPlanes(planes,i,before,data.room))
    for(const [i,list] of ranges.entries()){
      list.replaceChildren(...axes[i].map(([name])=>new Option(name)))
      resetField(i)
    }
    update()
    modal.showModal()
  }
  for(const [i,el] of ranges.entries()){
    el.onchange=()=>{resetField(i);update()}
    fields[i].oninput=update
  }
  units.onchange=()=>{
    const old=scale
    scale=Number(units.value)
    for(const [i,f] of fields.entries()){
      const unedited=f.value===f.dataset.initial,value=f.valueAsNumber
      resetField(i)
      if(!unedited)f.value=Number.isFinite(value)?+((value*old)/scale).toFixed(4):''
    }
    update()
  }
  $('locateForm').onsubmit=e=>{
    e.preventDefault()
    if(!proposal||pose.id!==current()?.id)return
    modal.close()
    apply(proposal)
  }
}
