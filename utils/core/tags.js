'use strict';
// 解析多种分隔符，限制数量和长度；目前截断后未再次去重。
const parseTags=v=>[...new Set(v.split(/[、,，;；\n]+/).map(t=>t.trim().replace(/^#+/, '')).filter(Boolean))].slice(0,15).map(t=>t.slice(0,30));
// 默认按用户筛选，关键词 AND 匹配，单标签精确匹配；不是权限控制，不支持分页。
function searchRecords(records,profiles,{clientId,all=false,query='',tag=''}={}){return records.filter(r=>all||r.clientId===clientId).filter(r=>{const p=profiles.find(p=>p.id===r.clientId);const tags=[...(p?.tags||[]),...(r.tags||[]),...(r.treatment.items||[])];const {label}=require('./anatomy');const hay=[p?.name,r.startedAt,r.completedAt,...tags,...r.before.map(label),...r.after.map(label)].join(' ').toLowerCase();return (!tag||tags.includes(tag))&&query.toLowerCase().trim().split(/\s+/).every(q=>hay.includes(q))})}
module.exports={parseTags,searchRecords};
