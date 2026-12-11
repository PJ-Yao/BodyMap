// 本地整库文档：一台设备一份 JSON，写入 wx.Storage。
// 所有写操作先经 Core 校验，再整份提交，避免半写状态；不做跨设备合并。
const { validate } = require('./core/repository');
const { fresh } = require('./core/session');

const STORAGE_KEY = 'bodymap.store.v1';
let cache = null;

function newId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function initialStore() {
    const now = new Date().toISOString();
    return {
        profiles: [{ id: 'self', name: '无名氏', tags: [], createdAt: now }],
        sessions: [],
        drafts: [],
        session: fresh('self', newId(), now),
        customTags: [],
    };
}

// 结构兜底：只补齐容器与默认对象，不猜测历史记录归属。
function normalize(db) {
    db.profiles = Array.isArray(db.profiles) ? db.profiles : [];
    db.sessions = Array.isArray(db.sessions) ? db.sessions : [];
    db.drafts = Array.isArray(db.drafts) ? db.drafts : [];
    db.customTags = Array.isArray(db.customTags) ? db.customTags : [];
    if (!db.profiles.some(function (p) { return p.id === 'self'; })) {
        db.profiles.unshift({ id: 'self', name: '无名氏', tags: [] });
    }
    // Migrate the old ambiguous default label while preserving any user-edited name.
    const self = db.profiles.find(function (p) { return p.id === 'self'; });
    if (self && self.name === '我的记录') self.name = '无名氏';
    for (const r of [db.session].concat(db.sessions, db.drafts)) {
        if (!r) continue;
        r.tags = Array.isArray(r.tags) ? r.tags : [];
        r.before = Array.isArray(r.before) ? r.before : [];
        r.after = Array.isArray(r.after) ? r.after : [];
        if (!r.treatment || typeof r.treatment !== 'object') r.treatment = { items: [], note: '' };
        r.treatment.items = Array.isArray(r.treatment.items) ? r.treatment.items : [];
        if (typeof r.treatment.note !== 'string') r.treatment.note = '';
    }
    return db;
}

function fail(message) {
    return { error: { message: message } };
}

function writeRaw(db) {
    try {
        wx.setStorageSync(STORAGE_KEY, JSON.stringify(db));
        return { ok: true };
    } catch (e) {
        return fail('本地写入失败：' + (e.message || '存储空间不足或存储被禁用'));
    }
}

async function load(options) {
    const force = options && options.force;
    if (cache && !force) return cache;
    let raw;
    try {
        raw = wx.getStorageSync(STORAGE_KEY);
    } catch (e) {
        return fail('读取本地档案失败：' + (e.message || '存储不可用'));
    }
    if (raw) {
        try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            const db = normalize(parsed);
            validate(db);
            cache = { store: db };
            return cache;
        } catch (e) {
            return fail('本地数据结构异常，已停止写入以保护原数据。请先导出备份。');
        }
    }
    const db = initialStore();
    const written = writeRaw(db);
    if (written.error) return written;
    cache = { store: db };
    return cache;
}

async function save(db) {
    if (!cache) return fail('尚未载入本地档案，请重试');
    try {
        validate(db);
    } catch (e) {
        return fail('数据未通过校验，未写入本地：' + (e.message || '结构异常'));
    }
    const result = writeRaw(db);
    if (result.error) return result;
    cache.store = db;
    return { ok: true };
}

// 备份恢复：整份校验后覆盖本地文档；不合并。
async function replaceAll(db) {
    try {
        normalize(db);
        validate(db);
    } catch (e) {
        return fail('备份未通过校验，当前数据未改变');
    }
    return save(db);
}

module.exports = {
    load: load,
    save: save,
    replaceAll: replaceAll,
    newId: newId,
    snapshot: function () { return cache ? cache.store : null; },
    invalidate: function () { cache = null; },
    offline: function () { return fail('本地存储尚未初始化'); },
};
