const account = require('../../utils/account');
const { areaIcon } = require('../../utils/area-icons');
const { t, ui, syncPage, label, profileName, deltaLabel } = require('../../utils/i18n');
const store = require('../../utils/store');
const anatomy = require('../../utils/core/anatomy');
const sessionCore = require('../../utils/core/session');
const reportCore = require('../../utils/core/report');
const bodyRender = require('../../utils/body-render');

const clone = function (value) { return JSON.parse(JSON.stringify(value)); };

// 报告画布左右各留 75 逻辑单位作标签区，人体底图需按同一比例内嵌。
function baseStyle(view) {
    const m = anatomy.maps[view];
    const total = m.w + 150;
    return {
        left: (75 / total * 100).toFixed(4) + '%',
        width: (m.w / total * 100).toFixed(4) + '%',
        aspect: (m.h / total * 100).toFixed(4) + '%',
    };
}

function dateText(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
        + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

Page({
    data: {
        ui: ui(),
        authState: 'checking',
        authError: '',
        missing: false,
        receiving: false,
        received: false,
        receivedSaved: false,
        shareToken: '',
        registered: account.isRegistered(),
        sharing: false,
        shareError: '',
        notice: '',
        ownerName: '',
        dateText: '',
        stageText: '',
        sourceText: '',
        sessionTags: '',
        headline: '',
        progressOnly: false,
        progressLabel: '',
        improved: 0,
        unchanged: 0,
        worse: 0,
        newOnly: 0,
        missingCount: 0,
        rows: [],
        mode: 'change',
        mapsOpen: false,
        exportOpen: false,
        legend: t('绿：减轻 · 灰：不变 · 红：加重 · 蓝：新增'),
        frontBase: baseStyle('front'),
        backBase: baseStyle('back'),
        continuation: false,
        continueError: '',
        continuing: false,
        omitIdentity: true,
        omitNotes: true,
    },

    onLoad(options) {
        this.sessionId = decodeURIComponent(options.id || '');
        this.incomingToken = options.token || options.scene || '';
        this.setData({ receiving: !!this.incomingToken });
    },

    onResize() {
        if (this.data.mapsOpen) this.setupCanvases();
    },

    onShow() {
        syncPage(this, '身体记录报告');
        if (account.configured) account.status().then(status => this.setData({ registered: status.registered })).catch(() => {});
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
        if (result.error) return;
        this.db = result.store;
        if (this.incomingToken) {
            await this.loadSharedReport();
            return;
        }
        const target = [this.db.session].concat(this.db.sessions).find(function (s) { return s.id === this.sessionId; }.bind(this));
        if (!target) {
            this.setData({ missing: true });
            return;
        }
        const restricted = target.stage !== 'done' && (target.stage !== 'after' || !sessionCore.allPaired(target));
        if (restricted) {
            this.target = null;
            const completed = target.before.filter(b => target.after.some(a => anatomy.match(a, b))).length;
            this.setData({ missing: false, progressOnly: true, rows: [], mapsOpen: false, exportOpen: false,
                progressLabel: t('已复测 {done}/{total}', { done: completed, total: target.before.length }) });
            return;
        }
        this.target = target;
        this.build(target);
        if (this.data.mapsOpen) this.setupCanvases();
    },

    async loadSharedReport() {
        if (this.data.received) return;
        if (!/^[a-f0-9]{32}$/.test(this.incomingToken)) {
            this.setData({ receiving: false, missing: true });
            return;
        }
        try {
            const { report, reference } = await account.call('receive', { token: this.incomingToken });
            if (!/^[a-f0-9]{64}$/.test(reference)) throw Error('invalid-reference');
            const id = 'share-' + reference;
            const saved = this.db.sessions.find(session => session.id === id);
            const at = new Date().toISOString();
            const target = {
                ...sessionCore.fresh('self', id, at),
                before: report.before.map(row => ({ ...row, at })),
                after: report.after.map(row => ({ ...row, at })),
                stage: 'done',
                completedAt: at,
            };
            this.target = saved || target;
            this.setData({ received: true, receivedSaved: !!saved, receiving: false });
            this.build(this.target);
        } catch (error) {
            this.setData({ missing: true, receiving: false, shareError: t('分享已失效或暂时无法打开。') });
        }
    },

    async saveSharedReport() {
        if (!this.target || !this.data.received || this.data.sharing) return;
        this.setData({ sharing: true });
        try {
            const current = store.snapshot();
            if (!current) return;
            if (current.sessions.some(session => session.id === this.target.id)) {
                this.setData({ receivedSaved: true });
                return;
            }
            const db = { ...current, sessions: [this.target, ...current.sessions] };
            const result = await store.save(db);
            if (result.error) throw Error('local-save');
            this.db = db;
            this.setData({ receivedSaved: true, shareError: '' });
        } catch (error) {
            this.setData({ shareError: t('无法保存分享报告，请重试。') });
        } finally {
            this.setData({ sharing: false });
        }
    },

    async registerAndShare() {
        if (this.data.sharing) return;
        this.setData({ sharing: true, shareError: '' });
        try {
            if (!account.configured) throw Error('cloud-not-configured');
            await account.register();
            this.setData({ registered: true });
        } catch (error) {
            this.setData({ shareError: t(account.configured ? '开启多人档案暂不可用，请重试。' : '报告分享尚未部署。') });
        } finally { this.setData({ sharing: false }); }
        if (this.data.registered) await this.prepareShare();
    },

    async prepareShare() {
        if (!this.target || this.target.stage !== 'done' || this.data.received || this.data.sharing) return;
        this.setData({ sharing: true, shareError: '' });
        try {
            if (!account.configured) throw Error('cloud-not-configured');
            if (!(await account.status()).registered) throw Error('registration-required');
            const allowed = await new Promise(resolve => wx.showModal({
                title: t('创建报告分享？'),
                content: t('链接 24 小时内有效。持有链接或小程序码的人可以查看并保存分数。分享不包含姓名、备注或标签。'),
                confirmText: t('创建'),
                cancelText: t('取消'),
                success: result => resolve(result.confirm),
                fail: () => resolve(false),
            }));
            if (!allowed) return;
            const result = await account.call('publish', { report: {
                before: this.target.before.map(({ view, zoneId, level }) => ({ view, zoneId, level })),
                after: this.target.after.map(({ view, zoneId, level }) => ({ view, zoneId, level })),
            } });
            this.setData({ shareToken: result.token });
        } catch (error) {
            const message = error.message === 'registration-required' ? '请先在记录页开启多人档案。'
                : error.message === 'cloud-not-configured' ? '报告分享尚未部署。' : '无法创建分享，请重试。';
            this.setData({ shareError: t(message) });
        } finally {
            this.setData({ sharing: false });
        }
    },

    onShareAppMessage(event) {
        const token = event.from === 'button' ? this.data.shareToken : '';
        return token ? { title: t('BodyMap 疼痛对比报告'), path: '/pages/report/report?token=' + token }
            : { title: 'BodyMap', path: '/pages/index/index' };
    },

    async showShareCode() {
        if (!this.data.shareToken || this.data.sharing) return;
        this.setData({ sharing: true, shareError: '' });
        try {
            const { image } = await account.call('code', { token: this.data.shareToken });
            const path = wx.env.USER_DATA_PATH + '/bodymap-share-code.png';
            wx.getFileSystemManager().writeFileSync(path, image, 'base64');
            wx.previewImage({ urls: [path] });
        } catch (error) {
            this.setData({ shareError: t('无法生成小程序码，仍可通过微信分享。') });
        } finally {
            this.setData({ sharing: false });
        }
    },

    build(s) {
        const d = reportCore.reportData(s);
        const self = this;
        const owner = this.db.profiles.find(function (p) { return p.id === s.clientId; });
        const rank = r => r.before === null ? 2 : r.after === null ? 1 : r.after > r.before ? 0 : 3;
        const rows = d.rows.sort((a, b) => rank(a) - rank(b)).map(function (r) {
            const beforeLeft = (r.before ?? r.after) * 10;
            const afterLeft = (r.after ?? r.before) * 10;
            return {
                key: r.view + ':' + r.zoneId,
                view: r.view,
                zoneId: r.zoneId,
                name: label(r),
                icon: areaIcon(r.zoneId),
                viewLabel: r.view === 'front' ? t('正面') : t('背面'),
                before: r.before,
                after: r.after,
                beforeNote: r.beforeNote || '',
                afterNote: r.afterNote || '',
                value: (r.before === null ? '—' : r.before) + ' → ' + (r.after === null ? '—' : r.after),
                color: bodyRender.deltaColor(r),
                deltaText: deltaLabel(reportCore.deltaText(r)),
                left: Math.min(beforeLeft, afterLeft),
                width: Math.abs(afterLeft - beforeLeft),
                beforeLeft: beforeLeft,
                afterLeft: afterLeft,
                equal: r.before !== null && r.before === r.after,
                hasBefore: r.before !== null,
                hasAfter: r.after !== null,
            };
        });
        this.setData({
            missing: false,
            progressOnly: false,
            ownerName: profileName(owner),
            dateText: dateText(s.startedAt),
            stageText: s.stage === 'done' ? t('已存档') : t('进行中'),
            storageNotice: this.data.received && !this.data.receivedSaved ? t('分享报告尚未保存；点击下方按钮后才会保存在此设备。') : t('记录保存在此设备；换设备前请先导出备份。'),
            sourceText: s.parentId ? (s.continuationKind === 'retest' ? t('历史续测') : s.continuationKind === 'course' ? t('新课程') : t('关联记录')) : '',
            sessionTags: (s.tags || []).join(' · '),
            headline: t('已比较 {count} 个部位', { count: d.paired }),
            improved: d.improved,
            unchanged: d.unchanged,
            worse: d.worse,
            newOnly: d.newOnly,
            missingCount: d.missing,
            reportCoverage: (d.newOnly || d.missing) ? t('新增 {newOnly} 处，待复测 {missing} 处。变化统计只包含已配对的部位。', { newOnly: d.newOnly, missing: d.missing }) : '',
            rows: rows,
            continuation: s.stage === 'done' && !this.data.received,
            continueError: '',
        });
    },

    setupCanvases() {
        const self = this;
        ['front', 'back'].forEach(function (view) {
            wx.createSelectorQuery().in(self).select('#' + view + 'Canvas').fields({ node: true, size: true }).exec(function (res) {
                if (!self.data.mapsOpen || !res || !res[0] || !res[0].node || !res[0].width || !res[0].height) return;
                const canvas = res[0].node;
                const ctx = canvas.getContext('2d');
                const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
                const dpr = info.pixelRatio || 2;
                canvas.width = Math.round(res[0].width * dpr);
                canvas.height = Math.round(res[0].height * dpr);
                const m = anatomy.maps[view];
                const sx = canvas.width / (m.w + 150);
                const sy = canvas.height / m.h;
                ctx.setTransform(sx, 0, 0, sy, 75 * sx, 0);
                if (!self.reportCanvases) self.reportCanvases = {};
                self.reportCanvases[view] = ctx;
                self.drawView(view);
            });
        });
    },

    drawView(view) {
        if (!this.reportCanvases || !this.reportCanvases[view] || !this.target) return;
        bodyRender.drawReportFigure(this.reportCanvases[view], view, this.data.rows, this.data.mode);
    },

    switchMode(event) {
        this.setData({ mode: event.currentTarget.dataset.mode }, () => {
            const legend = this.data.mode === 'change'
                ? t('绿：减轻 · 灰：不变 · 红：加重 · 蓝：新增')
                : t('灰：无痛 · 黄：轻度 · 橙：中度 · 红：重度');
            this.setData({ legend: legend });
            this.drawView('front');
            this.drawView('back');
        });
    },

    toggleMaps() {
        const mapsOpen = !this.data.mapsOpen;
        this.setData({ mapsOpen }, () => {
            if (mapsOpen) this.setupCanvases();
        });
    },

    toggleExport() {
        this.setData({ exportOpen: !this.data.exportOpen });
    },

    toggleOmitIdentity() {
        this.setData({ omitIdentity: !this.data.omitIdentity });
    },

    toggleOmitNotes() {
        this.setData({ omitNotes: !this.data.omitNotes });
    },

    exportJson() {
        if (!this.target) return;
        const s = clone(this.target);
        if (this.data.omitIdentity) {
            delete s.clientId;
            delete s.tags;
            delete s.parentId;
            delete s.lineageRoot;
        }
        if (this.data.omitNotes) {
            s.before.forEach(function (r) { delete r.note; });
            s.after.forEach(function (r) { delete r.note; });
            if (s.treatment) s.treatment.note = '';
        }
        const payload = { session: s, summary: reportCore.reportData(s) };
        const self = this;
        wx.setClipboardData({
            data: JSON.stringify(payload, null, 2),
            success() { self.setData({ notice: t('报告已复制，请粘贴到安全位置保存') }); },
            fail() { self.setData({ notice: t('复制失败，请重试') }); },
        });
    },

    async continueRetest() {
        await this.continueAs('retest');
    },

    async continueCourse() {
        await this.continueAs('course');
    },

    async continueAs(kind) {
        if (!this.target || !this.db || this.data.continuing) return;
        const source = this.target;
        const currentDb = store.snapshot();
        if (!currentDb) return;

        const current = currentDb.session;
        const hasDraft = sessionCore.hasDraft(current);
        const switching = source.clientId !== current.clientId;
        this.setData({ continuing: true, continueError: '' });
        try {
            if (hasDraft || switching) {
                const owner = profileName(currentDb.profiles.find(profile => profile.id === source.clientId));
                const message = hasDraft
                    ? t('当前记录会保存为草稿，然后为「{owner}」开始新记录。', { owner })
                    : t('将切换至「{owner}」，并开始新记录。', { owner });
                const proceed = await new Promise(resolve => {
                    wx.showModal({
                        title: t('继续这条历史记录？'),
                        content: message,
                        confirmText: hasDraft ? t('暂存继续') : t('继续'),
                        cancelText: t('取消'),
                        success: result => resolve(result.confirm),
                        fail: () => resolve(false),
                    });
                });
                if (!proceed) return;
                if (store.snapshot() !== currentDb) {
                    this.setData({ continueError: t('当前记录已变化，请重试。') });
                    return;
                }
            }

            const db = clone(currentDb);
            if (hasDraft) db.drafts.unshift(db.session);
            const at = new Date().toISOString();
            const empty = hasDraft || switching ? sessionCore.fresh(source.clientId, store.newId(), at) : db.session;
            db.session = sessionCore.continueHistory(source, empty, kind, store.newId(), at);
            const result = await store.save(db);
            if (result.error) {
                this.setData({ continueError: t('无法保存新记录：') + result.error.message });
                return;
            }
            this.db = db;
            wx.reLaunch({
                url: '/pages/index/index',
                fail: () => this.setData({ continueError: t('新记录已保存，可返回首页继续。') }),
            });
        } catch (error) {
            this.setData({ continueError: t('无法继续这条记录') });
        } finally {
            this.setData({ continuing: false });
        }
    },
});
