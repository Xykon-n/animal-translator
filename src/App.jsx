import { useState, useEffect, useMemo } from 'react';
import { interpret, matchFreeText } from './engine/interpreter.js';
import {
  loadState, saveState, applyFeedback, resetState,
  adaptedWeightsList, getMultiplier, exportState, ADAPT_RULES,
} from './engine/adaptation.js';

export default function App() {
  const [kb, setKb] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [animalId, setAnimalId] = useState('dog');
  const [selected, setSelected] = useState([]);
  const [freeText, setFreeText] = useState('');
  const [adapt, setAdapt] = useState(() => loadState());

  useEffect(() => {
    fetch('/data/knowledge-base.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setKb)
      .catch((e) => setLoadError(String(e)));
  }, []);

  const animal = kb?.animals.find((a) => a.id === animalId);

  // Сброс наблюдений при смене животного
  useEffect(() => {
    setSelected([]);
    setFreeText('');
  }, [animalId]);

  const textMatch = useMemo(
    () => (animal && freeText.trim() ? matchFreeText(animal, freeText) : { featureIds: [], matchedTokens: [] }),
    [animal, freeText],
  );

  const observed = useMemo(() => {
    const set = new Set([...selected, ...textMatch.featureIds]);
    return [...set];
  }, [selected, textMatch]);

  const result = useMemo(() => {
    if (!animal || observed.length === 0) return null;
    return interpret(animal, observed, (key) => getMultiplier(adapt, animal.id, key));
  }, [animal, observed, adapt]);

  if (loadError) {
    return <div className="app"><p className="error">Не удалось загрузить базу знаний: {loadError}</p></div>;
  }
  if (!kb || !animal) {
    return <div className="app"><p className="loading">Загружаю базу знаний…</p></div>;
  }

  const toggleFeature = (id) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const onFeedback = (key, kind) => {
    const next = applyFeedback(adapt, animal.id, key, kind);
    saveState(next);
    setAdapt(next);
  };

  const onReset = () => {
    if (window.confirm('Сбросить все адаптированные веса к исходным значениям?')) {
      setAdapt(resetState());
    }
  };

  const onExport = () => {
    const blob = new Blob([exportState(adapt)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `animal-translator-params-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app">
      <header className="hero">
        <h1>🐾 Переводчик животных</h1>
        <p className="tagline">
          Отметьте, что делает животное, — система трактует сигналы по базе знаний
          и <strong>обучается на вашей оценке</strong>.
        </p>
      </header>

      <nav className="tabs" aria-label="Выбор животного">
        {kb.animals.map((a) => (
          <button
            key={a.id}
            className={a.id === animalId ? 'tab active' : 'tab'}
            onClick={() => setAnimalId(a.id)}
          >
            <span className="tab-emoji">{a.emoji}</span> {a.name}
          </button>
        ))}
      </nav>

      <main className="layout">
        <section className="card">
          <h2>Что вы наблюдаете?</h2>
          <div className="chips">
            {animal.features.map((f) => (
              <button
                key={f.id}
                className={observed.includes(f.id) ? 'chip on' : 'chip'}
                onClick={() => toggleFeature(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <label className="free-label" htmlFor="freetext">…или опишите словами</label>
          <input
            id="freetext"
            type="text"
            placeholder="например: «виляет хвостом и прыгает»"
            value={freeText}
            onChange={(e) => setFreeText(e.target.value)}
          />
          {textMatch.matchedTokens.length > 0 && (
            <p className="hint">
              Распознано по тексту:{' '}
              {textMatch.matchedTokens.map((t) => (
                <span key={t.featureId + t.token} className="token">«{t.token}» → {t.label}</span>
              ))}
            </p>
          )}

          {observed.length > 0 && (
            <button className="clear" onClick={() => { setSelected([]); setFreeText(''); }}>
              Очистить наблюдение ({observed.length})
            </button>
          )}
        </section>

        <section className="card results">
          <h2>Что это значит</h2>
          {!result && <p className="empty">Отметьте признаки или опишите поведение — трактовки появятся здесь.</p>}

          {result && result.results.length === 0 && (
            <p className="empty">Такой комбинации сигналов в базе пока нет. Попробуйте отметить что-то ещё.</p>
          )}

          {result?.results.map((r) => (
            <article key={r.key} className="interp">
              <div className="interp-head">
                <strong>{r.label}</strong>
                <span className="conf">{r.confidence}%</span>
              </div>
              <div className="bar" title={`балл ${r.score.toFixed(2)}`}>
                <div
                  className={r.confidence >= 70 ? 'bar-fill high' : r.confidence >= 40 ? 'bar-fill mid' : 'bar-fill low'}
                  style={{ width: `${r.confidence}%` }}
                />
              </div>
              {r.adaptation !== 1 && (
                <p className="adapted">вес адаптирован: ×{r.adaptation.toFixed(2)}</p>
              )}
              <details>
                <summary>Какие сигналы повлияли</summary>
                <ul>
                  {r.contributors.map((c) => (
                    <li key={c.signalId}>
                      {c.note} <em>(+{c.contribution}{c.fullMatch ? ', полное совпадение' : ', частичное'})</em>
                    </li>
                  ))}
                </ul>
              </details>
              <div className="feedback">
                <span>Оцените трактовку:</span>
                <button className="fb hit" onClick={() => onFeedback(r.key, 'hit')}>👍 попало</button>
                <button className="fb miss" onClick={() => onFeedback(r.key, 'miss')}>👎 не попало</button>
              </div>
            </article>
          ))}
        </section>

        <AdaptationPanel adapt={adapt} kb={kb} onReset={onReset} onExport={onExport} />
      </main>

      <footer className="disclaimer">
        <p>
          Развлекательно-образовательный инструмент: трактовки основаны на открытых
          зоопсихологических материалах и не заменяют консультацию ветеринара или зоопсихолога.
        </p>
        <details>
          <summary>Источники базы знаний</summary>
          <ul>
            <li>ASPCA — Dog Behavior: body language, fear and aggression signals</li>
            <li>The Humane Society of the United States — Dog and cat body language guides</li>
            <li>RSPCA — Understanding cat behaviour</li>
            <li>VCA Animal Hospitals — «Reading Bird Body Language», «Rabbit Behavior»</li>
            <li>House Rabbit Society — rabbit communication and behaviour</li>
          </ul>
          <p className="hint">Полный список и оговорки — в README проекта.</p>
        </details>
      </footer>
    </div>
  );
}

function AdaptationPanel({ adapt, kb, onReset, onExport }) {
  const adapted = adaptedWeightsList(adapt);
  const animalName = (id) => kb.animals.find((a) => a.id === id);

  return (
    <aside className="card panel">
      <h2>Настройки модели</h2>
      <p className="hint">
        Правила адаптации: «попало» <strong>+{ADAPT_RULES.hitStep}</strong>, «не попало»{' '}
        <strong>−{ADAPT_RULES.missStep}</strong>, диапазон множителей [{ADAPT_RULES.min}…{ADAPT_RULES.max}],
        старт — ×{ADAPT_RULES.initial}.
      </p>
      <p>Всего оценок: <strong>{adapt.feedbackCount}</strong></p>

      {adapted.length === 0 ? (
        <p className="empty">Модель пока на исходных параметрах. Оцените трактовки — веса начнут меняться.</p>
      ) : (
        <ul className="weights">
          {adapted.slice(0, 8).map((w) => {
            const a = animalName(w.animalId);
            const label = a?.interpretations[w.key]?.label ?? w.key;
            const pct = ((w.multiplier - ADAPT_RULES.min) / (ADAPT_RULES.max - ADAPT_RULES.min)) * 100;
            return (
              <li key={w.animalId + w.key}>
                <span className="w-label">{a?.emoji} {label}</span>
                <span className="bar small">
                  <span className={w.multiplier < 1 ? 'bar-fill miss' : 'bar-fill hit'} style={{ width: `${pct}%` }} />
                </span>
                <span className="w-val">×{w.multiplier.toFixed(2)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="panel-actions">
        <button className="btn" onClick={onExport} disabled={adapt.feedbackCount === 0}>
          Экспорт параметров (JSON)
        </button>
        <button className="btn danger" onClick={onReset} disabled={adapt.feedbackCount === 0}>
          Сбросить к исходным
        </button>
      </div>
      <p className="hint">
        Параметры хранятся локально в браузере (localStorage, ключ <code>animal-translator.adaptation.v1</code>).
      </p>
    </aside>
  );
}
