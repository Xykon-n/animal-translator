/**
 * Адаптация модели по обратной связи пользователя.
 *
 * Правила изменения (заданы константами ниже и продублированы в README):
 *  - «Попало»  : множитель +0.06
 *  - «Не попало»: множитель −0.12   (ошибка наказывается вдвое сильнее, чем поощряется успех)
 *  - Диапазон множителей: [0.2 ; 2.0], стартовое значение 1.0
 *  - Нижняя граница 0.2 означает: интерпретация почти не исчезает,
 *    но перестаёт попадать в топ, если пользователь её систематически отвергает.
 *
 * Состояние хранится в localStorage (ключ STORAGE_KEY) и переживает перезагрузку страницы.
 * Сброс — кнопка «Сбросить к исходным» в панели адаптации или adaptReset() здесь.
 */

export const STORAGE_KEY = 'animal-translator.adaptation.v1';

export const ADAPT_RULES = {
  hitStep: 0.06,
  missStep: 0.12,
  min: 0.2,
  max: 2.0,
  initial: 1.0,
};

const hasStorage = () => typeof localStorage !== 'undefined';

export function defaultState() {
  return { version: 1, weights: {}, feedbackCount: 0, history: [] };
}

export function loadState() {
  if (!hasStorage()) return defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && parsed.weights) return parsed;
    return defaultState();
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  if (!hasStorage()) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getMultiplier(state, animalId, key) {
  return state.weights?.[animalId]?.[key] ?? ADAPT_RULES.initial;
}

/** Создаёт НОВОЕ состояние с применённой обратной связью (иммутабельно). */
export function applyFeedback(state, animalId, key, kind) {
  const step = kind === 'hit' ? ADAPT_RULES.hitStep : -ADAPT_RULES.missStep;
  const current = getMultiplier(state, animalId, key);
  const next = clamp(Math.round((current + step) * 100) / 100, ADAPT_RULES.min, ADAPT_RULES.max);

  const weights = { ...state.weights, [animalId]: { ...state.weights[animalId], [key]: next } };
  const historyEntry = {
    t: new Date().toISOString(),
    animalId,
    key,
    kind,
    from: current,
    to: next,
  };
  return {
    ...state,
    weights,
    feedbackCount: (state.feedbackCount || 0) + 1,
    history: [...(state.history || []), historyEntry].slice(-500), // храним последние 500 оценок
  };
}

/** Сброс к исходным параметрам. */
export function resetState() {
  const fresh = defaultState();
  saveState(fresh);
  return fresh;
}

/** Список адаптированных весов для панели: [{animalId, key, multiplier}] */
export function adaptedWeightsList(state) {
  const out = [];
  for (const [animalId, keys] of Object.entries(state.weights || {})) {
    for (const [key, value] of Object.entries(keys)) {
      if (value !== ADAPT_RULES.initial) out.push({ animalId, key, multiplier: value });
    }
  }
  return out.sort((a, b) => Math.abs(b.multiplier - 1) - Math.abs(a.multiplier - 1));
}

/** Сериализованное состояние для экспорта (файл JSON). */
export function exportState(state) {
  return JSON.stringify(
    { exportedAt: new Date().toISOString(), rules: ADAPT_RULES, state },
    null,
    2,
  );
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}
