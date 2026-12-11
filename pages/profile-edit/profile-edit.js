const account = require('../../utils/account');
const { t, ui, syncPage } = require('../../utils/i18n');
const store = require('../../utils/store');
const sessionCore = require('../../utils/core/session');
const { parseTags } = require('../../utils/core/tags');

const clone = function (value) { return JSON.parse(JSON.stringify(value)); };

Page({
    data: {
        ui: ui(),
        authState: 'checking',
        authError: '',
        editing: false,
        profileId: '',
        name: '',
        tags: '',
        birthYear: '',
        height: '',
        weight: '',
        note: '',
        nameError: '',
        birthError: '',
        bodyError: '',
        notice: '',
    },

    onLoad(options) {
        this.setData({ profileId: decodeURIComponent(options.id || '') });
    },

    onShow() {
        syncPage(this, '记录对象');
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
        const p = this.db.profiles.find(function (x) { return x.id === this.data.profileId; }.bind(this));
        if (!p) {
            this.setData({ editing: false, name: '', tags: '', birthYear: '', height: '', weight: '', note: '' });
            return;
        }
        this.setData({
            editing: true,
            name: p.name || '',
            tags: (p.tags || []).join('、'),
            birthYear: p.birthYear ? String(p.birthYear) : '',
            height: p.height ? String(p.height) : '',
            weight: p.weight ? String(p.weight) : '',
            note: p.note || '',
        });
    },

    onName(event) { this.setData({ name: event.detail.value, nameError: '' }); },
    onTags(event) { this.setData({ tags: event.detail.value }); },
    onBirthYear(event) { this.setData({ birthYear: event.detail.value, birthError: '' }); },
    onHeight(event) { this.setData({ height: event.detail.value, bodyError: '' }); },
    onWeight(event) { this.setData({ weight: event.detail.value, bodyError: '' }); },
    onNote(event) { this.setData({ note: event.detail.value }); },

    cancel() {
        wx.navigateBack();
    },

    async save() {
        const d = this.data;
        const name = (d.name || '').trim();
        const birth = (d.birthYear || '').trim();
        const height = (d.height || '').trim();
        const weight = (d.weight || '').trim();
        const year = new Date().getFullYear();
        if (!name) {
            this.setData({ nameError: t('请输入姓名或昵称。') });
            return;
        }
        if (birth && (!/^\d{4}$/.test(birth) || Number(birth) < 1900 || Number(birth) > year)) {
            this.setData({ birthError: t('出生年份须为 1900 至今年的四位数字。') });
            return;
        }
        const pairs = [[t('身高（cm）'), height, 30, 260], [t('体重（kg）'), weight, 1, 500]];
        for (const [label, value, min, max] of pairs) {
            if (value && (!/^\d+(\.\d+)?$/.test(value) || Number(value) < min || Number(value) > max)) {
                this.setData({ bodyError: label + t('须在 ') + min + '–' + max + t(' 范围内。') });
                return;
            }
        }
        const db = clone(this.db);
        const existing = db.profiles.find(function (p) { return p.id === d.profileId; });
        if (!existing && !account.isRegistered()) { this.setData({ notice: t('请先开启多人档案，再添加记录对象。') }); return; }
        const profile = {
            id: existing ? existing.id : 'p-' + store.newId(),
            name: name,
            tags: parseTags(d.tags || ''),
            birthYear: birth || null,
            height: height || null,
            weight: weight || null,
            note: (d.note || '').trim(),
            createdAt: existing && existing.createdAt ? existing.createdAt : new Date().toISOString(),
        };
        if (existing) db.profiles[db.profiles.indexOf(existing)] = profile;
        else db.profiles.push(profile);

        // 新增对象且当前无在途内容时，直接切换到新对象。
        if (!existing && !sessionCore.hasDraft(db.session)) {
            db.session = sessionCore.fresh(profile.id, store.newId(), new Date().toISOString());
        }
        const result = await store.save(db);
        if (result.error) {
            this.setData({ notice: t('保存失败：') + result.error.message });
            return;
        }
        wx.navigateBack();
    },
});
