'use strict';
const {clone,validRecord,allPaired}=require('./session');
// 标签及干预项目须为字符串数组。
const strings=x=>Array.isArray(x)&&x.every(t=>typeof t==='string');
// 基础数据校验：唯一用户/会话 ID、有效归属、阶段、记录及归档分区。尚缺完整 schema、关联及规模校验。
function validate(db){if(!db||!Array.isArray(db.profiles)||!Array.isArray(db.sessions)||!Array.isArray(db.drafts)||!db.session)throw Error('invalid store');let owners=new Set();for(const p of db.profiles){if(!p||typeof p.id!=='string'||!p.id||owners.has(p.id)||typeof p.name!=='string'||!p.name.trim()||!strings(p.tags))throw Error('invalid profile');owners.add(p.id)}let ids=new Set();for(const s of [db.session,...db.drafts,...db.sessions]){if(!s||typeof s.id!=='string'||!s.id||ids.has(s.id)||!owners.has(s.clientId)||!['before','after','done'].includes(s.stage)||!Number.isFinite(Date.parse(s.startedAt))||!strings(s.tags)||!s.treatment||!strings(s.treatment.items)||typeof s.treatment.note!=='string')throw Error('invalid session');ids.add(s.id);for(const k of ['before','after'])if(!Array.isArray(s[k])||!s[k].every(validRecord)||new Set(s[k].map(r=>r.view+':'+r.zoneId)).size!==s[k].length)throw Error('invalid measurements');if(s.stage==='before'&&s.after.length)throw Error('invalid baseline state');if(s.stage==='done'&&(!allPaired(s)||!Number.isFinite(Date.parse(s.completedAt))))throw Error('invalid archive')}if(db.sessions.some(s=>s.stage!=='done')||[db.session,...db.drafts].some(s=>s.stage==='done'))throw Error('invalid shelf');return true}
// synchronous adapter: read() returns serialized JSON, write(serialized) throws on failure.
// 同步单实例提交：复制→修改→校验→写入→发布；写入抛错则内存状态不变，不保证底层写入原子性。
function repository(adapter,initial){let raw=adapter.read(),state=raw==null?clone(initial):JSON.parse(raw);validate(state);return {snapshot:()=>clone(state),commit(fn){let next=clone(state);fn(next);validate(next);adapter.write(JSON.stringify(next));state=next;return clone(state)}}}
module.exports={validate,repository};
