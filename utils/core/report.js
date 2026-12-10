'use strict';
const {label,match}=require('./anatomy');
// 以初测为主生成配对行，追加新增；缺测使用 null，统计排除无基线或无复测的数据。
function reportData(s){let rows=s.before.map(b=>({view:b.view,zoneId:b.zoneId,name:label(b),before:b.level,after:s.after.find(a=>match(a,b))?.level??null,beforeNote:b.note||'',afterNote:s.after.find(a=>match(a,b))?.note||''}));for(const a of s.after)if(!s.before.some(b=>match(a,b)))rows.push({view:a.view,zoneId:a.zoneId,name:label(a),before:null,after:a.level,beforeNote:'',afterNote:a.note||''});let paired=rows.filter(r=>r.before!==null&&r.after!==null);return {rows,paired:paired.length,improved:paired.filter(r=>r.after<r.before).length,unchanged:paired.filter(r=>r.after===r.before).length,worse:paired.filter(r=>r.after>r.before).length,missing:rows.filter(r=>r.after===null).length,newOnly:rows.filter(r=>r.before===null).length}}
// 负差值表示主观疼痛减轻，不推断治疗效果。
function delta(r){return r.before===null||r.after===null?null:r.after-r.before}
// 变化色彩与疼痛强度色彩分开。
function deltaColor(r){return r.before===null?'#007aff':delta(r)===null||delta(r)===0?'#737780':delta(r)<0?'#087b52':'#c51d36'}
// 输出明确状态文字，避免仅依赖颜色。
function deltaText(r){let d=delta(r);return r.before===null?'新增':d===null?'未复测':d===0?'不变':d<0?'减轻 '+Math.abs(d):'加重 '+d}
module.exports={reportData,delta,deltaColor,deltaText};
