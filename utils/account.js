const env = require('./cloud-env');

let initialized = false;
let registered = false;

function initialize() {
    if (!env) throw Error('cloud-not-configured');
    if (!wx.cloud) throw Error('cloud-sdk-unavailable');
    if (!initialized) {
        wx.cloud.init({ env, traceUser: false });
        initialized = true;
    }
    return true;
}

async function call(action, data = {}) {
    initialize();
    const response = await wx.cloud.callFunction({ name: 'bodymap', data: { ...data, action } });
    const result = response.result;
    if (!result || !result.ok) throw Error(result?.code || 'cloud-unavailable');
    return result;
}

async function status() {
    const result = await call('status');
    registered = result.registered;
    const profile = result.profile || {};
    return { ...profile, registered };
}

async function avatarUrl(fileID) {
    if (!fileID || !wx.cloud.getTempFileURL) return '';
    try {
        const file = await wx.cloud.getTempFileURL({ fileList: [fileID] });
        return file.fileList?.[0]?.tempFileURL || '';
    } catch (error) { return ''; }
}

async function login() {
    const result = await call('login');
    registered = !!result.registered;
    return { authenticated: !!result.authenticated, registered };
}

async function register() {
    const result = await call('register');
    registered = !!result.registered;
    return registered;
}

async function saveProfile(profile) {
    const result = await call('profile', profile);
    registered = !!result.registered;
    return { ...result.profile, registered };
}

module.exports = { initialize, call, status, login, register, saveProfile, avatarUrl, configured: !!env, isRegistered: () => registered };
