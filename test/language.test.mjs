import test from 'node:test';
import assert from 'node:assert/strict';
import { getLanguage, normalizeLanguage, saveLanguage, STORAGE_KEY, translate, translateBoardText } from '../public/language.mjs';

test('language choice is normalized and persisted', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value)
  };
  assert.equal(getLanguage(storage), 'en');
  assert.equal(saveLanguage('zh', storage), 'zh');
  assert.equal(values.get(STORAGE_KEY), 'zh');
  assert.equal(getLanguage(storage), 'zh');
  assert.equal(normalizeLanguage('fr'), 'en');
});

test('translations interpolate values and fall back to English', () => {
  assert.equal(translate('zh', 'matchedGroups', {count: 2, suffix: 's'}), '已匹配 2 个拼单组');
  assert.equal(translate('en', 'editAlias', {alias: 'Aster'}), 'Edit Aster');
  assert.equal(translate('invalid', 'board'), 'Board');
});

test('storage failures do not prevent language switching', () => {
  const storage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); }
  };
  assert.equal(getLanguage(storage), 'en');
  assert.equal(saveLanguage('zh', storage), 'zh');
});

test('known board activity and reasons are localized without changing source state', () => {
  const reason = 'All 2 can collect at 12:35 and together save RM4.00 against their best solo prices.';
  assert.equal(translateBoardText('zh', reason), '共 2 人可在 12:35 取餐；与各自单独下单的最优价格相比，合计节省 RM4.00。');
  assert.equal(translateBoardText('en', reason), reason);
  assert.equal(translateBoardText('zh', 'A merchant-provided message.'), 'A merchant-provided message.');
});
