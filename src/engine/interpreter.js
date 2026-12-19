/**
 * Движок трактовки сигналов животных.
 * Чистые функции: не зависят от браузера, легко тестируются из Node.
 *
 * Логика подсчёта:
 *  - Сигнал — это набор признаков. Наблюдается доля f = |наблюденные ∩ нужные| / |нужные|.
 *  - Вклад сигнала в интерпретацию = вес × f² (полное совпадение даёт полный вес,
 *    частичное — заметно меньше, чтобы «почти угадал» не перетягивал вывод).
 *  - Итоговый балл интерпретации = Σ вкладов × множитель адаптации.
 *  - Уверенность = балл / максимальный балл среди всех интерпретаций (относительная),
 *    поэтому она честно падает, если совпадения слабые.
 */

/**
 * @param {object} animal  раздел животного из knowledge-base.json
 * @param {string[]} observedIds  id отмеченных признаков
 * @param {(key:string)=>number} getMultiplier  множитель адаптации для интерпретации
 * @returns {{results: Array, matchedSignals: Array, observedCount: number}}
 */
export function interpret(animal, observedIds, getMultiplier = () => 1) {
  const observed = new Set(observedIds);
  const scores = new Map(); // key -> {score, contributors: []}
  const matchedSignals = [];

  for (const signal of animal.signals) {
    const required = signal.features;
    const hit = required.filter((f) => observed.has(f));
    if (hit.length === 0) continue;

    const fraction = hit.length / required.length;
    const factor = fraction * fraction;
    matchedSignals.push({ ...signal, matchedFeatures: hit, fraction });

    for (const [key, weight] of Object.entries(signal.interpretations)) {
      if (!(key in animal.interpretations)) continue; // защита от битых данных
      const contribution = weight * factor;
      if (!scores.has(key)) scores.set(key, { score: 0, contributors: [] });
      const entry = scores.get(key);
      entry.score += contribution;
      entry.contributors.push({
        signalId: signal.id,
        note: signal.note,
        matchedFeatures: hit,
        contribution: Math.round(contribution * 1000) / 1000,
        fullMatch: hit.length === required.length,
      });
    }
  }

  // Применяем множители адаптации
  const raw = [];
  for (const [key, entry] of scores.entries()) {
    const adjusted = entry.score * getMultiplier(key);
    raw.push({ key, label: animal.interpretations[key].label, score: adjusted, contributors: entry.contributors });
  }

  const maxScore = Math.max(...raw.map((r) => r.score), 0);
  const results = raw
    .map((r) => ({
      ...r,
      confidence: maxScore > 0 ? Math.round((r.score / maxScore) * 100) : 0,
      adaptation: getMultiplier(r.key),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return { results, matchedSignals, observedCount: observed.size };
}

/**
 * Ищет признаки в свободном тексте по словарю синонимов.
 * @returns {{featureIds: string[], matchedTokens: Array<{token, featureId, label}>}}
 */
export function matchFreeText(animal, text) {
  const lower = text.toLowerCase();
  const featureIds = [];
  const matchedTokens = [];
  for (const feature of animal.features) {
    for (const synonym of feature.synonyms || []) {
      if (lower.includes(synonym.toLowerCase())) {
        featureIds.push(feature.id);
        matchedTokens.push({ token: synonym, featureId: feature.id, label: feature.label });
        break;
      }
    }
  }
  return { featureIds: [...new Set(featureIds)], matchedTokens };
}
