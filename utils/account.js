const env = require('./cloud-env');

let initialized = false;
let registered = false;

async function call(action, data = {}) {
    if (!env || !wx.cloud) throw Error('cloud-not-configured');
    if (!initialized) {
        wx.cloud.init({ env, traceUser: false });
        initialized = true;
    }
    const response = await wx.cloud.callFunction({ name: 'bodymap', data: { ...data, action } });
    const result = response.result;
    if (!result || !result.ok) throw Error(result?.code || 'cloud-unavailable');
    return result;
}

async function status() {
    const result = await call('status');
    registered = result.registered;
    return registered;
}

async function register() {
    const result = await call('register');
    registered = result.registered;
    return registered;
}

module.exports = { call, status, register, configured: !!env, isRegistered: () => registered };
