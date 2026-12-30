// Cell centres are fixed between layouts. Never silently relocate a blocked
// endpoint to a different side of a wall or obstacle.
export function pointAt({width,height,cols,rows},index){
  return [(index%cols+.5)*width/cols,(Math.floor(index/cols)+.5)*height/rows]
}
export function cellAt({width,height,cols,rows},[x,y]){
  return x>=0&&x<width&&y>=0&&y<height?Math.floor(x*cols/width)+cols*Math.floor(y*rows/height):-1
}

export function findRoute(grid,start,end){
  const {cols,span,limit}=grid
  const a=cellAt(grid,start),b=cellAt(grid,end)
  const fail=(reason,index)=>({reason,index,diameter:0,path:[]})
  if(!span[a])return fail('起点被占用',a)
  if(!span[b])return fail('终点被占用',b)
  if(a===b)return fail('请选两个不同的位置',a)
  const queue=new Int32Array(span.length),prev=new Int32Array(span.length)
  // Orthogonal connectivity determines reachability. Only use diagonal
  // shortcuts on the final pass and keep both adjoining cells clear.
  function reach(mm,diagonal=false){
    if(span[a]<mm||span[b]<mm)return false
    prev.fill(-1)
    prev[a]=a
    let head=0,tail=1
    queue[0]=a
    while(head<tail){
      const i=queue[head++],x=i%cols
      if(i===b)return true
      const left=x>0&&span[i-1]>=mm,right=x<cols-1&&span[i+1]>=mm
      for(const j of [i-cols,i+cols]){
        if(!(span[j]>=mm))continue
        if(prev[j]<0){prev[j]=i;queue[tail++]=j}
        if(!diagonal)continue
        if(left&&span[j-1]>=mm&&prev[j-1]<0){prev[j-1]=i;queue[tail++]=j-1}
        if(right&&span[j+1]>=mm&&prev[j+1]<0){prev[j+1]=i;queue[tail++]=j+1}
      }
      if(left&&prev[i-1]<0){prev[i-1]=i;queue[tail++]=i-1}
      if(right&&prev[i+1]<0){prev[i+1]=i;queue[tail++]=i+1}
    }
    return false
  }
  let lo=0,hi=Math.floor(Math.min(span[a],span[b],limit)/10)+1
  while(hi-lo>1){
    const mid=(lo+hi)>>1
    if(reach(mid*10))lo=mid
    else hi=mid
  }
  const diameter=lo*10
  if(!diameter||!reach(diameter,true))return fail('没有找到连通路线',-1)
  let index=b
  const path=[]
  for(let i=b;;i=prev[i]){
    path.push(i)
    if(span[i]<span[index])index=i
    if(i===a)break
  }
  return {path:path.reverse(),index,diameter,reason:''}
}
