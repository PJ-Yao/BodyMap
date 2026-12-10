const { t, ui, syncPage, syncTabs, setLanguage } = require('../../utils/i18n');

Page({
    data: { ui: ui(), language: 'zh', notice: '' },

    onShow() {
        syncPage(this, '设置');
        syncTabs();
    },

    chooseLanguage(event) {
        const language = event.currentTarget.dataset.language;
        if (!['zh', 'en'].includes(language) || language === this.data.language) return;
        const saved = setLanguage(language);
        this.onShow();
        this.setData({ notice: saved ? '' : t('语言已切换，本次有效。') });
    },
});
