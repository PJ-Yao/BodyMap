const strings = require('./i18n-strings');
const anatomy = require('./core/anatomy');

const storageKey = 'bodymap.language';
let language = 'zh';
try {
    if (wx.getStorageSync(storageKey) === 'en') language = 'en';
} catch (error) {
    // The interface can still switch languages when storage is unavailable.
}

function t(source, values) {
    const text = language === 'en' ? (strings[source]?.en || source) : source;
    if (!values) return text;
    return text.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
}

function ui() {
    return Object.fromEntries(Object.keys(strings).filter(source => strings[source].key)
        .map(source => [strings[source].key, t(source)]));
}

function syncPage(page, title) {
    page.setData({ ui: ui(), language });
    wx.setNavigationBarTitle({ title: t(title) });
}

function syncTabs() {
    ['记录', '身体档案', '设置'].forEach((title, index) => {
        wx.setTabBarItem({ index, text: t(title) });
    });
}

function setLanguage(next) {
    language = next;
    try {
        wx.setStorageSync(storageKey, language);
        return true;
    } catch (error) {
        return false;
    }
}

function zoneLabel(name) {
    if (language === 'zh') return name;
    const side = name[0];
    if (side !== '左' && side !== '右') return t(name);
    const area = t(name.slice(1));
    return t(side) + ' ' + area.charAt(0).toLowerCase() + area.slice(1);
}

function label(record) {
    return zoneLabel(anatomy.label(record));
}

function profileName(profile, fallback = '未归属记录') {
    if (!profile) return t(fallback);
    return profile.id === 'self' && profile.name === '我的记录' ? t(profile.name) : profile.name;
}

function deltaLabel(source) {
    const number = source.match(/\d+$/);
    return number ? t(source.slice(0, number.index)) + number[0] : t(source);
}

module.exports = { t, ui, syncPage, syncTabs, setLanguage, label, zoneLabel, profileName, deltaLabel };
