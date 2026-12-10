'use strict';
const {zones,match}=require('./anatomy');
// 仅适用于 JSON 可序列化业务对象的深复制。
const clone=x=>JSON.parse(JSON.stringify(x));
// 领域规则失败时抛出异常，由应用层转换成可理解的反馈。
const requireThat=(v,msg)=>{if(!v)throw Error(msg)};
// 创建空白会话；ID 和时间由调用方注入，便于测试。
function fresh(clientId,id,now){requireThat(clientId&&id&&Number.isFinite(Date.parse(now)),'invalid identity/time');return {id,clientId,startedAt:now,stage:'before',before:[],after:[],tags:[],treatment:{items:[],note:''}}}
// 验证测量数据；0 合法，null 不是记录。
function validRecord(r){return !!(r&&['front','back'].includes(r.view)&&zones(r.view).some(z=>z.id===r.zoneId)&&Number.isInteger(r.level)&&r.level>=0&&r.level<=10&&(r.note===undefined||typeof r.note==='string'))}
// 所有初测部位均有复测才允许归档。
function allPaired(s){return s.before.length>0&&s.before.every(b=>s.after.some(a=>match(a,b)))}
// 是否含在途业务内容，包括历史关注部位、干预及标签。
function hasDraft(s){return !!(s.before.length||s.after.length||s.treatment.items.length||s.treatment.note||s.suggestedZones?.length||s.tags?.length)}
// 不可变更新：返回新会话，不修改输入；同一部位覆盖本阶段记录。
function record(s,r,now){requireThat(['before','after'].includes(s.stage),'immutable archive');requireThat(validRecord(r),'invalid record');let n=clone(s),a=n[n.stage],i=a.findIndex(x=>match(x,r));let next={view:r.view,zoneId:r.zoneId,level:r.level,note:r.note||'',at:now};if(i<0)a.push(next);else a[i]=next;return n}
// 初测必须存在；历史关注部位遗漏须明确跳过。
function startRetest(s,now,{skip=false}={}){requireThat(s.stage==='before'&&s.before.length,'baseline required');let missing=(s.suggestedZones||[]).filter(z=>!s.before.some(b=>match(b,z)));requireThat(skip||!missing.length,'unmeasured suggested zones');return {...clone(s),stage:'after',afterStartedAt:now,skippedZones:missing}}
// 归档前检查状态和配对完整性，返回已完成副本。
function archive(s,now){requireThat(s.stage==='after'&&allPaired(s),'incomplete retest');return {...clone(s),stage:'done',completedAt:now}}
// 历史续测沿用历史复测值；新课程仅继承部位。校验相同用户及空白在途会话。
function continueHistory(source,current,kind,id,now){requireThat(source.stage==='done'&&source.clientId===current.clientId&&!hasDraft(current),'owner mismatch or active draft');requireThat(['course','retest'].includes(kind),'invalid continuation');let n=fresh(source.clientId,id,now);Object.assign(n,{parentId:source.id,lineageRoot:source.lineageRoot||source.id,continuationKind:kind,sourceDate:source.startedAt});if(kind==='course'){n.suggestedZones=[...source.before,...source.after.filter(a=>!source.before.some(b=>match(a,b)))].map(({view,zoneId})=>({view,zoneId}))}else{requireThat(source.after.length,'no historical after');n.before=clone(source.after);n.stage='after';n.afterStartedAt=now}return n}
module.exports={clone,fresh,validRecord,allPaired,hasDraft,record,startRetest,archive,continueHistory};
