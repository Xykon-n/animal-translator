/**
 * Самопроверка: целостность knowledge-base.json и сценарии движка.
 * Запуск: node scripts/selfcheck.mjs
 */
import { readFileSync } from 'node:fs';
import { interpret, matchFreeText } from '../src/engine/interpreter.js';
import { defaultState, applyFeedback, getMultiplier, resetState, adaptedWeightsList } from '../src/engine/adaptation.js';

const kb = JSON.parse(readFileSync(new URL('../public/data/knowledge-base.json', import.meta.url), 'utf8'));
let failures = 0;
const fail = (msg) => { failures++; console.error('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);

// ---------- 1. Целостность данных ----------
console.log('\n[1] Целостность базы знаний');
for (const animal of kb.animals) {
  const featureIds = new Set(animal.features.map((f) => f.id));
  const interpKeys = new Set(Object.keys(animal.interpretations));
  for (const s of animal.signals) {
    for (const f of s.features) if (!featureIds.has(f)) fail(`${animal.id}/${s.id}: признак «${f}» не описан`);
    for (const k of Object.keys(s.interpretations)) if (!interpKeys.has(k)) fail(`${animal.id}/${s.id}: интерпретация «${k}» не описана`);
  }
  if (featureIds.size !== animal.features.length) fail(`${animal.id}: дубликаты id признаков`);
}
if (!failures) ok(`все сигналы ${kb.animals.length} животных ссылаются на существующие признаки и интерпретации`);

// ---------- 2. Сценарии трактовки ----------
console.log('\n[2] Сценарии трактовки');
const dog = kb.animals.find((a) => a.id === 'dog');
const cat = kb.animals.find((a) => a.id === 'cat');

const top1 = (animal, features) => interpret(animal, features).results[0]?.key;

const scenario = (name, actual, expected) => {
  if (actual === expected) ok(`${name}: топ-1 = ${actual}`);
  else fail(`${name}: ожидался ${expected}, получен ${actual}`);
};

scenario('Собака: радостный хвост + расслаблена', top1(dog, ['tail_wagging', 'body_relaxed']), 'joy');
scenario('Собака: поклон', top1(dog, ['play_bow']), 'play');
scenario('Собака: поджатый хвост + уши назад', top1(dog, ['tail_tucked', 'ears_back']), 'fear');
scenario('Собака: агрессивный набор', top1(dog, ['tail_stiff_high', 'body_stiff', 'growling']), 'aggression');
scenario('Кошка: мурчит + месит', top1(cat, ['purring', 'kneading']), 'contentment');
scenario('Кошка: дыбом + шипит + уши прижаты', top1(cat, ['tail_puffed', 'hissing', 'ears_flat']), 'fear');
scenario('Кошка: хвост трубой + трётся', top1(cat, ['tail_up', 'rubbing']), 'friendliness');

// Свободный текст
const txt = matchFreeText(dog, 'Собака виляет хвостом и прыгает');
if (txt.featureIds.includes('tail_wagging') && txt.featureIds.includes('jumping')) ok(`свободный текст распознал: ${txt.featureIds.join(', ')}`);
else fail(`свободный текст: ${JSON.stringify(txt.featureIds)}`);

// ---------- 3. Адаптация ----------
console.log('\n[3] Адаптация по обратной связи');
let state = defaultState();
const m0 = getMultiplier(state, 'dog', 'joy');
if (m0 === 1) ok('стартовый множитель = 1'); else fail(`стартовый множитель = ${m0}`);

// Пользователь 5 раз говорит, что «радость» для виляющего хвоста — мимо
for (let i = 0; i < 5; i++) state = applyFeedback(state, 'dog', 'joy', 'miss');
const m5 = getMultiplier(state, 'dog', 'joy');
if (m5 < 1) ok(`5×«не попало»: множитель радости снижен до ${m5}`);
else fail(`5×«не попало»: множитель не снизился (${m5})`);

// Теперь «радость» не должна быть топ-1 для того же наблюдения
const rAdapted = interpret(dog, ['tail_wagging', 'body_relaxed'], (k) => getMultiplier(state, 'dog', k));
ok(`после адаптации топ-1 = ${rAdapted.results[0].key} (было: joy)`);
if (rAdapted.results[0].key === 'joy') fail('адаптация не сдвинула топ-интерпретацию');

// Границы
let s2 = defaultState();
for (let i = 0; i < 50; i++) s2 = applyFeedback(s2, 'dog', 'joy', 'miss');
for (let i = 0; i < 50; i++) s2 = applyFeedback(s2, 'dog', 'joy', 'hit');
const m = getMultiplier(s2, 'dog', 'joy');
if (m >= 0.2 && m <= 2.0) ok(`границы выдержаны: ${m}`); else fail(`множитель вне диапазона: ${m}`);
if (adaptedWeightsList(s2).length > 0) ok(`панель адаптации видит ${adaptedWeightsList(s2).length} изменённых веса`); else fail('адаптированные веса не отслеживаются');

// Сброс
const fresh = resetState();
if (getMultiplier(fresh, 'dog', 'joy') === 1) ok('сброс возвращает исходные параметры'); else fail('сброс не сработал');

// ---------- Итог ----------
console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ✓' : `\nПРОВАЛЕНО ПРОВЕРОК: ${failures} ✗`);
process.exit(failures === 0 ? 0 : 1);
