import {displayScale,floorPolish,setBalcony} from './interior.js'

const $=id=>document.getElementById(id)

export function viewSettings({scene,renderer,groups,data,draw,resize,changeFov,resolution}){
  const panel=$('lookPanel'),toggle=$('settings')
  const quality=$('quality'),height=$('seatHeight'),lens=$('fov')
  const study=$('balcony'),depth=$('depth'),base=data.balcony?.depth
  const qualityHints={
    fast:'降低分辨率，保留家具落地阴影，关闭额外渲染。',
    normal:'停下后补充接触阴影，适合日常试摆。',
    fine:'室内静止后补充一层倒影，依次优先穿衣镜、玻璃和地砖。'
  }
  let polish
  function show(open){
    panel.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
    toggle.classList.toggle('active',open)
  }
  toggle.onclick=()=>show(panel.hidden)
  $('viewDone').onclick=()=>show(false)
  document.addEventListener('pointerdown',e=>{
    if(!$('options').contains(e.target))show(false)
  })
  document.addEventListener('keydown',e=>{
    if(!panel.hidden&&e.key==='Escape'){
      show(false)
      e.preventDefault()
      e.stopImmediatePropagation()
      toggle.focus()
    }
  },true)
  function updateQuality(){
    renderer.domElement.dataset.reflection='none'
    resolution(quality.value==='fast'?1024:2048)
    renderer.shadowMap.needsUpdate=true
    $('qualityHint').textContent=qualityHints[quality.value]
    toggle.title='视图设置 · '+quality.selectedOptions[0].text
  }
  try{
    const saved=localStorage.getItem('home.quality')
    if(Object.prototype.hasOwnProperty.call(qualityHints,saved))quality.value=saved
  }catch{}
  quality.onchange=()=>{
    updateQuality()
    try{localStorage.setItem('home.quality',quality.value)}catch{}
    resize()
  }
  updateQuality()
  $('study').hidden=!base
  if(base)depth.value=base/10
  function updateBalcony(){
    if(!base)return
    const value=depth.valueAsNumber
    setBalcony(groups,base,study.checked?value*10:0)
    $('depthRow').hidden=$('studyNote').hidden=!study.checked
    $('studyNote').textContent='模拟阳台 · '+value+' cm'
    $('depthText').textContent=value+' cm'
    renderer.shadowMap.needsUpdate=true
    draw()
  }
  study.onchange=depth.oninput=updateBalcony
  height.oninput=()=>{
    $('eyeText').textContent=height.value+' cm'
    draw()
  }
  lens.oninput=()=>changeFov(lens.valueAsNumber)
  let initialFov
  function fov(value){
    lens.value=Math.round(value)
    $('fovText').textContent=lens.value+'°'
  }
  $('viewReset').onclick=()=>{
    height.value=height.defaultValue
    height.oninput()
    quality.value='normal'
    quality.onchange()
    study.checked=false
    if(base)depth.value=base/10
    updateBalcony()
    if(initialFov)changeFov(initialFov)
  }
  function view(seated,value){
    $('calibration').hidden=!seated
    $('eyeText').textContent=height.value+' cm'
    initialFov=value
    $('lens').hidden=!value
    if(value)fov(value)
  }
  function settle(camera,shade,inside){
    if(quality.value==='fast')return
    if(quality.value==='fine'&&inside){
      polish??=floorPolish(scene,groups,renderer)
      renderer.domElement.dataset.reflection=polish(camera)||'none'
    }
    // The shadow map from the preceding frame is still valid for this camera.
    const auto=renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate=false
    try{shade(camera)}
    finally{
      polish?.(false)
      renderer.shadowMap.autoUpdate=auto
    }
  }
  return {view,fov,settle,height:()=>height.valueAsNumber*10,
    scale:(w,h)=>displayScale(quality.value,w,h,window.devicePixelRatio)}
}
