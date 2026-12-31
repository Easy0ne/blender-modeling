import {spaceChecker} from './space.js'
import {planView} from './tool-map.js'

const $=id=>document.getElementById(id)
const label=(r,t)=>Math.round(r.total*t*10)/10+(r.unit==='mm'?' mm':'°')

export function cabinets(data,{current,snapshot,bedVisible,commit}){
  const checker=spaceChecker(data)
  const joints=data.groups.filter(g=>g.kind==='joint'&&data.groups.some(p=>p.id===g.parent&&p.kind==='furniture'))
  const dialog=$('auditDialog'),slider=$('auditAmount'),list=$('auditList'),apply=$('applyOpening')
  if(!joints.length){$('audit').hidden=true;return}
  let state,rows,result,plan,part
  function show(){
    const r=result,t=slider.valueAsNumber/100
    const risk=!!r.blocker&&t>=r.fraction
    const live=rows.find(p=>p.id===r.id).open
    const msg=$('auditInfo')
    msg.textContent=r.blocker?
      '从关闭位置开到约 '+label(r,r.fraction)+' 时可能碰到'+r.blocker+'。'+
      (risk?'请减小预览开度。':'当前预览停在干涉前。'):
      '从关闭到全开未检测到阻挡。全行程约 '+label(r,1)+'。'
    msg.classList.toggle('caution',!!r.blocker)
    $('auditValue').textContent=slider.value+'% · '+label(r,t)
    apply.disabled=risk||Math.abs(live-t)<1e-6
    apply.textContent=risk?'已达干涉范围':'应用开度 · 可撤销'
    const {x,y,hx,hy}=part.bounds
    const span=Math.max(hx,hy,r.unit==='mm'?r.total:0)*3.6
    const map=planView($('swingMap'),x-span/2,y-span/2,span,span)
    for(const g of plan)if(g.id!==r.id)map.background(g)
    for(let i=0;i<=30;i++)map.boxes(state.trace(r.id,i/30),'#97bce6')
    const obstacle=plan.find(p=>p.id===r.blockerId)
    if(obstacle)map.boxes(obstacle.boxes,'#d97844')
    map.boxes(state.trace(r.id,t),'#087460')
  }
  function choose(r,btn){
    for(const other of list.children)other.classList.toggle('active',other===btn)
    result=r
    const leaf=joints.find(g=>g.id===r.id)
    part=plan.find(p=>p.id===leaf.parent)
    $('swingName').textContent=r.name+'　·　当前 '+Math.round(rows.find(p=>p.id===r.id).open*100)+'%'
    slider.value=r.blocker?Math.max(0,Math.ceil(r.fraction*100)-1):100
    show()
  }
  slider.oninput=show
  $('audit').onclick=()=>{
    rows=snapshot()
    state=checker.update(rows,bedVisible())
    plan=state.plan()
    const checks=joints.map(g=>state.opening(g.id)).filter(Boolean)
    checks.sort((a,b)=>a.fraction-b.fraction)
    const count=checks.filter(r=>r.blocker).length
    $('auditSummary').textContent='共 '+checks.length+' 件　·　'+(count?count+' 件可能受阻':'未发现阻挡')
    list.replaceChildren()
    for(const r of checks){
      const btn=document.createElement('button'),b=document.createElement('b')
      btn.classList.toggle('caution',!!r.blocker)
      b.textContent=r.blocker?'约 '+label(r,r.fraction)+' 受阻':'可全开'
      btn.append(r.name,b)
      btn.onclick=()=>choose(r,btn)
      list.append(btn)
    }
    if(!checks.length)return
    const index=Math.max(0,checks.findIndex(r=>r.id===current()?.id))
    list.children[index].click()
    dialog.showModal()
    list.scrollTop=list.children[index].offsetTop-list.children[0].offsetTop
  }
  apply.onclick=()=>{
    if(apply.disabled)return
    const next=rows.map(p=>p.id===result.id?{...p,open:slider.valueAsNumber/100}:p)
    dialog.close()
    commit(next,result.id)
  }
}
