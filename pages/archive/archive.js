const account = require('../../utils/account');
const { t, ui, syncPage, syncTabs, label, profileName } = require('../../utils/i18n');
const store = require('../../utils/store');
const anatomy = require('../../utils/core/anatomy');
const sessionCore = require('../../utils/core/session');
const { validate } = require('../../utils/core/repository');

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

Page({
    data: {
        ui: ui(),
        authState: 'checking',
        authError: '',
        error: '',
        notice: '',
        registered: account.isRegistered(),
        registering: false,
        accountNotice: '',
        ownerName: t('我的记录'),
        ownerTags: '',
        avatarText: t('我'),
        search: '',
        filtersOpen: false,
        backupOpen: false,
        allProfiles: false,
        tagOptions: [t('全部标签')],
        tagIndex: 0,
        filtered: [],
        allCount: 0,
        drafts: [],
        currentRecord: null,
        profilesOpen: false,
        profileSearch: '',
        profiles: [],
        switchOpen: false,
        switchText: '',
    },

    onShow() {
        syncPage(this, '身体档案');
        syncTabs();
        this.setData({ registered: account.isRegistered() });
        if (account.configured) account.status().then(registered => this.setData({ registered })).catch(() => {});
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
        const ownerName = profileName(profile);
        const ownerTags = profile && profile.tags ? profile.tags.join(' · ') : '';

        const allTags = [];
        this.db.sessions.forEach(function (r) { self.tagsOf(r).forEach(function (t) { allTags.push(t); }); });
        const tagOptions = [t('全部标签')].concat(Array.from(new Set(allTags)).sort());
        const tagIndex = Math.min(this.data.tagIndex, tagOptions.length - 1);
        const tag = tagIndex ? tagOptions[tagIndex] : '';

        const query = (this.data.search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const visible = this.db.sessions.filter(function (r) {
            if (!self.data.allProfiles && r.clientId !== s.clientId) return false;
            const owner = self.db.profiles.find(function (p) { return p.id === r.clientId; });
            const parts = r.before.concat(r.after).flatMap(record => [anatomy.label(record), label(record)]);
            const hay = [owner ? owner.name : '', r.startedAt, dateText(r.startedAt)]
                .concat(self.tagsOf(r), parts).join(' ').toLowerCase();
            return query.every(function (q) { return hay.indexOf(q) >= 0; })
                && (!tag || self.tagsOf(r).indexOf(tag) >= 0);
        }).sort(function (a, b) { return new Date(b.startedAt) - new Date(a.startedAt); });

        const filtered = visible.map(function (r) {
            const parts = Array.from(new Set(r.before.concat(r.after).map(label)));
            const owner = self.db.profiles.find(function (p) { return p.id === r.clientId; });
            return {
                id: r.id,
                owner: profileName(owner, '未归属'),
                date: dateText(r.startedAt),
                parts: parts.length ? parts.join('、') : t('无部位记录'),
                tags: self.tagsOf(r).join(' · '),
            };
        });

        const drafts = this.db.drafts
            .filter(d => d.clientId === s.clientId && sessionCore.hasDraft(d))
            .map(d => ({ id: d.id, date: dateText(d.startedAt), summary: sessionSummary(d) }));

        this.setData({
            ownerName: ownerName,
            ownerTags: ownerTags,
            avatarText: ownerName ? ownerName.charAt(0) : t('我'),
            tagOptions: tagOptions,
            tagIndex: tagIndex,
            filtered: filtered,
            allCount: this.db.sessions.length,
            drafts: drafts,
            currentRecord: sessionCore.hasDraft(s) ? { summary: sessionSummary(s) } : null,
        });
    },

    toggleFilters() {
        this.setData({ filtersOpen: !this.data.filtersOpen });
    },

    toggleBackup() {
        this.setData({ backupOpen: !this.data.backupOpen });
    },

    onSearch(event) {
        this.setData({ search: event.detail.value }, () => this.refresh());
    },

    toggleAll() {
        this.setData({ allProfiles: !this.data.allProfiles }, () => this.refresh());
    },

    onTagChange(event) {
        this.setData({ tagIndex: Number(event.detail.value) }, () => this.refresh());
    },

    editCurrent() {
        wx.navigateTo({ url: '/pages/profile-edit/profile-edit?id=' + encodeURIComponent(this.db.session.clientId) });
    },

    async registerWechat() {
        if (this.data.registering) return;
        this.setData({ registering: true, accountNotice: '' });
        try {
            await account.register();
            this.setData({ registered: true });
        } catch (error) {
            this.setData({ accountNotice: t(account.configured ? '微信注册暂不可用，请重试。' : '微信注册尚未部署，仍可在本机记录。') });
        } finally {
            this.setData({ registering: false });
        }
    },

    openProfiles() {
        this.setData({ profilesOpen: true, profileSearch: '' }, () => this.drawProfiles());
    },

    closeProfiles() {
        this.setData({ profilesOpen: false });
    },

    onProfileSearch(event) {
        this.setData({ profileSearch: event.detail.value }, () => this.drawProfiles());
    },

    drawProfiles() {
        const self = this;
        const q = (this.data.profileSearch || '').trim().toLowerCase();
        const list = this.db.profiles.filter(function (p) {
            return (p.name + ' ' + (p.tags || []).join(' ')).toLowerCase().indexOf(q) >= 0;
        }).map(function (p) {
            return {
                id: p.id,
                name: profileName(p),
                tags: (p.tags || []).join(' · '),
                count: self.db.sessions.filter(function (r) { return r.clientId === p.id; }).length,
                current: p.id === self.db.session.clientId,
            };
        });
        this.setData({ profiles: list });
    },

    editProfile(event) {
        const id = event.currentTarget.dataset.id;
        wx.navigateTo({ url: '/pages/profile-edit/profile-edit?id=' + encodeURIComponent(id) });
    },

    createProfile() {
        if (!this.data.registered) {
            this.setData({ profilesOpen: false, accountNotice: t('注册后可添加记录对象。') });
            return;
        }
        wx.navigateTo({ url: '/pages/profile-edit/profile-edit' });
    },

    requestProfile(event) {
        const id = event.currentTarget.dataset.id;
        if (id === this.db.session.clientId) {
            this.setData({ profilesOpen: false });
            return;
        }
        const target = this.db.profiles.find(function (p) { return p.id === id; });
        if (sessionCore.hasDraft(this.db.session)) {
            this.pendingProfile = id;
            this.setData({
                switchOpen: true,
                switchText: ownerText(this.db, this.db.session.clientId) + t(' 有未完成记录。暂存后切换至 ') + (target ? target.name : t('该用户')) + '。',
            });
            return;
        }
        this.applySwitch(id);
    },

    cancelSwitch() {
        this.pendingProfile = null;
        this.setData({ switchOpen: false });
    },

    async confirmSwitch() {
        const id = this.pendingProfile;
        if (!id) return;
        await this.applySwitch(id);
        this.setData({ switchOpen: false });
    },

    async applySwitch(id) {
        const db = clone(this.db);
        if (sessionCore.hasDraft(db.session)) db.drafts.unshift(clone(db.session));
        db.session = sessionCore.fresh(id, store.newId(), now());
        const result = await store.save(db);
        if (result.error) {
            this.setData({ error: t('保存失败，未切换用户：') + result.error.message });
            return;
        }
        this.db = db;
        this.pendingProfile = null;
        this.setData({ profilesOpen: false, error: '', notice: t('已切换记录对象') });
        this.refresh();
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
        if (!sessionCore.hasDraft(this.db.session)) {
            this.applyRestoreDraft(id);
            return;
        }
        wx.showModal({
            title: t('继续这份草稿？'),
            content: t('当前记录会先暂存，你稍后可以回来继续。'),
            confirmText: t('暂存继续'),
            cancelText: t('取消'),
            success: result => { if (result.confirm) this.applyRestoreDraft(id); },
        });
    },

    async applyRestoreDraft(id) {
        const db = clone(store.snapshot() || this.db);
        const position = db.drafts.findIndex(d => d.id === id && d.clientId === db.session.clientId);
        if (position < 0) return;
        const [draft] = db.drafts.splice(position, 1);
        if (sessionCore.hasDraft(db.session)) db.drafts.unshift(db.session);
        db.session = draft;
        const result = await store.save(db);
        if (result.error) {
            this.setData({ error: t('恢复失败：') + result.error.message });
            return;
        }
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
