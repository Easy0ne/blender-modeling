// Synthetic room for a fresh checkout. All dimensions are in mm.
const box = (pos,size,color,r=0) => ({type:'box',pos,size,color,r,mat:'plain',rot:[0,0,0]})
const group = (kind,id,name,pos,...parts) => ({kind,id,name,pos,parts,yaw:0,source:'虚构示例'})
const oak='#bd9163', mint='#498e82', wall='#eee8db'
export default {
  demo:true,room:{width:4200,length:4500,height:2700},
  groups:[
    group('floor','floor','地板',[0,0,0],box([2100,2250,-45],[4200,4500,90],'#e6d4b8')),
    group('wall','north','后墙',[0,0,0],box([2100,4550,1350],[4200,100,2700],wall)),
    group('wall','east','侧墙',[0,0,0],box([4250,2250,1350],[100,4500,2700],wall)),
    group('ceiling','ceil','顶面',[0,0,0],box([2100,2250,2750],[4200,4500,100],wall)),
    {bed:{center:[0,-580],size:[1630,1480],level:430,height:875},...group('furniture','demo-seat','示例沙发',[2100,3700,0],
      box([0,0,215],[1900,840,430],mint,75),box([0,340,625],[1900,195,500],mint,75),
      ...[-1,1].map(i=>box([i*875,0,500],[150,840,300],mint,55)))},
    group('furniture','demo-table','示例茶几',[2100,2100,0],
      box([0,0,390],[1300,700,70],oak,30),
      ...[-535,535].flatMap(x=>[-235,235].map(y=>box([x,y,180],[70,70,360],oak,9))))
  ]
}
