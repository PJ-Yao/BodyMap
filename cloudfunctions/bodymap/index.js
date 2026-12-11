const cloud = require('wx-server-sdk');
const { randomBytes, createHash } = require('crypto');
const zones = require('./zones.json');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const records = cloud.database().collection('bodymap_private');
const ttl = 24 * 60 * 60 * 1000;

async function find(id) {
    const result = await records.where({ _id: id }).limit(1).get();
    return result.data[0];
}

function isRegistered(account) {
    // Silent-login records do not count as explicit multi-person/cloud opt-in.
    return !!account && account.registered === true;
}

function measurements(rows) {
    if (!Array.isArray(rows) || rows.length > 66) throw Error('invalid-report');
    const seen = new Set();
    return rows.map(item => {
        if (!item || !['front', 'back'].includes(item.view) || !zones[item.view].includes(item.zoneId)
            || !Number.isInteger(item.level) || item.level < 0 || item.level > 10) throw Error('invalid-report');
        const key = item.view + ':' + item.zoneId;
        if (seen.has(key)) throw Error('invalid-report');
        seen.add(key);
        return { view: item.view, zoneId: item.zoneId, level: item.level };
    });
}

function sharedReport(data) {
    const before = measurements(data?.before);
    const after = measurements(data?.after);
    if (!before.length || before.some(b => !after.some(a => a.view === b.view && a.zoneId === b.zoneId))) {
        throw Error('invalid-report');
    }
    return { before, after };
}

function validSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.profiles) || !Array.isArray(snapshot.sessions)
        || !Array.isArray(snapshot.drafts) || !snapshot.session || snapshot.profiles.length > 100
        || snapshot.sessions.length > 1000 || snapshot.drafts.length > 200) return false;
    const owners = new Set();
    for (const profile of snapshot.profiles) {
        if (!profile || typeof profile.id !== 'string' || !profile.id || owners.has(profile.id)
            || typeof profile.name !== 'string' || !profile.name.trim() || !Array.isArray(profile.tags)
            || !profile.tags.every(tag => typeof tag === 'string')) return false;
        owners.add(profile.id);
    }
    const sessions = [snapshot.session, ...snapshot.drafts, ...snapshot.sessions];
    const ids = new Set();
    for (const session of sessions) {
        if (!session || typeof session.id !== 'string' || !session.id || ids.has(session.id)
            || !owners.has(session.clientId) || !['before', 'after', 'done'].includes(session.stage)
            || !Number.isFinite(Date.parse(session.startedAt)) || !Array.isArray(session.tags)
            || !session.tags.every(tag => typeof tag === 'string')
            || !session.treatment || !Array.isArray(session.treatment.items)
            || !session.treatment.items.every(item => typeof item === 'string')
            || typeof session.treatment.note !== 'string') return false;
        ids.add(session.id);
        try {
            measurements(session.before);
            measurements(session.after);
        } catch (error) { return false; }
        if (session.stage === 'before' && session.after.length) return false;
        if (session.stage === 'done' && !session.before.length) return false;
    }
    return snapshot.sessions.every(session => session.stage === 'done')
        && [snapshot.session, ...snapshot.drafts].every(session => session.stage !== 'done');
}

exports.main = async event => {
    const { OPENID, APPID } = cloud.getWXContext();
    if (!OPENID || !APPID) return { ok: false, code: 'wechat-required' };
    const owner = createHash('sha256').update(APPID + ':' + OPENID).digest('hex');
    const accountId = 'a-' + owner;
    try {
        if (event.action === 'status') {
            const account = await find(accountId);
            return { ok: true, authenticated: true, registered: isRegistered(account), profile: { nickname: account?.nickname || '', avatarFileID: account?.avatarFileID || '' } };
        }

        if (event.action === 'register' || event.action === 'login') {
            let account = await find(accountId);
            if (!account) {
                await records.doc(accountId).set({ data: { kind: 'account', registered: true, registeredAt: new Date(), createdAt: new Date(), nickname: '', avatarFileID: '' } });
                account = await find(accountId);
            } else if (!isRegistered(account)) {
                await records.doc(accountId).update({ data: { registered: true, registeredAt: new Date() } });
                account = await find(accountId);
            }
            return { ok: true, authenticated: true, registered: true, profile: { nickname: account.nickname || '', avatarFileID: account.avatarFileID || '' } };
        }

        if (event.action === 'profile') {
            let account = await find(accountId);
            if (!account) {
                await records.doc(accountId).set({ data: { kind: 'account', registered: false, createdAt: new Date(), nickname: '', avatarFileID: '' } });
                account = await find(accountId);
            }
            const nickname = typeof event.nickname === 'string' ? event.nickname.trim().slice(0, 32) : account.nickname || '';
            const avatarFileID = typeof event.avatarFileID === 'string' && event.avatarFileID.startsWith('cloud://')
                ? event.avatarFileID : account.avatarFileID || '';
            await records.doc(accountId).update({ data: { nickname, avatarFileID, updatedAt: new Date() } });
            return { ok: true, registered: isRegistered(account), profile: { nickname, avatarFileID } };
        }

        const syncId = 'd-' + owner;
        if (event.action === 'sync-status') {
            const snapshot = await find(syncId);
            return { ok: true, exists: !!snapshot, revision: snapshot?.revision || 0, updatedAt: snapshot?.updatedAt || null };
        }

        if (event.action === 'sync-push') {
            if (!validSnapshot(event.snapshot)) return { ok: false, code: 'invalid-snapshot' };
            const serialized = JSON.stringify(event.snapshot);
            if (Buffer.byteLength(serialized, 'utf8') > 900000) return { ok: false, code: 'snapshot-too-large' };
            const existing = await find(syncId);
            const revision = existing?.revision || 0;
            if (event.expectedRevision !== revision) return { ok: false, code: 'sync-conflict', revision, updatedAt: existing?.updatedAt || null };
            const updatedAt = new Date().toISOString();
            await records.doc(syncId).set({ data: { kind: 'private-snapshot', owner, revision: revision + 1, updatedAt, snapshot: event.snapshot } });
            let account = await find(accountId);
            if (!account) {
                await records.doc(accountId).set({ data: { kind: 'account', registered: true, registeredAt: new Date(), createdAt: new Date(), nickname: '', avatarFileID: '' } });
            } else if (!isRegistered(account)) {
                await records.doc(accountId).update({ data: { registered: true, registeredAt: new Date() } });
            }
            return { ok: true, revision: revision + 1, updatedAt };
        }

        if (event.action === 'sync-pull') {
            const snapshot = await find(syncId);
            if (!snapshot) return { ok: false, code: 'no-cloud-snapshot' };
            return { ok: true, snapshot: snapshot.snapshot, revision: snapshot.revision, updatedAt: snapshot.updatedAt };
        }

        if (event.action === 'sync-delete') {
            const snapshot = await find(syncId);
            if (!snapshot) return { ok: true, exists: false };
            if (event.expectedRevision !== snapshot.revision) return { ok: false, code: 'sync-conflict', revision: snapshot.revision, updatedAt: snapshot.updatedAt };
            await records.doc(syncId).remove();
            return { ok: true, exists: false };
        }

        if (event.action === 'publish') {
            if (!isRegistered(await find(accountId))) return { ok: false, code: 'registration-required' };
            const report = sharedReport(event.report);
            const token = randomBytes(16).toString('hex');
            await records.doc('s-' + token).set({
                data: { kind: 'share', appId: APPID, owner, report, expiresAt: Date.now() + ttl },
            });
            return { ok: true, token };
        }

        if (!/^[a-f0-9]{32}$/.test(event.token || '')) return { ok: false, code: 'invalid-link' };
        const share = await find('s-' + event.token);
        if (!share || share.appId !== APPID || share.expiresAt <= Date.now()) return { ok: false, code: 'expired-link' };

        if (event.action === 'receive') {
            const reference = createHash('sha256').update('save:' + event.token).digest('hex');
            return { ok: true, report: share.report, reference };
        }
        if (event.action === 'code' && share.owner === owner) {
            const result = await cloud.openapi.wxacode.getUnlimited({
                scene: event.token,
                page: 'pages/report/report',
                envVersion: process.env.BODYMAP_CODE_VERSION || 'release',
                width: 430,
            });
            if (!Buffer.isBuffer(result.buffer)) return { ok: false, code: 'code-unavailable' };
            return { ok: true, image: result.buffer.toString('base64') };
        }
        return { ok: false, code: 'forbidden' };
    } catch (error) {
        return { ok: false, code: error.message === 'invalid-report' ? 'invalid-report' : 'cloud-unavailable' };
    }
};
