import {spaceChecker} from './space.js'
import {align,measure,roots,transform} from './arrange.js'
import {planView} from './tool-map.js'

const $=id=>document.getElementById(id)
const rounded=n=>+n.toFixed(4)
const sides={R:[0,1],L:[0,-1],U:[1,1],D:[1,-1]}

export function arrangeDialog(data,items,{current,snapshot,bedVisible,commit}){
  const modal=$('arrangeDialog'),canvas=$('groupMap'),report=$('groupReport')
  const apply=$('applyGroup'),list=$('members'),ref=$('gapObject'),walls=$('wallLine')
  const checker=spaceChecker(data)
  const outlines=new Map(items.filter(g=>g.kind!=='joint').map(g=>{
    const {min:u,max:v}=g.bounds
    return [g.id,g.outline??[[u.x,u.y],[v.x,u.y],[v.x,v.y],[u.x,v.y]]]
  }))
  const lines=(data.axes??[]).flatMap((planes,axis)=>planes.map(([name,at,sign])=>({name,axis,sign,reference:at})))
  lines.forEach(({name,axis},i)=>walls.add(new Option('XY'[axis]+' · '+name,i)))
  $('wallMode').hidden=!lines.length
  const controls=[$('moveX'),$('moveY'),$('moveAngle')]
  const ids=new Set()
  let rows,pool,map,bodies,proposal,drag,wall=!!lines.length
  const first=()=>ids.values().next().value
  const move=()=>({x:controls[0].valueAsNumber,y:controls[1].valueAsNumber,angle:controls[2].valueAsNumber})
  function setMove({x=0,y=0,angle=0}={}){
    controls[0].value=rounded(x)
    controls[1].value=rounded(y)
    controls[2].value=rounded(angle)
  }
  function target(){
    if(wall)return lines[walls.selectedIndex]
    const [axis,sign]=sides[$('gapSide').value]
    return ref.value?{axis,sign,reference:ref.value}:null
  }
  function warn(msg){
    report.textContent=msg
    report.classList.add('caution')
    apply.disabled=true
  }
  function draw(plan,selected,conflicts,line){
    const {width,length,entryEdge=width}=data.room
    map=planView(canvas,0,0,entryEdge,length)
    map.floor(data.room)
    bodies=plan.filter(p=>pool.has(p.id))
    for(const body of plan)map.background(body)
    for(const body of plan){
      const color=conflicts.has(body.id)?'#d97844':selected.has(body.id)?'#14816d':
        !wall&&(body.id===ref.value||body.owner===ref.value)?'#6494ca':null
      if(color)map.boxes(body.boxes,color)
    }
    if(line)map.distance(line)
  }
  function update(){
    apply.disabled=true
    proposal=null
    const offset=move(),dest=target()
    $('alignGroup').disabled=!ids.size||!dest
    report.classList.remove('caution')
    try{
      if(Math.abs(offset.angle)>36000||Math.abs(offset.x)>100000||Math.abs(offset.y)>100000)throw Error('请检查移动量或角度')
      const next=transform(rows,ids,offset)
      const state=checker.update(next,bedVisible()),plan=state.plan()
      const selected=new Set([...ids,...plan.filter(p=>ids.has(p.owner)).map(p=>p.id)])
      const issues=state.issues.filter(issue=>issue.ids.some(id=>selected.has(id)))
      const line=ids.size&&dest?measure(next,ids,outlines,dest.axis,dest.sign,dest.reference):null
      draw(plan,selected,new Set(issues.flatMap(i=>i.ids)),line)
      $('gapHint').textContent=(line?'当前投影间距 '+(+line.gap.toFixed(1))+' mm。':'')+
        (wall?'摆正首件后沿墙面或延长线定位。':'按所选方向量到关闭时的外沿，负值表示越过参照边。')
      if(!ids.size){report.textContent='请勾选家具或独立落地物品';return}
      if(issues.length)return warn('可能重叠或越界 · '+issues[0].names.join('、'))
      proposal=next
      apply.disabled=!(offset.x||offset.y||offset.angle)
      if(drag){report.textContent='拖动中，松开后检查开合';return}
      const risks=data.groups.filter(g=>g.kind==='joint').map(g=>state.opening(g.id)).filter(r=>r?.blocker)
      report.textContent=risks.length?'未见摆放重叠，'+risks.length+' 件开合受阻 · '+risks[0].name+' 可能碰到'+risks[0].blocker:
        '未见摆放重叠或柜门、抽屉受阻。仅检查摆放终点。'
      report.classList.toggle('caution',!!risks.length)
    }catch(e){warn(e.message)}
  }
  function membership(){
    const last=ref.value
    ref.replaceChildren(...[...pool.values()].filter(g=>!ids.has(g.id)&&g.kind==='furniture').map(g=>new Option(g.name,g.id)))
    if(last&&[...ref.options].some(o=>o.value===last))ref.value=last
    $('chosenCount').textContent='已选 '+ids.size+' 件'
    $('pivotName').textContent=ids.size?'绕首件「'+pool.get(first()).name+'」旋转。改选会复位预览。':'跟随物品和抽屉自动一起移动。'
    for(const input of list.querySelectorAll('input'))input.checked=ids.has(input.value)
    setMove()
    update()
  }
  function toggle(id){
    if(ids.has(id))ids.delete(id)
    else ids.add(id)
    membership()
  }
  function mode(w){
    wall=w
    walls.hidden=!w
    ref.hidden=$('gapSide').hidden=w
    $('wallMode').setAttribute('aria-pressed',w)
    $('gapMode').setAttribute('aria-pressed',!w)
    $('alignGroup').textContent=w?'摆正并靠墙':'按间距定位'
  }
  $('arrange').onclick=()=>{
    rows=snapshot()
    pool=new Map(roots(data,rows).map(g=>[g.id,g]))
    ids.clear()
    const g=current()
    if(pool.has(g?.id))ids.add(g.id)
    else if(pool.has(g?.node.parent.userData.item?.id))ids.add(g.node.parent.userData.item.id)
    list.replaceChildren()
    for(const item of pool.values()){
      const label=document.createElement('label'),input=document.createElement('input')
      input.type='checkbox';input.value=item.id
      input.onchange=()=>toggle(item.id)
      const tag=document.createElement('small')
      tag.textContent=item.kind==='furniture'?'家具':'落地'
      label.append(input,item.name,tag)
      list.append(label)
    }
    mode(wall)
    membership()
    modal.showModal()
    list.scrollTop=0
    const checked=list.querySelector(':checked')
    if(checked)list.scrollTop=checked.parentElement.offsetTop-list.firstChild.offsetTop
  }
  $('clearGroup').onclick=()=>{ids.clear();membership()}
  $('resetGroup').onclick=()=>{setMove();update()}
  $('rotateGroup').onclick=()=>{setMove({...move(),angle:move().angle+90});update()}
  $('wallMode').onclick=()=>{mode(true);update()}
  $('gapMode').onclick=()=>{mode(false);update()}
  for(const el of [walls,ref,$('gapSide')])el.onchange=update
  for(const el of controls)el.oninput=update
  $('targetGap').oninput=()=>warn('点定位按钮预览新间距')
  $('alignGroup').onclick=()=>{
    try{
      const value=align(rows,ids,outlines,move(),{...target(),gap:$('targetGap').valueAsNumber,straight:wall})
      setMove(value)
      update()
    }catch(e){warn(e.message)}
  }
  canvas.onpointerdown=e=>{
    if(drag||e.button!==0)return
    const start=map.point(e),item=map.bodyAt(bodies,start)
    if(!item)return
    canvas.setPointerCapture(e.pointerId)
    drag={start,id:item.id,offset:move(),moved:false,pointer:e.pointerId}
  }
  canvas.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId||!ids.has(drag.id))return
    const [x,y]=map.point(e),dx=x-drag.start[0],dy=y-drag.start[1]
    if(!drag.moved&&Math.hypot(dx,dy)<20)return
    drag.moved=true
    const m=drag.offset
    setMove({x:m.x+Math.round(dx),y:m.y+Math.round(dy),angle:m.angle})
    update()
  }
  canvas.onpointerup=canvas.onpointercancel=e=>{
    if(!drag||e.pointerId!==drag.pointer)return
    const last=drag
    drag=null
    if(e.type==='pointercancel')setMove(last.offset)
    else if(!last.moved)return toggle(last.id)
    update()
  }
  modal.onclose=()=>{drag=null}
  apply.onclick=()=>{
    if(!proposal||apply.disabled)return
    modal.close()
    commit(proposal,first())
  }
}
