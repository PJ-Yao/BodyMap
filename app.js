App({
    globalData: {
        appName: 'BodyMap 身体记录',
    },

    // 本地版没有账号体系，会话恒可用；保留接口是为了页面逻辑不再依赖登录态。
    ensureSession() {
        return Promise.resolve({ data: { id: 'local', local: true }, error: null });
    },

    resetSession() {},
});
