import { useEffect, useMemo, useRef, useState } from 'react';

const KEYS = {
  session: 'letterform-react-session',
  texts: 'letterform-react-texts',
  history: 'letterform-react-history',
};

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function formatDuration(seconds = 0) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  return hours
    ? [hours, minutes, rest].map((part) => String(part).padStart(2, '0')).join(':')
    : [minutes, rest].map((part) => String(part).padStart(2, '0')).join(':');
}

function metrics(characters, errors, seconds) {
  const minutes = seconds / 60;
  return {
    wpm: minutes > 0 ? Math.round(characters / 5 / minutes) : 0,
    accuracy: characters > 0 ? Math.max(0, Math.round(((characters - errors) / characters) * 100)) : null,
  };
}

function escapeText(value = '') {
  return String(value);
}

function Metric({ label, value, unit }) {
  return (
    <div className="metric-card">
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}<small>{unit}</small></strong>
    </div>
  );
}

function App() {
  const [signedIn, setSignedIn] = useState(() => localStorage.getItem(KEYS.session) === 'demo');
  const [texts, setTexts] = useState(() => readStorage(KEYS.texts, []));
  const [history, setHistory] = useState(() => readStorage(KEYS.history, []));
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [target, setTarget] = useState('');
  const [position, setPosition] = useState(0);
  const [mistakes, setMistakes] = useState([]);
  const [training, setTraining] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const savedSession = useRef(false);
  const promptRef = useRef(null);

  useEffect(() => localStorage.setItem(KEYS.texts, JSON.stringify(texts)), [texts]);
  useEffect(() => localStorage.setItem(KEYS.history, JSON.stringify(history)), [history]);

  useEffect(() => {
    if (!training || !startedAt) return undefined;
    const timer = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [training, startedAt]);

  const elapsed = startedAt ? Math.max(0, Math.floor((clock - startedAt) / 1000)) : 0;
  const live = metrics(position, mistakes.length, elapsed);
  const totals = useMemo(() => {
    const characters = history.reduce((sum, item) => sum + item.characters, 0);
    const errors = history.reduce((sum, item) => sum + item.errors, 0);
    const seconds = history.reduce((sum, item) => sum + item.seconds, 0);
    return { ...metrics(characters, errors, seconds), errors, seconds };
  }, [history]);

  function signOut() {
    localStorage.removeItem(KEYS.session);
    setSignedIn(false);
  }

  function saveText() {
    const body = source.trim();
    if (!body) return;
    const nextTitle = title.trim() || body.split(/\s+/).slice(0, 5).join(' ');
    const id = selectedId || crypto.randomUUID();
    const next = [{ id, title: nextTitle, body, updatedAt: new Date().toISOString() }, ...texts.filter((item) => item.id !== id)];
    setTexts(next);
    setSelectedId(id);
    setTitle(nextTitle);
  }

  function deleteText() {
    if (!selectedId) return;
    setTexts((items) => items.filter((item) => item.id !== selectedId));
    setSelectedId('');
    setTitle('');
    setSource('');
  }

  function chooseText(id) {
    setSelectedId(id);
    const item = texts.find((entry) => entry.id === id);
    setTitle(item?.title || '');
    setSource(item?.body || '');
  }

  function finishSession(finalPosition, finalMistakes, endTime, sessionStart = startedAt) {
    if (savedSession.current) return;
    savedSession.current = true;
    const seconds = sessionStart ? Math.max(1, Math.round((endTime - sessionStart) / 1000)) : 0;
    const session = {
      id: crypto.randomUUID(),
      title: title.trim() || 'Текст без названия',
      date: new Date().toISOString(),
      seconds,
      characters: finalPosition,
      errors: finalMistakes.length,
      mistakes: finalMistakes,
    };
    setHistory((items) => [session, ...items]);
  }

  function startTraining() {
    const clean = source.trim();
    if (!clean) {
      document.querySelector('#source')?.focus();
      return;
    }
    setTarget(clean);
    setPosition(0);
    setMistakes([]);
    setStartedAt(0);
    setClock(Date.now());
    savedSession.current = false;
    setTraining(true);
    requestAnimationFrame(() => promptRef.current?.focus());
  }

  useEffect(() => {
    if (!training) return undefined;
    function onKeyDown(event) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.key === 'Tab') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setPosition(0);
        setMistakes([]);
        setStartedAt(0);
        savedSession.current = false;
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        setPosition((current) => Math.max(0, current - 1));
        return;
      }
      if (event.key.length !== 1) return;
      event.preventDefault();

      let next = position;
      while (next < target.length && !/[a-z]/i.test(target[next]) && target[next] !== ' ') next += 1;
      if (next >= target.length) return;
      const expected = target[next];
      const correct = /[a-z]/i.test(expected)
        ? event.key.toLowerCase() === expected.toLowerCase()
        : event.key === ' ';
      const newMistakes = correct
        ? mistakes
        : [...mistakes, { position: next, expected, entered: event.key }];
      next += 1;
      while (next < target.length && !/[a-z]/i.test(target[next]) && target[next] !== ' ') next += 1;

      const firstKeyTime = startedAt || Date.now();
      if (!startedAt) setStartedAt(firstKeyTime);
      setClock(Date.now());
      setMistakes(newMistakes);
      setPosition(next);
      if (next >= target.length) finishSession(next, newMistakes, Date.now(), firstKeyTime);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [training, position, target, mistakes, startedAt, title]);

  const targetParts = target.split(/(\s+)/u).filter(Boolean);
  let offset = 0;

  return (
    <main className="shell" id="top">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Letterform — начало страницы">letter<span>form</span></a>
        <div className="top-actions">
          <span className="top-note">ENGLISH · WRITING PRACTICE</span>
          {signedIn && <button className="button button-quiet button-small" onClick={signOut}>Выйти</button>}
        </div>
      </header>

      <section className="intro">
        <p className="eyebrow">A LITTLE PRACTICE, EVERY DAY</p>
        <h1>Пусть английский<br />становится привычкой.</h1>
        <p className="intro-copy">Выберите текст. Печатайте в своём темпе. Замечайте прогресс.</p>
      </section>

      {!signedIn ? (
        <section className="card auth-card">
          <div>
            <strong>Приватный тестовый стенд</strong>
            <p>Тестовый вход включит локальный режим. Данные останутся в этом браузере.</p>
          </div>
          <button className="button" onClick={() => { localStorage.setItem(KEYS.session, 'demo'); setSignedIn(true); }}>Войти</button>
        </section>
      ) : (
        <>
          <section className="card editor-card">
            {!training ? (
              <>
                <div className="section-heading"><label htmlFor="source">Ваш текст</label><span>Личная библиотека</span></div>
                <div className="library-row">
                  <select value={selectedId} onChange={(event) => chooseText(event.target.value)} aria-label="Сохранённые тексты">
                    <option value="">Выберите сохранённый текст</option>
                    {texts.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
                  </select>
                  <button className="button button-quiet" onClick={deleteText} disabled={!selectedId}>Удалить</button>
                </div>
                <input className="title-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Название текста (например, глава 1)" />
                <textarea id="source" value={source} onChange={(event) => setSource(event.target.value)} placeholder="Вставьте английский текст, который хотите потренировать…" />
                <div className="editor-footer">
                  <span className="helper">Тренировка учитывает буквы и пробелы.</span>
                  <div className="button-row">
                    <button className="button button-quiet" onClick={() => { setSource(''); setTitle(''); setSelectedId(''); }}>Очистить</button>
                    <button className="button button-quiet" onClick={saveText}>Сохранить текст</button>
                    <button className="button" onClick={startTraining}>Начать тренировку</button>
                  </div>
                </div>
              </>
            ) : (
              <section className="practice">
                <div className="practice-heading"><strong>Тренировка</strong><span>Печатайте прямо по тексту</span></div>
                <div className="metrics-grid live-metrics">
                  <Metric label="Слов / мин" value={live.wpm} />
                  <Metric label="Точность" value={live.accuracy === null ? '—' : live.accuracy} unit={live.accuracy === null ? '' : '%'} />
                  <Metric label="Ошибки" value={mistakes.length} />
                  <Metric label="Время" value={formatDuration(elapsed)} />
                </div>
                <div className="typing-prompt" ref={promptRef} tabIndex={0} aria-label="Текст для печати">
                  {targetParts.map((part) => {
                    const start = offset;
                    offset += part.length;
                    if (/^\s+$/u.test(part)) return <span className="target-space" key={`space-${start}`}>{part}</span>;
                    const active = position >= start && position < start + part.length;
                    return <span className={`target-word${active ? ' word-active' : ''}`} key={`word-${start}`}>
                      {[...part].map((character, index) => {
                        const charIndex = start + index;
                        const mistake = mistakes.some((entry) => entry.position === charIndex);
                        const status = charIndex < position ? (mistake ? 'letter-wrong' : 'letter-done') : charIndex === position ? 'letter-current' : 'letter-waiting';
                        return <span className={`target-letter ${status}`} key={`${charIndex}-${character}`}>{character}</span>;
                      })}
                    </span>;
                  })}
                </div>
                {position >= target.length && <p className="completion">Тренировка завершена. Отличная работа.</p>}
                <div className="practice-footer"><span><kbd>Пробел</kbd> подтвердить пробел · <kbd>Esc</kbd> начать заново</span><div className="button-row"><button className="button button-quiet" onClick={() => { setTraining(false); setSource(target); }}>Изменить текст</button><button className="button button-quiet" onClick={() => { setPosition(0); setMistakes([]); setStartedAt(0); savedSession.current = false; }}>Сбросить</button></div></div>
              </section>
            )}
          </section>

          <section className="analytics-section">
            <div className="section-title">Ваша аналитика</div>
            <div className="metrics-grid">
              <Metric label="Слов / мин" value={totals.wpm} />
              <Metric label="Точность" value={totals.accuracy === null ? '—' : totals.accuracy} unit={totals.accuracy === null ? '' : '%'} />
              <Metric label="Ошибки" value={totals.errors} />
              <Metric label="Время занятий" value={formatDuration(totals.seconds)} />
            </div>
            <div className="section-title history-title">История занятий</div>
            {history.length ? (
              <div className="history-list">
                {history.map((item) => {
                  const result = metrics(item.characters, item.errors, item.seconds);
                  return <article className="history-card" key={item.id}>
                    <div className="history-line"><strong>{escapeText(item.title)}</strong><time>{new Date(item.date).toLocaleDateString('ru-RU')}</time></div>
                    <div className="history-line history-summary"><span>{result.wpm} слов/мин · {result.accuracy ?? '—'}{result.accuracy === null ? '' : '%'} точность</span><span>{item.errors} ошибок · {formatDuration(item.seconds)}</span></div>
                    {item.mistakes.length ? <details className="mistake-details"><summary>Посмотреть ошибки ({item.mistakes.length})</summary><ol>{item.mistakes.map((mistake, index) => <li key={`${item.id}-${index}`}>Ожидалось «{mistake.expected === ' ' ? 'пробел' : mistake.expected}», введено «{mistake.entered === ' ' ? 'пробел' : mistake.entered}»</li>)}</ol></details> : <p className="no-mistakes">Ошибок нет</p>}
                  </article>;
                })}
              </div>
            ) : <p className="empty-history">Пока занятий нет.</p>}
          </section>
        </>
      )}
      <footer className="page-footer">Ваш темп. Ваш текст. Ваш прогресс.</footer>
    </main>
  );
}

export default App;
