// Synthetic room for a fresh checkout. All dimensions are in mm.
import {readFileSync} from 'node:fs'
import {boards} from './boards.mjs'
const finishBook=JSON.parse(readFileSync(new URL('./finishes.json',import.meta.url),'utf8'))
const box = (pos,size,color,r=0) => ({type:'box',pos,size,color,r,mat:'plain',rot:[0,0,0]})
const group = (kind,id,name,pos,...parts) => ({kind,id,name,pos,parts,yaw:0,source:'虚构示例'})
const oak='#bd9163', mint='#498e82', wall='#eee8db'
const demo={
  finishBook,
  demo:true,room:{width:4200,length:4500,height:2700,orientation:{windowAzimuth:225,northYaw:-45}},
  routes:[{name:'示例 · 斜穿客厅',start:[3200,750],end:[580,3600]}],
  routeTrials:[{name:'靠边摆放',note:'试着将茶几移向右侧，书册随桌移动。',bed:false,
    moves:[{id:'demo-table',pos:[3420,2100,0],yaw:0}]}],
  axes:[[['左墙',0,1],['右墙',4200,-1]],[['下边界',0,1],['上墙',4500,-1]]],
  views:[
    {name:'示例客厅',eye:[2100,4160,1520],target:[2100,2050,640],fov:60},
    {name:'示例沙发',anchor:'demo-seat',eye:[2100,3700,1130],target:[2100,520,940],fov:54},
    {name:'书册与桌面',follow:'demo-table',eye:[2860,3140,940],target:[2200,2100,420],fov:42}
  ],
  checks:[
    {id:'example',title:'示例茶几长边',note:'虚构示例。沿桌面长边量两端外沿，仅用于试用复尺功能。',
      source:'示例',view:'俯视',rects:[[0,0,1300,700,'茶几']],start:[0,0],end:[1300,0]},
    {id:'short',title:'示例茶几短边',note:'沿桌面短边从前沿量到后沿。',
      source:'示例',view:'俯视',rects:[[0,0,1300,700,'茶几']],start:[0,0],end:[0,700]}
  ],
  groups:[
    group('floor','floor','地板',[0,0,0],{...box([2100,2250,-45],[4200,4500,90],'#e6d4b8'),mat:'tile'}),
    group('wall','north','后墙',[0,0,0],{...box([2100,4550,1350],[4200,100,2700],wall),mat:'plaster'}),
    group('wall','east','侧墙',[0,0,0],box([4250,2250,1350],[100,4500,2700],wall)),
    group('ceiling','ceil','顶面',[0,0,0],box([2100,2250,2750],[4200,4500,100],wall)),
    {outline:[[-950,-420],[950,-420],[950,437.5],[-950,437.5]],bed:{center:[0,-580],size:[1630,1480],level:430,height:875},...group('furniture','demo-seat','示例沙发',[2100,3700,0],
      box([0,0,215],[1900,840,430],mint,75),box([0,340,625],[1900,195,500],mint,75),
      ...[-1,1].map(i=>box([i*875,0,500],[150,840,300],mint,55)))},
    {outline:[[-650,-350],[650,-350],[650,350],[-650,350]],surface:[1300,700,425],...group('furniture','demo-table','示例茶几',[2100,2100,0],
      box([0,0,390],[1300,700,70],oak,30),
      ...[-535,535].flatMap(x=>[-235,235].map(y=>box([x,y,180],[70,70,360],oak,9))))},
    {outline:[[-500,-230],[500,-230],[500,230],[453,243],[90,282.5],[-90,282.5],[-453,243],[-500,230]],surface:[1000,460,615],...group('furniture','demo-cabinet','示例矮柜',[900,350,0],
      box([0,0,595],[1000,460,40],oak,6),
      box([0,0,95],[1000,460,40],oak,6),
      ...[-480,480].map(x=>box([x,0,345],[40,460,460],oak,5)))},
    {parent:'demo-table',...group('prop','demo-book','示例书册',[235,0,425],
      box([0,0,18],[180,240,36],mint,4),box([0,0,18],[182,238,28],wall,2))},
    {parent:'demo-cabinet',motion:[0,340,0,0],...group('joint','demo-drawer','示例抽屉',[0,0,0],
      box([0,230,345],[906,26,436],mint,6),box([0,0,140],[885,420,24],oak,3),
      ...[-430,430].map(x=>box([x,0,278],[20,407,300],oak,4)),
      box([0,-197,278],[875,22,300],oak,3),box([0,260,344],[180,45,24],oak,3))}
  ]
}
for(const g of demo.groups){
  if(g.kind==='floor')g.plankParts=boards([[0,0,4200,4500]])
  for(const p of g.parts){
    p.zone={floor:'floor',north:'accent',east:'paint','demo-seat':'sofa','demo-cabinet':'cabinet','demo-drawer':'cabinet'}[g.id]
    if(p.zone==='paint')p.mat='plaster'
    if(p.zone==='sofa')p.mat='fabric'
  }
}
export default demo
