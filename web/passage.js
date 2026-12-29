import * as T from 'three'

const $=id=>document.getElementById(id)

export function passage(scene,plan,draw) {
  let mesh,state
  const form=$('passage')
  function render() {
    const {width,height,cols,rows,cells}=state.map(Number($('width').value))
    if(!mesh) {
      const tex=new T.DataTexture(new Uint8Array(cells.length*4),cols,rows)
      tex.colorSpace=T.SRGBColorSpace
      mesh=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({
        transparent:true,map:tex,depthWrite:false
      }))
      mesh.rotation.x=-Math.PI/2
      mesh.position.set(width/2,6,-height/2)
      mesh.renderOrder=30
      scene.add(mesh)
    }
    const tex=mesh.material.map
    const palette=[[0,0,0,0],[234,132,49,85],[10,159,137,158]]
    for(let i=0;i<cells.length;i++)tex.image.data.set(palette[cells[i]],i*4)
    tex.needsUpdate=true
    mesh.visible=true
    draw()
  }
  function close() {
    form.hidden=true
    $('walk').classList.remove('active')
    $('walk').setAttribute('aria-pressed','false')
    if(mesh)mesh.visible=false
    draw()
  }
  $('walk').onclick=()=>{
    if(!form.hidden)return close()
    plan()
    form.hidden=false
    $('walk').classList.add('active')
    $('walk').setAttribute('aria-pressed','true')
    render()
  }
  $('width').onchange=render
  function sync(updated,dragging) {
    state=updated
    if(form.hidden)return
    if(dragging)mesh.visible=false
    else render()
  }
  return {sync,close,walkMap:()=>state.map(460)}
}
