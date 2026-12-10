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

exports.main = async event => {
    const { OPENID, APPID } = cloud.getWXContext();
    if (!OPENID || !APPID) return { ok: false, code: 'wechat-required' };
    const owner = createHash('sha256').update(APPID + ':' + OPENID).digest('hex');
    const accountId = 'a-' + owner;
    try {
        if (event.action === 'status' || event.action === 'register') {
            const account = await find(accountId);
            if (!account && event.action === 'register') {
                await records.doc(accountId).set({ data: { kind: 'account', createdAt: new Date() } });
            }
            return { ok: true, registered: !!account || event.action === 'register' };
        }

        if (event.action === 'publish') {
            if (!await find(accountId)) return { ok: false, code: 'registration-required' };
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
