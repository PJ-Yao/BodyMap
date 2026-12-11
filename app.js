const account = require('./utils/account');

App({
    onLaunch() {
        // CloudBase uses the current WeChat mini program identity; no password form is required.
        if (account.configured) {
            try { account.initialize(); } catch (error) { this.globalData.cloudInitError = error.message; }
        }
    },

    globalData: {
        appName: 'BodyMap 身体记录',
    },

    // 记录库仍以设备本地为主；此轻量会话接口仅供页面启动流程使用。
    ensureSession() {
        return Promise.resolve({ data: { id: 'local', local: true }, error: null });
    },

    resetSession() {},
});
