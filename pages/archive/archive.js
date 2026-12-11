const { t, ui, syncPage, syncTabs, label, profileName } = require('../../utils/i18n');
const store = require('../../utils/store');
const anatomy = require('../../utils/core/anatomy');
const sessionCore = require('../../utils/core/session');
const { validate } = require('../../utils/core/repository');
const profileList = require('../../utils/profile-list');

const clone = function (value) { return JSON.parse(JSON.stringify(value)); };
const now = function () { return new Date().toISOString(); };

function dateText(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function sessionSummary(session) {
    if (session.stage === 'after') {
        const count = session.before.filter(b => session.after.some(a => anatomy.match(a, b))).length;
        return t('已复测 {done}/{total}', { done: count, total: session.before.length });
    }
    return session.before.length
        ? t('已记录 {count} 个部位', { count: session.before.length })
        : t('已保存记录详情，尚未评分');
}

const ZONE_ALIASES = {
    '头部': ['头', 'head'], '颈部': ['脖子', '颈椎', 'neck'], '颈部中央': ['脖子', '颈椎', 'neck'],
    '肩颈交界': ['肩颈', '斜方肌', 'trapezius'], '肩部': ['肩膀', 'shoulder'],
    '上臂': ['胳膊', 'upper arm'], '肘部': ['肘', 'elbow'], '前臂': ['小臂', 'forearm'],
    '手腕': ['腕部', 'wrist'], '手部': ['手掌', 'hand'], '胸部': ['胸口', 'chest'],
    '腹部': ['肚子', 'abdomen'], '上背部': ['上背', 'upper back'], '下背部': ['腰', '腰部', 'lower back'],
    '骨盆': ['髋骨', 'pelvis'], '髋部': ['胯', 'hip'], '臀髋部': ['臀部', '屁股', 'hip'],
    '大腿': ['thigh'], '膝部': ['膝盖', 'knee'], '小腿': ['calf'], '踝部': ['脚踝', 'ankle'], '足部': ['脚', '足', 'foot'],
};

function searchText(value) {
    return String(value == null ? '' : value).normalize('NFKC').toLocaleLowerCase().replace(/[，,。；;：:、|/]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function searchTokens(value) {
    return searchText(value).split(' ').filter(Boolean);
}

function dateSearchText(value) {
    const date = dateText(value);
    return date ? date + ' ' + date.replace(/-/g, '') + ' ' + date.replace(/-/g, '/') : '';
}

function sessionSearchText(session, profile) {
    const values = [profile && profile.name, ...(profile?.tags || []), profile?.note, profile?.birthYear, profile?.height, profile?.weight,
        session.startedAt, dateText(session.startedAt), dateSearchText(session.startedAt), session.completedAt, dateText(session.completedAt), dateSearchText(session.completedAt), ...(session.tags || []),
        ...(session.treatment?.items || []), session.treatment?.note, session.stage, sessionSummary(session),
        ...['初测', '复测', '存档', '疼痛'].flatMap(word => session.before.concat(session.after).map(item => word + ' ' + item.level))];
    for (const measurement of [...(session.before || []), ...(session.after || [])]) {
        const rawName = anatomy.label(measurement);
        const baseName = rawName.replace(/^[左右]/, '');
        values.push(rawName, label(measurement), baseName, ...(ZONE_ALIASES[baseName] || []), measurement.level, 'NRS ' + measurement.level, '疼痛 ' + measurement.level, measurement.note, dateText(measurement.at), dateSearchText(measurement.at));
    }
    return searchText(values.filter(value => value !== undefined && value !== null).join(' '));
}

Page({
    data: {
        ui: ui(),
        authState: 'checking',
        authError: '',
        error: '',
        notice: '',
        search: '',
        scopeProfileId: 'current',
        backupOpen: false,
        tagOptions: [t('全部标签')],
        tagIndex: 0,
        scopeNames: [],
        scopeIndex: 0,
        profileCount: 1,
        profilePickerOpen: false,
        profilePickerSearch: '',
        profileChoices: [],
        hasSearch: false,
        filtered: [],
        filteredDrafts: [],
        unfinishedCount: 0,
        allCount: 0,
        currentRecord: null,
    },

    onShow() {
        syncPage(this, '身体档案');
        syncTabs();
        try {
            if (wx.getStorageSync('bodymap.archive.openBackup')) {
                wx.removeStorageSync('bodymap.archive.openBackup');
                this.setData({ backupOpen: true });
            }
        } catch (error) { /* Backup options can still be opened manually. */ }
        this.restore();
    },

    async restore() {
        this.setData({ authState: 'checking' });
        const { data: session, error } = await getApp().ensureSession();
        if (error || !session) {
            getApp().resetSession();
            store.invalidate();
            const message = error && error.message ? error.message : t('无法连接云端档案');
            this.setData({ authState: 'offline', authError: message });
            return;
        }
        this.setData({ authState: 'signed-in' });
        await this.reload();
    },

    async retryConnect() {
        await this.restore();
    },

    async reload() {
        const result = await store.load();
        if (result.error) {
            this.setData({ error: result.error.message });
            return;
        }
        this.db = result.store;
        this.refresh();
    },

    tagsOf(r) {
        const profile = this.db.profiles.find(function (p) { return p.id === r.clientId; });
        return Array.from(new Set((profile ? profile.tags : []).concat(r.tags || [], (r.treatment && r.treatment.items) || [])));
    },

    refresh() {
        if (!this.db) return;
        const self = this;
        const s = this.db.session;
        const profile = this.db.profiles.find(function (p) { return p.id === s.clientId; });

        const profiles = this.db.profiles;
        const scopeOptions = [{ id: 'all', name: t('全部对象') }].concat(profiles.map(p => ({ id: p.id, name: profileName(p) })));
        if (this.data.scopeProfileId === 'current') this.data.scopeProfileId = s.clientId;
        let scopeProfileId = this.data.scopeProfileId;
        if (scopeProfileId !== 'all' && !profiles.some(p => p.id === scopeProfileId)) scopeProfileId = s.clientId;
        const scopeIndex = Math.max(0, scopeOptions.findIndex(option => option.id === scopeProfileId));
        const scoped = record => scopeProfileId === 'all' || record.clientId === scopeProfileId;
        const scopeSessions = this.db.sessions.filter(scoped);
        const scopeDrafts = this.db.drafts.filter(d => sessionCore.hasDraft(d) && scoped(d));
        const scopeCurrent = sessionCore.hasDraft(s) && scoped(s) ? [s] : [];
        const pool = [...scopeSessions, ...scopeDrafts, ...scopeCurrent];
        const allTags = Array.from(new Set(pool.flatMap(record => this.tagsOf(record)))).sort((a, b) => a.localeCompare(b));
        const tagOptions = [t('全部标签')].concat(allTags);
        const tagIndex = Math.min(this.data.tagIndex, tagOptions.length - 1);
        const tag = tagIndex ? tagOptions[tagIndex] : '';
        const tokens = searchTokens(this.data.search);
        const matches = record => {
            const owner = profiles.find(p => p.id === record.clientId);
            const hay = sessionSearchText(record, owner);
            return tokens.every(token => hay.includes(token)) && (!tag || this.tagsOf(record).includes(tag));
        };

        const visible = scopeSessions.filter(matches).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));

        const filtered = visible.map(function (r) {
            const parts = Array.from(new Set(r.before.concat(r.after).map(label)));
            const owner = self.db.profiles.find(function (p) { return p.id === r.clientId; });
            return {
                id: r.id,
                owner: profileName(owner, '未归属'),
                date: dateText(r.startedAt),
                parts: parts.length ? parts.join('、') : t('无部位记录'),
                tags: self.tagsOf(r).join(' · '),
                scores: Array.from(new Set(r.before.concat(r.after).map(record => record.level))).sort((a, b) => a - b).join(' · '),
            };
        });

        const filteredDrafts = scopeDrafts.filter(matches).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt)).map(d => {
            const owner = profiles.find(p => p.id === d.clientId);
            return { id: d.id, date: dateText(d.startedAt), owner: profileName(owner, '未归属'), summary: sessionSummary(d), parts: Array.from(new Set(d.before.concat(d.after).map(label))).join('、'), tags: this.tagsOf(d).join(' · ') };
        });
        const currentRecord = scopeCurrent.length && matches(s) ? {
            id: s.id, summary: sessionSummary(s), owner: profileName(profile, '未归属'), date: dateText(s.startedAt),
            parts: Array.from(new Set(s.before.concat(s.after).map(label))).join('、'),
        } : null;

        this.setData({
            scopeProfileId,
            scopeNames: scopeOptions.map(option => option.name),
            scopeIndex,
            profileCount: profiles.length,
            hasSearch: !!(this.data.search || tagIndex),
            tagOptions: tagOptions,
            tagIndex: tagIndex,
            filtered: filtered,
            filteredDrafts,
            unfinishedCount: filteredDrafts.length + (currentRecord ? 1 : 0),
            allCount: scopeSessions.length,
            currentRecord,
        });
    },

    toggleBackup() {
        this.setData({ backupOpen: !this.data.backupOpen });
    },

    onSearch(event) {
        this.setData({ search: event.detail.value }, () => this.refresh());
    },

    clearSearch() {
        this.setData({ search: '', tagIndex: 0 }, () => this.refresh());
    },

    openProfilePicker() {
        this.setData({ profilePickerOpen: true, profilePickerSearch: '' }, () => this.refreshProfileChoices());
    },

    closeProfilePicker() {
        this.setData({ profilePickerOpen: false, profilePickerSearch: '', profileChoices: [] });
    },

    onProfilePickerSearch(event) {
        this.setData({ profilePickerSearch: event.detail.value }, () => this.refreshProfileChoices());
    },

    refreshProfileChoices() {
        if (!this.db) return;
        const choices = profileList.buildProfileList(this.db, {
            query: this.data.profilePickerSearch, selectedId: this.data.scopeProfileId, includeAll: true,
        });
        this.setData({ profileChoices: choices });
    },

    selectProfileChoice(event) {
        const id = event.currentTarget.dataset.id;
        this.setData({ profilePickerOpen: false, profilePickerSearch: '', scopeProfileId: id, tagIndex: 0 }, () => this.refresh());
    },

    onProfileItemTap(event) { this.selectProfileChoice(event); },

    editProfile(event) {
        wx.navigateTo({ url: '/pages/profile-edit/profile-edit?id=' + encodeURIComponent(event.currentTarget.dataset.id) });
    },

    createProfile() { wx.navigateTo({ url: '/pages/profile-edit/profile-edit' }); },

    openProfileActions(event) {
        const id = event.currentTarget.dataset.id;
        const actions = [t('编辑对象')];
        if (id !== 'self') actions.push(t('删除对象'));
        wx.showActionSheet({ itemList: actions, success: result => {
            if (result.tapIndex === 0) this.editProfile({ currentTarget: { dataset: { id } } });
            else if (id !== 'self') this.confirmDeleteProfile(id);
        } });
    },

    confirmDeleteProfile(id) {
        const profile = this.db && this.db.profiles.find(item => item.id === id);
        if (!profile || id === 'self') return;
        const usage = profileList.profileUsage(this.db, id);
        wx.showModal({
            title: t('删除对象？'),
            content: t('将删除{name}、{sessions} 条已存档记录和 {drafts} 份未完成记录。仅删除本机数据，云端副本不受影响。此操作无法撤销。', { name: profileName(profile), sessions: usage.sessions, drafts: usage.drafts }),
            confirmText: t('删除对象'), confirmColor: '#ff3b30', cancelText: t('取消'),
            success: result => { if (result.confirm) this.deleteProfile(id); },
        });
    },

    async deleteProfile(id) {
        if (!this.db || id === 'self') return;
        const db = clone(this.db);
        const fallback = db.profiles.find(profile => profile.id === 'self') || db.profiles.find(profile => profile.id !== id);
        if (!fallback) return;
        db.profiles = db.profiles.filter(profile => profile.id !== id);
        db.sessions = db.sessions.filter(record => record.clientId !== id);
        db.drafts = db.drafts.filter(record => record.clientId !== id);
        if (db.session.clientId === id) db.session = sessionCore.fresh(fallback.id, store.newId(), now());
        const result = await store.save(db);
        if (result.error) { this.setData({ error: result.error.message }); return; }
        this.db = db;
        this.setData({ scopeProfileId: this.data.scopeProfileId === id ? 'all' : this.data.scopeProfileId, profilePickerOpen: false, notice: t('对象及其记录已删除'), error: '' });
        this.refresh();
    },

    onTagChange(event) {
        this.setData({ tagIndex: Number(event.detail.value) }, () => this.refresh());
    },

    async suspendDraft() {
        if (!sessionCore.hasDraft(this.db.session)) return;
        const db = clone(this.db);
        const previous = db.session;
        db.drafts.unshift(clone(previous));
        db.session = sessionCore.fresh(previous.clientId, store.newId(), now());
        const result = await store.save(db);
        if (result.error) {
            this.setData({ error: t('暂存失败：') + result.error.message });
            return;
        }
        this.db = db;
        this.setData({ error: '', notice: t('本次记录已暂存，可随时恢复') });
        this.refresh();
    },

    resumeCurrent() {
        wx.switchTab({ url: '/pages/index/index' });
    },

    restoreDraft(event) {
        const id = event.currentTarget.dataset.id;
        const draft = this.db.drafts.find(d => d.id === id);
        if (!draft) return;
        this.pendingDraftId = id;
        if (!sessionCore.hasDraft(this.db.session)) {
            this.applyRestoreDraft(id);
            return;
        }
        wx.showModal({
            title: t('继续这份草稿？'),
            content: t('当前对象的未完成记录会先存为草稿，再打开 {name} 的草稿。', { name: profileName(this.db.profiles.find(p => p.id === draft.clientId)) }),
            confirmText: t('暂存继续'),
            cancelText: t('取消'),
            success: result => { if (result.confirm) this.applyRestoreDraft(id); else this.pendingDraftId = null; },
        });
    },

    async applyRestoreDraft(id) {
        const db = clone(store.snapshot() || this.db);
        const position = db.drafts.findIndex(d => d.id === id);
        if (position < 0) { this.pendingDraftId = null; return; }
        const [draft] = db.drafts.splice(position, 1);
        if (sessionCore.hasDraft(db.session)) db.drafts.unshift(db.session);
        db.session = draft;
        const result = await store.save(db);
        if (result.error) {
            this.pendingDraftId = null;
            this.setData({ error: t('恢复失败：') + result.error.message });
            return;
        }
        this.pendingDraftId = null;
        this.db = db;
        this.resumeCurrent();
    },

    openReport(event) {
        const id = event.currentTarget.dataset.id;
        wx.navigateTo({ url: '/pages/report/report?id=' + encodeURIComponent(id) });
    },

    exportBackup() {
        if (!this.db) return;
        if (!wx.shareFileMessage) {
            this.setData({ error: t('当前微信版本不支持导出文件，请更新微信。'), notice: '' });
            return;
        }
        const createdAt = now();
        const fileName = 'BodyMap-backup-' + createdAt.slice(0, 10) + '.json';
        const filePath = wx.env.USER_DATA_PATH + '/bodymap-export.json';
        try {
            const fs = wx.getFileSystemManager();
            fs.writeFileSync(filePath, JSON.stringify({ format: 'bodymap-backup', version: 1, createdAt, data: this.db }), 'utf8');
            wx.shareFileMessage({
                filePath,
                fileName,
                success: () => this.setData({ error: '', notice: t('备份文件已发送，可从微信聊天中选择该文件恢复。') }),
                fail: error => {
                    if (!/cancel/i.test(error.errMsg || '')) this.setData({ error: t('无法发送备份文件，请重试。'), notice: '' });
                },
            });
        } catch (error) {
            this.setData({ error: t('无法生成备份文件，请重试。'), notice: '' });
        }
    },

    importBackup() {
        const self = this;
        wx.chooseMessageFile({
            count: 1,
            type: 'file',
            extension: ['json'],
            success(res) {
                const file = res.tempFiles && res.tempFiles[0];
                if (!file) return;
                let parsed;
                let backupDate;
                try {
                    const document = JSON.parse(wx.getFileSystemManager().readFileSync(file.path, 'utf8'));
                    if (document?.format === 'bodymap-backup') {
                        if (document.version !== 1 || !Number.isFinite(Date.parse(document.createdAt))) throw new Error('invalid backup metadata');
                        parsed = document.data;
                        backupDate = dateText(document.createdAt);
                    } else {
                        parsed = document;
                    }
                    validate(parsed);
                } catch (e) {
                    self.setData({ error: t('无法导入：文件不是有效的 BodyMap 备份，当前数据未改变') });
                    return;
                }
                wx.showModal({
                    title: t('替换本地档案？'),
                    content: t('备份日期：{date}。包含 {profiles} 个对象、{sessions} 条存档和 {drafts} 份草稿。恢复会替换本地记录。', {
                        date: backupDate || t('未记录'),
                        profiles: parsed.profiles.length,
                        sessions: parsed.sessions.length,
                        drafts: parsed.drafts.length,
                    }),
                    confirmText: t('确认恢复'),
                    async success(result) {
                        if (!result.confirm) return;
                        const saved = await store.replaceAll(parsed);
                        if (saved.error) {
                            self.setData({ error: saved.error.message });
                            return;
                        }
                        self.setData({ error: '', notice: t('备份已恢复') });
                        await self.reload();
                    },
                });
            },
            fail() { /* 用户取消选择，不提示 */ },
        });
    },
});

function ownerText(db, id) {
    const p = db.profiles.find(function (x) { return x.id === id; });
    return profileName(p, '当前用户');
}
