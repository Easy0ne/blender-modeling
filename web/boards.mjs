// Alternate floor, in room coordinates. Use the same seams in both renderers.
// Each rectangle is [left, bottom, right, top], and all surfaces end at z = 0.
export function boards(rects,width=180,length=1200){
  const parts=[]
  const box=(pos,size,mat,color)=>({type:'box',pos,size,color,r:0,rot:[0,0,0],mat})
  for(const [x,y,right,top] of rects){
    parts.push(box([(x+right)/2,(y+top)/2,-54.5],[right-x,top-y,75],'plain','#574432'))
    for(let i=0;x+i*width<right;i++){
      const left=x+i*width,w=Math.min(width,right-left)
      for(let j=0;;j++){
        const start=y+length*(j-(i%3)/3)
        if(start>=top)break
        const bottom=Math.max(y,start),h=Math.min(top,start+length)-bottom
        if(w<=2||h<=2)continue
        const tone=[1,.94,.88,1.06,1.1][(17*i+11*j+i*j)%5]
        const p=box([left+w/2,bottom+h/2,-8],[w-1.6,h-1.6,16],'wood','#c89c70')
        parts.push({...p,r:.7,zone:'floor',tone})
      }
    }
  }
  return parts
}
