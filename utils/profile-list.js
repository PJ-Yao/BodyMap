const sessionCore = require('./core/session');
const { t, profileName } = require('./i18n');

function normalize(value) {
    return String(value || '').normalize('NFKC').toLocaleLowerCase().trim();
}

function buildProfileList(db, options) {
    const opts = options || {};
    const query = normalize(opts.query).split(/\s+/).filter(Boolean);
    const usage = new Map(db.profiles.map(profile => [profile.id, { sessions: 0, drafts: 0, latest: '' }]));
    const add = (record, kind) => {
        const item = record && usage.get(record.clientId);
        if (!item) return;
        if (kind === 'session') item.sessions += 1;
        if (kind === 'draft' && sessionCore.hasDraft(record)) item.drafts += 1;
        const started = record.startedAt || '';
        if (started > item.latest) item.latest = started;
    };
    db.sessions.forEach(record => add(record, 'session'));
    db.drafts.forEach(record => add(record, 'draft'));
    add(db.session, 'active');

    let items = db.profiles.map(profile => {
        const totals = usage.get(profile.id);
        const name = profileName(profile);
        const tags = profile.tags || [];
        return {
            id: profile.id,
            name,
            initial: name.slice(0, 1),
            tags: tags.join(' · '),
            detail: t('对象记录摘要', { sessions: totals.sessions, drafts: totals.drafts }),
            selected: profile.id === opts.selectedId,
            latest: totals.latest,
            search: normalize([name, ...tags].join(' ')),
        };
    }).filter(item => !query.length || query.every(token => item.search.includes(token)))
        .sort((a, b) => Number(b.selected) - Number(a.selected) || b.latest.localeCompare(a.latest));

    if (opts.includeAll) {
        const allName = t('全部对象');
        const all = { id: 'all', name: allName, initial: allName.slice(0, 1), tags: '', detail: t('查看所有对象的记录'), selected: opts.selectedId === 'all', latest: '', search: normalize(allName) };
        if (!query.length || query.every(token => all.search.includes(token))) items.unshift(all);
    }
    return items.slice(0, opts.limit || 100);
}

function profileUsage(db, id) {
    const sessions = db.sessions.filter(record => record.clientId === id).length;
    const drafts = db.drafts.filter(record => record.clientId === id && sessionCore.hasDraft(record)).length;
    const active = db.session && db.session.clientId === id && sessionCore.hasDraft(db.session);
    return { sessions, drafts: drafts + (active ? 1 : 0) };
}

module.exports = { buildProfileList, profileUsage };
