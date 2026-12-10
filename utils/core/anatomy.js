'use strict';
// 原图坐标及稳定区域 ID；每面 5 个中央 + 14 对左右区域。坐标不可脱离素材独立缩放。
const maps={front:{w:185,h:357,core:[['head','头部',92,25,13,19],['neck','颈部中央',92,48,4,9],['chest','胸部',92,85,23,14],['abdomen','腹部',92,125,22,19],['pelvis','骨盆',92,160,19,13]],limbs:[['neck','颈部',85,49,6,10],['trapezius','肩颈交界',73,59,10,7],['shoulder','肩部',57,73,10,12],['upper_arm','上臂',51,100,8,13],['elbow','肘部',45,120,7,8],['forearm','前臂',36,140,8,14],['wrist','手腕',25,161,7,8],['hand','手部',17,184,10,16],['hip','髋部',70,158,10,13],['thigh','大腿',76,203,13,24],['knee','膝部',77,239,10,10],['calf','小腿',76,272,10,20],['ankle','踝部',75,321,7,10],['foot','足部',72,338,10,10]]},back:{w:195,h:359,core:[['head','头部',99,26,14,19],['neck','颈部中央',99,48,4,9],['upper_back','上背部',99,87,24,18],['lower_back','下背部',99,127,22,17],['pelvis','骶部',99,153,10,10]],limbs:[['neck','颈部',90,49,6,10],['trapezius','肩颈交界',80,60,10,8],['shoulder','肩部',64,74,11,12],['upper_arm','上臂',59,101,8,13],['elbow','肘部',52,121,7,8],['forearm','前臂',43,142,8,14],['wrist','手腕',32,163,7,8],['hand','手部',24,186,10,16],['hip','臀髋部',76,166,12,16],['thigh','大腿',80,207,14,24],['knee','膝部',79,244,10,10],['calf','小腿',79,277,10,20],['ankle','踝部',78,322,7,10],['foot','足部',77,341,11,10]]}};
// 根据视角生成左右镜像；参数 view 必须为 front/back。
function zones(v){const m=maps[v];return [...m.core.map(([id,label,x,y,rx,ry])=>({id,label,x,y,rx,ry})),...m.limbs.flatMap(([id,label,x,y,rx,ry])=>[0,1].map(i=>{const left=(v==='front'?i===1:i===0);return {id:(left?'L_':'R_')+id,label:(left?'左':'右')+label,x:i?m.w-x:x,y,rx,ry}}))]}
// 返回部位名称；非法视角由调用方预先校验。
const label=r=>zones(r.view).find(z=>z.id===r.zoneId)?.label||r.zoneId;
// 配对以视角和区域 ID 为联合键。
const match=(a,b)=>a.view===b.view&&a.zoneId===b.zoneId;
// 归一化椭圆距离候选；阈值 1.45，最多四项；不等同于完整 Web 命中策略。
function candidates(view,x,y){return zones(view).map(z=>({...z,d:Math.hypot((x-z.x)/z.rx,(y-z.y)/z.ry)})).filter(z=>z.d<=1.45).sort((a,b)=>a.d-b.d).slice(0,4)}
module.exports={maps,zones,label,match,candidates};
