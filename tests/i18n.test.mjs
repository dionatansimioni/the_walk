import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STR, detectLang, setLang, t } from '../src/i18n.js';

test('detectLang usa a lista de idiomas do navegador (o primeiro suportado)', () => {
  assert.equal(detectLang('', null, ['pt-BR', 'en']), 'pt');
  assert.equal(detectLang('', null, ['de', 'pt-PT']), 'pt');
  assert.equal(detectLang('', null, ['fr', 'en-GB']), 'en');
  assert.equal(detectLang('', null, ['fr']), 'en');
});

test('pt e en têm exatamente as mesmas chaves, sem textos vazios', () => {
  const a = Object.keys(STR.en).sort(), b = Object.keys(STR.pt).sort();
  assert.deepEqual(a, b);
  for (const l of ['en', 'pt']) for (const k of a) { const v = STR[l][k]; assert.ok(Array.isArray(v) ? v.length > 0 && v.every(Boolean) : String(v).length > 0, `${l}.${k}`); }
});
test('marcadores {var} coincidem entre os idiomas', () => {
  const vars = (s) => (typeof s === 'string' ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join() : '');
  for (const k of Object.keys(STR.en)) assert.equal(vars(STR.en[k]), vars(STR.pt[k]), k);
});
test('listas (bússola, notas) têm o mesmo tamanho', () => {
  assert.equal(STR.en.compass.length, 8); assert.equal(STR.pt.compass.length, 8);
  assert.equal(STR.en.tiers.length, 5); assert.equal(STR.pt.tiers.length, 5);
});
test('detecção de idioma: parâmetro > preferência salva > navegador', () => {
  assert.equal(detectLang('?lang=pt', 'en', 'en-US'), 'pt');
  assert.equal(detectLang('', 'pt', 'en-US'), 'pt');
  assert.equal(detectLang('', null, 'pt-BR'), 'pt');
  assert.equal(detectLang('', null, 'de-DE'), 'en');
  assert.equal(detectLang('?lang=xx', null, 'fr'), 'en');
});
test('t() interpola, cai para inglês e devolve a chave se não existir', () => {
  setLang('en'); assert.equal(t('weather', { name: 'Fog' }), 'Weather: Fog');
  setLang('pt'); assert.equal(t('weather', { name: 'Névoa' }), 'Clima: Névoa');
  assert.equal(t('chave-inexistente'), 'chave-inexistente');
  setLang('en');
});
test('todo data-i18n* do template existe nos dicionários', () => {
  const html = readFileSync(new URL('../src/template.html', import.meta.url), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-html|-title|-aria)?="(\w+)"/g)) assert.ok(m[1] in STR.en, m[1]);
});
