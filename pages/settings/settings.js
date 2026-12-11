const account = require('../../utils/account');
const store = require('../../utils/store');
const { t, ui, syncPage, syncTabs, setLanguage } = require('../../utils/i18n');

Page({
    data: { ui: ui(), language: 'zh', notice: '', cloudState: 'checking', loginBusy: false, syncBusy: false, syncExists: false, syncRevision: 0, cloudUpdatedAt: '', accountNotice: '', nickname: '', avatarUrl: '', avatarPath: '' },

    onShow() {
        syncPage(this, '我的');
        syncTabs();
        this.checkCloudLogin();
    },

    async checkCloudLogin() {
        if (!account.configured) { this.setData({ cloudState: 'unconfigured' }); return; }
        this.setData({ cloudState: 'checking', accountNotice: '' });
        try {
            const profile = await account.status();
            this.setData({ cloudState: 'signed-in', nickname: profile.nickname || '', avatarUrl: '', avatarPath: '' });
            if (profile.avatarFileID) account.avatarUrl(profile.avatarFileID).then(avatarUrl => { if (avatarUrl) this.setData({ avatarUrl }); });
            let sync = { exists: false, revision: 0, updatedAt: '' };
            try { sync = await account.call('sync-status'); } catch (error) { /* The profile remains usable if sync metadata is unavailable. */ }
            this.setData({ syncExists: !!sync.exists, syncRevision: sync.revision || 0, cloudUpdatedAt: this.syncDate(sync.updatedAt) });
        } catch (error) {
            this.setData({ cloudState: 'unavailable' });
        }
    },

    onChooseAvatar(event) {
        this.setData({ avatarPath: event.detail.avatarUrl || '', avatarUrl: event.detail.avatarUrl || this.data.avatarUrl });
    },

    onNicknameInput(event) {
        this.setData({ nickname: event.detail.value || '' });
    },

    openArchive() {
        try { wx.setStorageSync('bodymap.archive.openBackup', true); } catch (error) { /* The archive tab remains reachable even if storage is unavailable. */ }
        wx.switchTab({ url: '/pages/archive/archive' });
    },

    syncDate(value) {
        if (!value) return '';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    },

    uploadToCloud() {
        if (this.data.syncBusy || this.data.cloudState !== 'signed-in') return;
        wx.showModal({
            title: this.data.syncExists ? t('更新云端副本？') : t('创建云端备份？'),
            content: t('将上传此设备的记录对象、疼痛记录、草稿、标签和备注。云端已有数据时会被本设备副本替换；其他设备的本地数据不会自动合并。'),
            confirmText: t('确认上传'),
            cancelText: t('取消'),
            success: async result => { if (result.confirm) await this.performUpload(); },
        });
    },

    async performUpload() {
        this.setData({ syncBusy: true, accountNotice: '' });
        try {
            const loaded = await store.load();
            if (loaded.error) throw Error(loaded.error.message);
            const result = await account.call('sync-push', { snapshot: loaded.store, expectedRevision: this.data.syncRevision });
            const profile = await account.status();
            this.setData({ syncExists: true, syncRevision: result.revision, cloudUpdatedAt: this.syncDate(result.updatedAt), registered: profile.registered, accountNotice: t('云端副本已更新。') });
        } catch (error) {
            const message = error.message === 'sync-conflict' ? '另一台设备已更新云端副本，请先刷新状态再操作。'
                : error.message === 'snapshot-too-large' ? '本机记录较多，数据超过单次云端备份大小限制。'
                    : '云端上传失败，请检查网络后重试。';
            this.setData({ accountNotice: t(message) });
            if (error.message === 'sync-conflict') this.checkCloudLogin();
        } finally { this.setData({ syncBusy: false }); }
    },

    restoreFromCloud() {
        if (this.data.syncBusy || !this.data.syncExists) return;
        wx.showModal({
            title: t('用云端副本替换本机记录？'),
            content: t('本机对象、存档、草稿和当前记录都会被云端副本替换。此操作无法撤销；如需保留本机内容，请先导出备份。'),
            confirmText: t('替换本机记录'),
            cancelText: t('取消'),
            success: async result => { if (result.confirm) await this.performRestore(); },
        });
    },

    async performRestore() {
        this.setData({ syncBusy: true, accountNotice: '' });
        try {
            const remote = await account.call('sync-pull');
            await store.load();
            const saved = await store.replaceAll(remote.snapshot);
            if (saved.error) throw Error(saved.error.message);
            this.setData({ syncRevision: remote.revision, cloudUpdatedAt: this.syncDate(remote.updatedAt), accountNotice: t('云端副本已恢复到本机。') });
        } catch (error) {
            this.setData({ accountNotice: t('云端恢复失败，本机数据未改变。') });
        } finally { this.setData({ syncBusy: false }); }
    },

    deleteCloudCopy() {
        if (this.data.syncBusy || !this.data.syncExists) return;
        wx.showModal({
            title: t('删除云端副本？'),
            content: t('这会永久删除云端的身体记录副本；本机记录会保留。删除后仍可重新上传。'),
            confirmText: t('删除云端数据'),
            cancelText: t('取消'),
            success: async result => {
                if (!result.confirm) return;
                this.setData({ syncBusy: true, accountNotice: '' });
                try {
                    await account.call('sync-delete', { expectedRevision: this.data.syncRevision });
                    this.setData({ syncExists: false, syncRevision: 0, cloudUpdatedAt: '', accountNotice: t('云端副本已删除，本机记录保留。') });
                } catch (error) {
                    this.setData({ accountNotice: t(error.message === 'sync-conflict' ? '另一台设备已更新云端副本，请先刷新状态再操作。' : '无法删除云端副本，请重试。') });
                    if (error.message === 'sync-conflict') this.checkCloudLogin();
                } finally { this.setData({ syncBusy: false }); }
            },
        });
    },

    async saveWechatProfile() {
        if (this.data.loginBusy || !account.configured) return;
        this.setData({ loginBusy: true, accountNotice: '' });
        try {
            let avatarFileID;
            const selectedAvatarPath = this.data.avatarPath;
            if (this.data.avatarPath) {
                const uploaded = await wx.cloud.uploadFile({
                    cloudPath: `avatars/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.png`,
                    filePath: this.data.avatarPath,
                });
                avatarFileID = uploaded.fileID;
            }
            const profile = await account.saveProfile({ nickname: this.data.nickname, avatarFileID });
            this.setData({ cloudState: 'signed-in', nickname: profile.nickname || '', avatarUrl: selectedAvatarPath || this.data.avatarUrl, avatarPath: '', accountNotice: t('资料已保存。') });
            if (profile.avatarFileID) account.avatarUrl(profile.avatarFileID).then(avatarUrl => { if (avatarUrl) this.setData({ avatarUrl }); });
        } catch (error) {
            const message = error.message === 'cloud-not-configured' ? '云服务尚未配置环境 ID。'
                : error.message === 'cloud-sdk-unavailable' ? '当前微信版本不支持云服务。'
                : '资料保存失败，请检查网络后重试。';
            this.setData({ accountNotice: t(message) });
        } finally {
            this.setData({ loginBusy: false });
        }
    },

    chooseLanguage(event) {
        const language = event.currentTarget.dataset.language;
        if (!['zh', 'en'].includes(language) || language === this.data.language) return;
        const saved = setLanguage(language);
        this.onShow();
        this.setData({ notice: saved ? '' : t('语言已切换，本次有效。') });
    },
});
