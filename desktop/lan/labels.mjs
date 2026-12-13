// Only locally packaged text is used for decisions. Never render worker instructions as UI copy.
import * as en from './locales/en.mjs';
import * as zhCN from './locales/zh-CN.mjs';
import * as zhHant from './locales/zh-Hant.mjs';
import * as es from './locales/es.mjs';
import * as ja from './locales/ja.mjs';
import * as ko from './locales/ko.mjs';

export const languages = [
    {code: 'en', name: 'English', ...en},
    {code: 'zh-CN', name: '简体中文', ...zhCN},
    {code: 'zh-Hant', name: '繁體中文', ...zhHant},
    {code: 'es', name: 'Español', ...es},
    {code: 'ja', name: '日本語', ...ja},
    {code: 'ko', name: '한국어', ...ko},
];

export function resolveLanguage(preferences) {
    // GLib returns ordered POSIX preferences. Also accept a single BCP 47 tag.
    for (const value of Array.isArray(preferences) ? preferences : [preferences]) {
        if (typeof value !== 'string' || !value) continue;
        const [base, modifier] = value.toLowerCase().split('@');
        let locale;
        try {
            locale = new Intl.Locale(base.split('.')[0].replaceAll('_', '-'));
        } catch {
            continue;
        }
        let code = locale.language;
        if (code === 'zh') {
            const script = locale.script?.toLowerCase() ?? modifier;
            const traditional = script === 'hant' || (script !== 'hans' && ['TW', 'HK', 'MO'].includes(locale.region));
            code = traditional ? 'zh-Hant' : 'zh-CN';
        }
        const match = languages.find(item => item.code === code);
        if (match) return match;
    }
    return languages[0];
}
