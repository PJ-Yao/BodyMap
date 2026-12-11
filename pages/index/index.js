const { areaIcon } = require('../../utils/area-icons');
const account = require('../../utils/account');
const { t, ui, syncPage, syncTabs, label, zoneLabel, profileName, deltaLabel } = require('../../utils/i18n');
const store = require('../../utils/store');
const anatomy = require('../../utils/core/anatomy');
const sessionCore = require('../../utils/core/session');
const { parseTags } = require('../../utils/core/tags');
const reportCore = require('../../utils/core/report');
const bodyRender = require('../../utils/body-render');
const profileList = require('../../utils/profile-list');

const clone = function (value) { return JSON.parse(JSON.stringify(value)); };
const now = function () { return new Date().toISOString(); };

const CATEGORIES = [
    { name: '头颈', desc: '头部、颈部', ids: ['head', 'neck'] },
    { name: '肩部', desc: '肩颈交界、肩部', ids: ['trapezius', 'shoulder'] },
    { name: '上肢', desc: '手臂、肘、腕、手', ids: ['upper_arm', 'elbow', 'forearm', 'wrist', 'hand'] },
    { name: '躯干', desc: '胸腹、上背、下背', ids: ['chest', 'abdomen', 'upper_back', 'lower_back'] },
    { name: '骨盆与髋', desc: '骨盆、髋部、臀部', ids: ['pelvis', 'hip'] },
    { name: '下肢', desc: '大腿、膝、小腿、踝、足', ids: ['thigh', 'knee', 'calf', 'ankle', 'foot'] },
];

const ZOOM_GROUPS = [
    { name: '肩颈', ids: ['neck', 'trapezius', 'shoulder'] },
    { name: '手腕与手', ids: ['wrist', 'hand'] },
    { name: '踝与足', ids: ['ankle', 'foot'] },
];

const TREATMENTS = ['运动训练', '手法放松'];
const SCALE = Array.from({ length: 11 }, function (_, i) {
    return { n: i };
});

function meaning(n) {
    if (n === null || n === undefined) return '';
    return n === 0 ? t('无痛') : n <= 3 ? t('轻度疼痛') : n <= 6 ? t('中度疼痛') : t('重度疼痛');
}

function groupZoneChoices(zones) {
    const rows = new Map();
    for (const zone of zones) {
        const side = /^([LR])_/.exec(zone.id);
        const id = side ? zone.id.slice(2) : zone.id;
        const key = side ? 'pair:' + id : 'center:' + id;
        if (!rows.has(key)) {
            rows.set(key, {
                key,
                icon: areaIcon(id),
                label: side ? t(zone.label.slice(1)) : zoneLabel(zone.label),
                center: side ? null : zone.id,
                choices: [],
            });
        }
        if (side) {
            const isLeft = side[1] === 'L';
            rows.get(key).choices.push({ id: zone.id, side: t(isLeft ? '左' : '右'), label: zoneLabel(zone.label), isLeft });
        }
    }
    return Array.from(rows.values(), row => ({
        ...row,
        choices: row.choices.sort((a, b) => Number(b.isLeft) - Number(a.isLeft)),
    }));
}

Page({
    data: {
        ui: ui(),
        authState: 'checking',
        authError: '',
        dbReady: false,
        error: '',
        notice: '',
        ownerName: t('无名氏'),
        ownerInitial: t('无名氏').slice(0, 1),
        currentProfileId: 'self',
        view: 'front',
        wide: false,
        figures: [],
        isSelf: true,
        language: 'zh',
        heading: t('此刻，哪里不舒服？'),
        intro: t('轻触人体上不适的位置，开始记录。'),
        recordCount: 0,
        primaryText: t('选择身体部位'),
        primaryDisabled: true,
        after: false,
        complete: false,
        revealBaseline: false,
        progressText: '',
        phaseSummary: '',
        progressPercent: 0,
        drawerHint: t('点一条记录可修改分数或备注。'),
        records: [],
        painOpen: false,
        savedFeedback: false,
        savedPulseZone: '',
        savedPulseView: '',
        areaMotion: 0,
        selected: null,
        selectedName: t('请选择身体部位'),
        selectedViewLabel: t('正面'),
        selectionHint: t('疼痛等级'),
        draftLevel: null,
        draftText: '—',
        draftNote: '',
        noteOpen: false,
        painMeaning: meaning(null),
        canConfirm: false,
        savingPain: false,
        guidedPosition: 0,
        guidedTotal: 0,
        guidedHasNext: false,
        showRemove: false,
        scale: SCALE,
        drawerOpen: false,
        recordOptionsOpen: false,
        categoryOpen: false,
        categoryView: 'front',
        categoryGroups: [],
        expandedCategory: -1,
        candidatesOpen: false,
        candidates: [],
        zoomOpen: false,
        zoomGroups: ZOOM_GROUPS,
        zoomZones: [],
        treatOpen: false,
        treatChoices: [],
        customTag: '',
        treatNote: '',
        tagStatus: '',
        tagsOpen: false,
        tagsInput: '',
        tagsError: '',
        confirmOpen: false,
        confirmTitle: '',
        confirmText: '',
        confirmAction: '',
        undoVisible: false,
        undoText: '',
        archiving: false,
        registered: account.isRegistered(),
        registering: false,
        accountNotice: '',
        profilesOpen: false,
        profileSearch: '',
        profiles: [],
        switchOpen: false,
        switchText: '',
    },

    onLoad() {
        this.resizeFigure();
    },

    onResize() {
        this.resizeFigure();
    },

    onReady() {
        this.resizeFigure();
    },

    resizeFigure() {
        wx.createSelectorQuery().in(this).select('#figureSpace').boundingClientRect().exec(([space]) => {
            if (!space || !space.width || !space.height) return;
            const widestRatio = anatomy.maps.back.w / anatomy.maps.back.h;
            const wide = space.width >= 560;
            const viewWidth = wide ? (space.width - 24) / 2 : space.width;
            const viewHeight = wide ? space.height - 24 : space.height;
            const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
            const heightLimit = Math.round(windowInfo.windowHeight * (wide ? 0.56 : 0.52));
            this.figureH = Math.max(1, Math.floor(Math.min(viewHeight, viewWidth / widestRatio, heightLimit)));
            if (wide !== this.data.wide) {
                this.setData({ wide }, () => this.resizeFigure());
            }
            this.draw();
        });
    },

    // 视角尺寸统一由此计算：高度固定，宽度按该面原始比例收缩。
    sizeForView(view) {
        const m = anatomy.maps[view];
        const h = this.figureH || 420;
        return { canvasW: Math.round(h * m.w / m.h), canvasH: h };
    },

    onShow() {
        syncPage(this, 'BodyMap');
        syncTabs();
        this.setData({ registered: account.isRegistered(), zoomGroups: ZOOM_GROUPS.map(group => ({ ...group, name: t(group.name), icon: areaIcon(group.ids[0]) })) });
        if (account.configured) account.status().then(status => { this.setData({ registered: status.registered }); if (status.registered && this.db) this.drawProfiles(); }).catch(() => {});
        this.restore();
    },

    onUnload() {
        this.clearNoticeTimer();
        this.clearUndoTimer();
    },

    async restore() {
        this.setData({ authState: 'checking' });
        const { data: session, error } = await getApp().ensureSession();
        if (error || !session) {
            getApp().resetSession();
            store.invalidate();
            const message = error && error.message ? error.message : t('无法连接云端档案');
            this.setData({ authState: 'offline', authError: message, error: '' });
            return;
        }
        this.setData({ authState: 'signed-in' });
        await this.reload();
    },

    async reload() {
        const result = await store.load();
        if (result.error) {
            this.setData({ error: result.error.message });
            return;
        }
        if (this.db !== result.store) {
            this.undoSnapshot = null;
            this.setData({ undoVisible: false });
        }
        this.db = result.store;
        this.setData({ dbReady: true });
        this.revealBaseline = false;
        this.refresh();
        this.draw();
    },

    async retryConnect() {
        await this.restore();
    },

    openProfiles() {
        if (!this.data.registered) return;
        this.setData({ profilesOpen: true, profileSearch: '' }, () => this.drawProfiles());
    },

    closeProfiles() { this.setData({ profilesOpen: false }); },
    onProfileSearch(event) { this.setData({ profileSearch: event.detail.value }, () => this.drawProfiles()); },

    drawProfiles() {
        if (!this.db) return;
        const list = profileList.buildProfileList(this.db, { query: this.data.profileSearch, selectedId: this.db.session.clientId });
        this.setData({ profiles: list });
    },

    editProfile(event) { wx.navigateTo({ url: '/pages/profile-edit/profile-edit?id=' + encodeURIComponent(event.currentTarget.dataset.id) }); },
    onProfileItemTap(event) { this.requestProfile(event); },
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
        this.undoSnapshot = null;
        this.setData({ undoVisible: false, notice: t('对象及其记录已删除'), profilesOpen: false, error: '' });
        this.refresh(); this.draw();
    },
    createProfile() {
        if (!this.data.registered) return;
        wx.navigateTo({ url: '/pages/profile-edit/profile-edit' });
    },
    requestProfile(event) {
        const id = event.currentTarget.dataset.id;
        if (id === this.db.session.clientId) { this.closeProfiles(); return; }
        const target = this.db.profiles.find(p => p.id === id);
        if (sessionCore.hasDraft(this.db.session)) {
            this.pendingProfile = id;
            this.setData({ switchOpen: true, switchText: profileName(this.db.profiles.find(p => p.id === this.db.session.clientId), '当前用户') + t(' 有未完成记录。暂存后切换至 ') + (target ? target.name : t('该用户')) + '。' });
            return;
        }
        this.applyProfileSwitch(id);
    },
    cancelSwitch() { this.pendingProfile = null; this.setData({ switchOpen: false }); },
    async confirmSwitch() {
        const id = this.pendingProfile; if (!id) return;
        await this.applyProfileSwitch(id); this.setData({ switchOpen: false });
    },
    async applyProfileSwitch(id) {
        const db = clone(this.db);
        if (sessionCore.hasDraft(db.session)) db.drafts.unshift(clone(db.session));
        db.session = sessionCore.fresh(id, store.newId(), now());
        const result = await store.save(db);
        if (result.error) { this.setData({ error: t('保存失败，未切换用户：') + result.error.message }); return; }
        this.db = db; this.pendingProfile = null;
        this.setData({ profilesOpen: false, error: '', notice: t('已切换记录对象'), view: 'front', selected: null, painOpen: false });
        this.undoSnapshot = null; this.setData({ undoVisible: false }); this.refresh(); this.draw();
    },
    async registerWechat() {
        if (this.data.registering) return;
        this.setData({ registering: true, accountNotice: '' });
        try {
            await account.register(); this.setData({ registered: true });
            if (this.data.profilesOpen) this.drawProfiles();
        } catch (error) {
            this.setData({ accountNotice: t(account.configured ? '开启多人档案暂不可用，请重试。' : '云端多人档案尚未配置，仍可在本机记录。') });
        } finally { this.setData({ registering: false }); }
    },
    async registerAndArchive() {
        if (this.data.registering || this.data.archiving) return;
        this.setData({ registering: true, accountNotice: '' });
        try { await account.register(); this.setData({ registered: true, confirmOpen: false }); await this.applyArchive(); }
        catch (error) { this.setData({ accountNotice: t(account.configured ? '开启多人档案暂不可用，请重试。' : '云端多人档案尚未配置，仍可在本机记录。'), confirmOpen: true }); }
        finally { this.setData({ registering: false }); }
    },

    requestArchive() {
        if (this.data.registered) { this.applyArchive(); return; }
        if (this.db.sessions.length >= 10) {
            this.ask(t('本机已保存 10 条记录'), t('本机模式最多保留 10 条已完成存档；当前记录和草稿不计入。继续保存会永久替换最早的一条已完成记录。想保留全部记录，请先导出备份或开启云端同步。'), 'replaceOldest');
            return;
        }
        this.setData({ confirmOpen: true, confirmTitle: t('保存这次记录？'), confirmText: t('开启多人档案与分享；身体记录仍保存在本机。也可先仅在本机存档。'), confirmAction: 'archiveGuest' });
    },
    goMySync() {
        this.cancelConfirm();
        wx.switchTab({ url: '/pages/settings/settings' });
    },
    async archiveGuestLocal() {
        this.setData({ confirmOpen: false, confirmAction: '' });
        await this.applyArchive();
    },

    // ---------- 人体图 ----------
    draw() {
        const session = this.db && this.db.session;
        const records = session ? (session.stage === 'after' ? session.after : session.before) : [];
        const views = this.data.wide ? ['front', 'back'] : [this.data.view];
        this.setData({
            figures: views.map(view => ({
                view,
                ...this.sizeForView(view),
                markers: session ? bodyRender.figureMarkers(view,
                    records, this.data.view === view ? this.data.selected : null, session.stage, session.before) : [],
            })),
        });
    },

    switchView(event) {
        const view = event.currentTarget.dataset.view;
        if (view === this.data.view) return;
        this.setData({ view, selected: null, painOpen: false }, () => this.draw());
    },

    onCanvasTap(event) {
        if (!this.db || this.db.session.stage === 'done' || this.data.painOpen) return;
        const view = event.currentTarget.dataset.view;
        if (!anatomy.maps[view]) return;
        const query = wx.createSelectorQuery().in(this);
        query.select('#body-' + view).boundingClientRect();
        query.selectViewport().scrollOffset();
        query.exec(([rect, scroll]) => {
            if ((!this.data.wide && view !== this.data.view) || this.data.painOpen || this.data.candidatesOpen) return;
            const point = bodyRender.sourcePoint(view, event, rect, scroll);
            if (point) this.pickAt(view, point);
        });
    },

    pickAt(view, point) {
        const near = anatomy.candidates(view, point.x, point.y);
        if (!near.length) return;
        if (near.length === 1 || (near[0].d < 0.65 && near[1].d - near[0].d > 0.5)) {
            this.openRecord(view, near[0].id);
            return;
        }
        this.setData({
            candidatesOpen: true,
            candidateView: view,
            candidates: near.slice(0, 4).map(z => ({ id: z.id, label: zoneLabel(z.label), icon: areaIcon(z.id) })),
        });
    },

    closeCandidates() {
        this.setData({ candidatesOpen: false, candidates: [] });
    },

    // ---------- 部位选择 ----------
    openCategories() {
        this.showCategories(this.data.view);
    },

    showCategories(view) {
        const all = anatomy.zones(view);
        const groups = CATEGORIES.map(cat => ({
            name: t(cat.name),
            desc: t(cat.desc),
            icon: areaIcon(cat.ids[0]),
            items: groupZoneChoices(all.filter(zone => cat.ids.includes(zone.id.replace(/^[LR]_/, '')))),
        }));
        this.setData({ categoryOpen: true, categoryView: view, categoryGroups: groups, expandedCategory: -1 });
    },

    closeCategories() {
        this.setData({ categoryOpen: false });
    },

    switchCategoryView(event) {
        this.showCategories(event.currentTarget.dataset.view);
    },

    toggleCategory(event) {
        const index = Number(event.currentTarget.dataset.index);
        this.setData({ expandedCategory: this.data.expandedCategory === index ? -1 : index });
    },

    openZoom() {
        this.setData({ zoomOpen: true, zoomZones: [], zoomMap: null });
    },

    closeZoom() {
        this.setData({ zoomOpen: false, zoomZones: [], zoomMap: null });
    },

    chooseZoomGroup(event) {
        const group = ZOOM_GROUPS[Number(event.currentTarget.dataset.index)];
        const zs = anatomy.zones(this.data.view).filter(function (z) {
            return group.ids.some(function (id) { return z.id === id || z.id.endsWith('_' + id); });
        });
        const displayZones = zs.map(z => ({ ...z, label: zoneLabel(z.label) }));
        this.setData({ zoomMap: bodyRender.zoomMap(this.data.view, displayZones), zoomZones: groupZoneChoices(zs) });
    },

    chooseZone(event) {
        const id = event.currentTarget.dataset.id;
        const targetView = this.data.categoryOpen ? this.data.categoryView
            : this.data.candidatesOpen ? this.data.candidateView : this.data.view;
        const doSelect = () => this.selectZone(id);
        if (targetView !== this.data.view) {
            this.setData({ view: targetView }, () => {
                this.draw();
                this.setData({ categoryOpen: false, zoomOpen: false, candidatesOpen: false }, doSelect);
            });
            return;
        }
        this.setData({ categoryOpen: false, zoomOpen: false, candidatesOpen: false }, doSelect);
    },

    selectZone(id, guided = false) {
        if (!this.db || this.db.session.stage === 'done') return;
        const s = this.db.session;
        const current = this.currentRecord(id);
        const remaining = guided ? s.before.filter(b => !s.after.some(a => anatomy.match(a, b))) : [];
        this.setData({
            guidedPosition: guided ? s.before.length - remaining.length + 1 : 0,
            guidedTotal: guided ? s.before.length : 0,
            guidedHasNext: remaining.length > 1,
            areaMotion: guided ? (this.data.areaMotion ? 0 : 1) : 0,
            painOpen: true,
            savedFeedback: false,
            selected: id,
            selectedIcon: areaIcon(id),
            selectedName: label({ view: this.data.view, zoneId: id }),
            selectedViewLabel: this.data.view === 'front' ? t('正面') : t('背面'),
            selectionHint: s.stage === 'after' ? t('本次复测') : t('疼痛等级'),
            draftLevel: current ? current.level : null,
            draftText: current ? String(current.level) : '—',
            draftNote: current ? current.note || '' : '',
            noteOpen: !!(current && current.note),
            painMeaning: meaning(current ? current.level : null),
            canConfirm: false,
            showRemove: !!current,
        }, () => this.draw());
    },

    currentRecord(zoneId) {
        if (!this.db) return null;
        const s = this.db.session;
        const list = s.stage === 'after' ? s.after : s.before;
        return list.find(function (r) { return r.view === this.data.view && r.zoneId === zoneId; }.bind(this)) || null;
    },

    requestClosePain() {
        const current = this.currentRecord(this.data.selected);
        const changed = this.data.draftLevel !== (current ? current.level : null) || this.data.draftNote !== (current ? current.note || '' : '');
        if (changed) {
            this.ask(t('放弃未保存记录？'), t('当前等级或备注尚未确认，关闭后将不会保存。'), 'discardPain');
            return;
        }
        this.closePain();
    },

    closePain() {
        this.setData({ painOpen: false, selected: null, guidedPosition: 0, guidedTotal: 0, guidedHasNext: false, savedFeedback: false }, () => this.draw());
    },

    setDraft(event) {
        const n = Number(event.currentTarget.dataset.n);
        if (!this.data.painOpen || this.data.savingPain || !Number.isInteger(n) || n < 0 || n > 10) return;
        this.setData({ draftLevel: n, draftText: String(n), painMeaning: meaning(n), canConfirm: true });
    },

    toggleNote() {
        this.setData({ noteOpen: !this.data.noteOpen });
    },

    onNoteInput(event) {
        this.setData({ draftNote: event.detail.value });
    },

    async confirmPain() {
        const n = this.data.draftLevel;
        if (!this.data.painOpen || this.data.savingPain || n === null || !this.data.selected) return;
        const record = {
            view: this.data.view,
            zoneId: this.data.selected,
            level: n,
            note: this.data.draftNote,
        };
        let next;
        try {
            next = sessionCore.record(this.db.session, record, now());
        } catch (e) {
            this.setData({ error: e.message || t('记录无效') });
            return;
        }
        this.setData({ savingPain: true });
        try {
            const ok = await this.commit(next, t('已记录 ') + n + '/10');
            if (!ok) return;
            this.setData({ savedFeedback: true, savedPulseZone: '', savedPulseView: '' }, () => {
                this.setData({ savedPulseZone: record.zoneId, savedPulseView: record.view });
            });
            const pending = this.data.guidedPosition ? this.nextPending(next) : null;
            if (pending) {
                // Give the saved mark and the brief success cue time to register before moving on.
                await new Promise(resolve => setTimeout(resolve, 420));
                this.openRecord(pending.view, pending.zoneId, true);
                return;
            }
            this.closePain();
            if (next.stage === 'after' && sessionCore.allPaired(next) && !this.data.drawerOpen) {
                this.openDrawer();
            }
        } finally {
            this.setData({ savingPain: false });
        }
    },

    askRemove() {
        this.ask(t('移除这条记录？'), t('移除后仍可在 12 秒内撤销。'), 'remove');
    },

    async performRemove() {
        const db = clone(this.db);
        const s = db.session;
        const list = s.stage === 'after' ? s.after : s.before;
        const index = list.findIndex(function (r) { return r.view === this.data.view && r.zoneId === this.data.selected; }.bind(this));
        if (index < 0) return;
        list.splice(index, 1);
        if (await this.replaceDb(db, t('已移除记录'))) this.closePain();
    },

    // ---------- 复测与归档 ----------
    async onPrimary() {
        if (!this.db) return;
        const s = this.db.session;
        if (s.stage === 'done') {
            this.goReport(s.id);
            return;
        }
        if (s.stage === 'before') {
            if (s.before.length) this.startRetest();
            else this.openCategories();
            return;
        }
        const pending = this.nextPending(s);
        if (pending) this.openRecord(pending.view, pending.zoneId, true);
        else this.openDrawer();
    },

    startRetest() {
        const s = this.db.session;
        if (s.stage !== 'before' || !s.before.length) return;
        const missing = (s.suggestedZones || []).filter(function (z) {
            return !s.before.some(function (b) { return anatomy.match(b, z); });
        });
        if (missing.length) {
            this.ask(t('还有关注部位未初测'), t('还有 ') + missing.length + t(' 个历史关注部位未初测，跳过后不计入本次比较。'), 'skipRetest');
            return;
        }
        this.applyStartRetest(false);
    },

    async applyStartRetest(skip) {
        let next;
        try {
            next = sessionCore.startRetest(this.db.session, now(), { skip: skip });
        } catch (e) {
            this.setData({ error: e.message || t('无法进入复测') });
            return;
        }
        const ok = await this.commit(next, skip ? t('已跳过遗漏部位并进入复测') : t('已进入复测，请逐项完成'));
        if (!ok) return;
        this.revealBaseline = false;
        const first = this.nextPending(this.db.session);
        if (first) {
            this.openDrawer();
            this.openRecord(first.view, first.zoneId, true);
        }
    },

    nextPending(session) {
        return session.before.find(b => !session.after.some(a => anatomy.match(a, b)));
    },

    toggleBaseline() {
        if (this.data.revealBaseline) {
            this.setData({ revealBaseline: false }, () => this.refresh());
            return;
        }
        this.ask(t('显示干预前数值？'), t('看到之前的疼痛等级可能影响你对当前感受的判断。建议先独立完成复测。'), 'baseline');
    },

    askResetBefore() {
        this.ask(t('返回初测？'), t('将清空本次全部复测结果，保留初测、干预与历史存档。'), 'resetBefore');
    },

    askResetRetest() {
        this.ask(t('重新复测？'), t('将清空本次全部复测结果，保留初测、干预与历史存档。'), 'resetRetest');
    },

    async applyReset(toBefore) {
        const db = clone(this.db);
        const s = db.session;
        if (s.stage !== 'after') return;
        s.after = [];
        s.stage = toBefore ? 'before' : 'after';
        delete s.completedAt;
        if (toBefore) delete s.afterStartedAt;
        else s.afterStartedAt = now();
        s.skippedZones = [];
        await this.replaceDb(db, toBefore ? t('已返回初测') : t('已清空复测，请重新记录'));
        this.revealBaseline = false;
        this.refresh();
    },

    async applyArchive(replaceOldest) {
        if (this.data.archiving || !this.db || this.db.session.stage !== 'after' || !sessionCore.allPaired(this.db.session)) return;
        const db = clone(this.db);
        const s = db.session;
        let done;
        try {
            done = sessionCore.archive(s, now());
        } catch (e) {
            this.setData({ error: e.message || t('无法存档') });
            return;
        }
        if (replaceOldest && !this.data.registered && db.sessions.length >= 10) {
            const oldest = db.sessions.reduce((oldestIndex, session, index, rows) =>
                new Date(session.startedAt) < new Date(rows[oldestIndex].startedAt) ? index : oldestIndex, 0);
            db.sessions.splice(oldest, 1);
        }
        db.sessions.unshift(done);
        db.session = sessionCore.fresh(s.clientId, store.newId(), now());
        this.setData({ archiving: true });
        const saved = await store.save(db);
        this.setData({ archiving: false });
        if (saved.error) {
            this.setData({ error: t('存档失败：') + saved.error.message + t('，数据未改变') });
            return;
        }
        this.db = db;
        this.revealBaseline = false;
        this.undoSnapshot = null;
        this.setData({
            drawerOpen: false,
            painOpen: false,
            undoVisible: false,
            notice: '',
        });
        this.refresh();
        this.setData({ view: 'front' }, () => this.draw());
        wx.navigateTo({
            url: '/pages/report/report?id=' + encodeURIComponent(done.id),
            fail: () => this.setData({ notice: t('已存档，可在身体档案中查看报告。') }),
        });
    },

    // ---------- 抽屉 ----------
    openDrawer() {
        this.setData({ drawerOpen: true, recordOptionsOpen: false, painOpen: false }, () => this.draw());
    },

    closeDrawer() {
        this.setData({ drawerOpen: false });
    },

    toggleRecordOptions() {
        this.setData({ recordOptionsOpen: !this.data.recordOptionsOpen });
    },

    editRecord(event) {
        const [view, zoneId] = String(event.currentTarget.dataset.key).split(':');
        this.openRecord(view, zoneId);
    },

    openRecord(view, zoneId, guided = false) {
        if (view === this.data.view) {
            this.selectZone(zoneId, guided);
            return;
        }
        this.setData({ view }, () => this.selectZone(zoneId, guided));
    },

    // ---------- 干预与标签 ----------
    openTreatment() {
        if (!this.db || this.db.session.stage === 'done') return;
        const treatment = this.db.session.treatment || { items: [], note: '' };
        this.addedTreatmentTags = [];
        const names = Array.from(new Set(TREATMENTS.concat(this.db.customTags || [], treatment.items || [])));
        this.treatSelected = (treatment.items || []).slice();
        this.setData({
            drawerOpen: false,
            treatOpen: true,
            treatChoices: names.map(function (name) {
                return { name: name, label: TREATMENTS.includes(name) ? t(name) : name, chosen: this.treatSelected.indexOf(name) >= 0 };
            }.bind(this)),
            customTag: '',
            treatNote: treatment.note || '',
            tagStatus: '',
        });
    },

    closeTreatment() {
        this.setData({ treatOpen: false });
    },

    toggleTreat(event) {
        const name = event.currentTarget.dataset.name;
        const index = this.treatSelected.indexOf(name);
        if (index >= 0) this.treatSelected.splice(index, 1);
        else this.treatSelected.push(name);
        this.setData({
            treatChoices: this.data.treatChoices.map(function (item) {
                return { name: item.name, label: item.label, chosen: this.treatSelected.indexOf(item.name) >= 0 };
            }.bind(this)),
        });
    },

    onCustomTag(event) {
        this.setData({ customTag: event.detail.value });
    },

    addCustomTag() {
        const tag = (this.data.customTag || '').trim().slice(0, 30);
        if (!tag) return;
        if (this.treatSelected.indexOf(tag) < 0) this.treatSelected.push(tag);
        if (!this.addedTreatmentTags.includes(tag)) this.addedTreatmentTags.push(tag);
        const names = new Set(this.data.treatChoices.map(item => item.name));
        names.add(tag);
        this.setData({
            treatChoices: Array.from(names, name => ({ name, label: TREATMENTS.includes(name) ? t(name) : name, chosen: this.treatSelected.includes(name) })),
            customTag: '',
            tagStatus: t('已添加并选中：') + tag,
        });
    },

    onTreatNote(event) {
        this.setData({ treatNote: event.detail.value });
    },

    async saveTreatment() {
        const db = clone(this.db);
        db.customTags = Array.from(new Set(db.customTags.concat(this.addedTreatmentTags)));
        db.session.treatment = { items: this.treatSelected.slice(), note: (this.data.treatNote || '').trim() };
        const ok = await this.replaceDb(db, t('干预记录已保存'));
        if (ok) this.setData({ treatOpen: false });
    },

    openTags() {
        if (!this.db || this.db.session.stage === 'done') return;
        this.setData({ drawerOpen: false, tagsOpen: true, tagsInput: (this.db.session.tags || []).join('、'), tagsError: '' });
    },

    closeTags() {
        this.setData({ tagsOpen: false });
    },

    onTagsInput(event) {
        this.setData({ tagsInput: event.detail.value, tagsError: '' });
    },

    async saveTags() {
        const tags = parseTags(this.data.tagsInput || '');
        const db = clone(this.db);
        db.session.tags = tags;
        const ok = await this.replaceDb(db, t('标签已保存'));
        if (ok) this.setData({ tagsOpen: false });
    },

    // ---------- 确认框 ----------
    ask(title, text, action) {
        this.setData({ confirmOpen: true, confirmTitle: title, confirmText: text, confirmAction: action });
    },

    cancelConfirm() {
        this.setData({ confirmOpen: false, confirmAction: '' });
    },

    async performConfirm() {
        const action = this.data.confirmAction;
        if (action === 'archiveGuest') { await this.registerAndArchive(); return; }
        if (action === 'replaceOldest') {
            this.setData({ confirmOpen: false, confirmAction: '' });
            await this.applyArchive(true);
            return;
        }
        this.setData({ confirmOpen: false, confirmAction: '' });
        if (action === 'discardPain') {
            this.closePain();
        } else if (action === 'remove') {
            await this.performRemove();
        } else if (action === 'skipRetest') {
            await this.applyStartRetest(true);
        } else if (action === 'baseline') {
            this.revealBaseline = true;
            this.refresh();
        } else if (action === 'resetBefore') {
            await this.applyReset(true);
        } else if (action === 'resetRetest') {
            await this.applyReset(false);
        }
    },

    // ---------- 数据提交 ----------
    async commit(nextSession, text) {
        return this.replaceDb(Object.assign({}, this.db, { session: nextSession }), text);
    },

    async replaceDb(db, text) {
        const previous = this.db;
        const result = await store.save(db);
        if (result.error) {
            this.setData({ error: result.error.message, notice: '' });
            return false;
        }
        this.db = db;
        this.undoSnapshot = JSON.stringify(previous);
        this.setData({ undoVisible: true, undoText: text, error: '', notice: text });
        this.clearUndoTimer();
        const self = this;
        this.undoTimer = setTimeout(function () { self.setData({ undoVisible: false }); }, 12000);
        this.clearNoticeTimer();
        this.noticeTimer = setTimeout(function () { self.setData({ notice: '' }); }, 2800);
        this.refresh();
        this.draw();
        return true;
    },

    async undo() {
        if (!this.data.undoVisible || !this.undoSnapshot || this.db !== store.snapshot()) return;
        const db = JSON.parse(this.undoSnapshot);
        const result = await store.save(db);
        if (result.error) {
            this.setData({ notice: t('撤销失败：') + result.error.message });
            return;
        }
        this.db = db;
        this.undoSnapshot = null;
        this.clearUndoTimer();
        this.setData({ undoVisible: false, notice: t('已撤销'), painOpen: false, error: '' }, () => this.draw());
        this.refresh();
    },

    clearNoticeTimer() {
        if (this.noticeTimer) { clearTimeout(this.noticeTimer); this.noticeTimer = null; }
    },

    clearUndoTimer() {
        if (this.undoTimer) { clearTimeout(this.undoTimer); this.undoTimer = null; }
    },

    // ---------- 派生视图 ----------
    refresh() {
        if (!this.db) return;
        const s = this.db.session;
        const self = this;
        const after = s.stage === 'after';
        const complete = after && sessionCore.allPaired(s);
        const list = after ? s.after : s.before;
        const paired = after ? s.before.filter(function (b) {
            return s.after.some(function (a) { return anatomy.match(a, b); });
        }).length : 0;

        const items = [];
        if (after) {
            s.before.forEach(function (b) {
                const pending = !s.after.some(function (a) { return anatomy.match(a, b); });
                items.push(self.makeRow(b, pending, false));
            });
            s.after.forEach(function (a) {
                if (!s.before.some(function (b) { return anatomy.match(b, a); })) items.push(self.makeRow(a, false, true));
            });
        } else {
            s.before.forEach(function (r) { items.push(self.makeRow(r, false, false)); });
        }

        let heading = '';
        let intro = '';
        if (s.stage === 'done') {
            heading = t('本次记录已完成');
            intro = t('查看前后变化，或开始下一次记录。');
        } else if (after) {
            heading = complete ? t('复测已完成') : t('复测疼痛等级');
            intro = complete ? t('核对每个部位的变化，然后保存到档案。') : t('点蓝色虚线部位，或按顺序逐个复测。');
        } else {
            heading = t('哪里不舒服？');
            intro = s.before.length ? t('可继续添加部位。准备好后，开始复测。') : t('点人体图上的不适位置，再选疼痛分数。');
        }

        let primaryText = t('开始复测 →');
        let primaryDisabled = false;
        if (s.stage === 'done') {
            primaryText = t('查看报告');
            primaryDisabled = false;
        } else if (after) {
            primaryText = complete ? t('核对并存档') : t('复测下一处');
            primaryDisabled = false;
        } else {
            if (!s.before.length) primaryText = t('选择身体部位');
        }

        this.setData({
            ownerName: this.ownerOf(s),
            ownerInitial: this.ownerOf(s).slice(0, 1),
            currentProfileId: s.clientId,
            isSelf: s.clientId === 'self',
            heading: heading,
            intro: intro,
            after: after,
            complete: complete,
            revealBaseline: !!this.revealBaseline,
            records: items,
            recordCount: list.length,
            primaryText: primaryText,
            primaryDisabled: primaryDisabled,
            progressText: t('已复测 {done}/{total}', { done: paired, total: s.before.length }),
            phaseSummary: s.stage === 'done' ? t('本次已完成') : after ? (complete ? t('复测完成 · {done}/{total}', { done: paired, total: s.before.length }) : t('复测中 · {done}/{total}', { done: paired, total: s.before.length })) : s.before.length ? t('初测 · 已记录 {count} 处', { count: s.before.length }) : t('初测 · 尚未开始'),
            progressPercent: Math.round(paired / Math.max(1, s.before.length) * 100),
            drawerHint: complete ? t('核对初测与复测数值，点击可修改。') : after ? t('点「待复测」开始评分。') : t('点一条记录可修改分数或备注。'),
        }, () => this.resizeFigure());
    },

    makeRow(r, pending, isNew) {
        const s = this.db.session;
        const value = (s.stage === 'after' ? s.after : s.before).find(function (x) {
            return x.view === r.view && x.zoneId === r.zoneId;
        });
        const baseline = s.before.find(function (b) {
            return b.view === r.view && b.zoneId === r.zoneId;
        });
        const comparison = { before: baseline ? baseline.level : null, after: value ? value.level : null };
        const showBase = s.stage === 'after' && baseline && (this.revealBaseline || sessionCore.allPaired(s));
        return {
            key: r.view + ':' + r.zoneId,
            name: label(r),
            icon: areaIcon(r.zoneId),
            viewLabel: r.view === 'front' ? t('正面') : t('背面'),
            levelText: value ? String(value.level) : '—',
            comparisonText: (comparison.before ?? '—') + ' → ' + (comparison.after ?? '—'),
            comparisonColor: bodyRender.deltaColor(comparison),
            deltaText: deltaLabel(reportCore.deltaText(comparison)),
            levelColor: value ? bodyRender.color(value.level) : '#86868b',
            note: value ? value.note || '' : '',
            baselineText: showBase ? t('初测 ') + baseline.level + '/10' : '',
            pending: !!pending,
            isNew: !!isNew,
        };
    },

    ownerOf(s) {
        const profile = this.db.profiles.find(function (p) { return p.id === s.clientId; });
        return profileName(profile);
    },

    goReport(id) {
        wx.navigateTo({ url: '/pages/report/report?id=' + encodeURIComponent(id) });
    },

    goCurrentReport() {
        if (!this.db || !sessionCore.allPaired(this.db.session)) return;
        this.goReport(this.db.session.id);
    },
});
