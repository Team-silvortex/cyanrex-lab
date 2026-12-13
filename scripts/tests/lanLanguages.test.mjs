import assert from 'node:assert/strict';
import test from 'node:test';
import {languages, resolveLanguage} from '../../desktop/lan/labels.mjs';

test('desktop uses the first supported system preference including POSIX and BCP 47 variants', () => {
    for (const [input, expected] of [
        [['fr_FR.UTF-8', 'es_MX.UTF-8', 'ja'], 'es'], [['de', 'ko_KR', 'en'], 'ko'],
        ['JA_jp.UTF-8', 'ja'], ['es-419', 'es'], ['zh', 'zh-CN'], ['zh_SG', 'zh-CN'],
        ['zh_TW.UTF-8', 'zh-Hant'], ['zh-HK', 'zh-Hant'], ['zh_MO', 'zh-Hant'],
        ['zh-Hant-CN', 'zh-Hant'], ['zh_Hans_TW', 'zh-CN'], ['zh_TW.UTF-8@hans', 'zh-CN'],
        ['zh@hant', 'zh-Hant'], [['en_GB', 'zh_TW'], 'en'], [['koala', 'zhang', 'ja'], 'ja'],
        [['', undefined, 'not a locale', 'ja_JP'], 'ja'], ['C.UTF-8', 'en'], [[], 'en'], [null, 'en'],
    ]) assert.equal(resolveLanguage(input).code, expected, JSON.stringify(input));
});

test('six independent desktop translations cover both views with matching placeholders and literals', () => {
    const english = resolveLanguage('en');
    assert.deepEqual(languages.map(l => l.code).sort(), ['en', 'es', 'ja', 'ko', 'zh-CN', 'zh-Hant']);
    assert.equal(new Set(languages.map(l => l.name)).size, languages.length);
    const placeholders = text => text.match(/\{\w+\}/g)?.sort() ?? [];
    for (const lang of languages) {
        assert.equal(resolveLanguage(lang.code), lang);
        for (const part of ['discovery', 'pairing']) {
            const reference = english[part];
            const data = lang[part];
            assert.deepEqual(Object.keys(data).sort(), Object.keys(reference).sort(), lang.code + '.' + part);
            for (const [key, value] of Object.entries(data)) {
                const id = [lang.code, part, key].join('.');
                assert.equal(typeof value, 'string', id);
                assert.ok(value.trim(), id);
                assert.deepEqual(placeholders(value), placeholders(reference[key]), id);
            }
        }
        const {discovery: d, pairing: p} = lang;
        assert.equal(d.desk, 'Cyanrex Lab');
        assert.match(d.language, /\S/);
        assert.match(d.unavailable, /cyanrex-lan-worker/);
        assert.match(p.unavailable, /cyanrex-node/);
        assert.match(p.unavailable, /cyanrex-pair/);
        assert.match(p.directory, /0700/);
        assert.match(p.badRoute, /required_capabilities/);
        assert.match(p.pasteSig, /128/);
        assert.match(p.share, /120/);
        assert.deepEqual(placeholders(p.countdown), ['{seconds}']);
        assert.deepEqual(placeholders(p.rotateNotice), ['{count}']);
    }
    for (const key of ['title', 'disclose', 'unverified', 'allow'])
        assert.equal(new Set(languages.map(l => l.discovery[key])).size, languages.length, key);
    for (const key of ['keys', 'compare', 'share', 'revokeNotice', 'rotateNotice', 'unknown'])
        assert.equal(new Set(languages.map(l => l.pairing[key])).size, languages.length, key);
});
