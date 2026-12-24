import { useEffect, useMemo, useRef, useState } from 'react';

const KEYS = {
  session: 'letterform-react-session',
  texts: 'letterform-react-texts',
  history: 'letterform-react-history',
};
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== 'false';
const SUPABASE_URL = 'https://mfheakaxjszujwnmizgi.supabase.co';
const SUPABASE_KEY = 'sb_publishable_To4tlAkOb-heQzdyaOdMcQ_zz_QdnOl';
const database = DEMO_MODE ? null : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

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
  const tone = label === 'Слов / мин' ? 'speed' : label === 'Точность' ? 'accuracy' : label === 'Ошибки' ? 'errors' : 'time';
  return (
    <div className={`metric-card metric-${tone}`}>
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}<small>{unit}</small></strong>
    </div>
  );
}

function App() {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const iosEmbeddedBrowser = /iPhone|iPad|iPod/i.test(userAgent) && !/Safari|CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
  const isEmbeddedBrowser = iosEmbeddedBrowser || /; wv\)|FBAN|FBAV|Instagram|Telegram|WhatsApp|MicroMessenger|TikTok|Snapchat|LinkedInApp|ChatGPT/i.test(userAgent);
  const [signedIn, setSignedIn] = useState(() => DEMO_MODE && localStorage.getItem(KEYS.session) === 'demo');
  const [user, setUser] = useState(null);
  const [syncError, setSyncError] = useState('');
  const [texts, setTexts] = useState(() => DEMO_MODE ? readStorage(KEYS.texts, []) : []);
  const [history, setHistory] = useState(() => DEMO_MODE ? readStorage(KEYS.history, []) : []);
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [target, setTarget] = useState('');
  const [position, setPosition] = useState(0);
  const [mistakes, setMistakes] = useState([]);
  const [training, setTraining] = useState(false);
  const [analyticsVisible, setAnalyticsVisible] = useState(true);
  const [analyticsCollapsed, setAnalyticsCollapsed] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const savedSession = useRef(false);
  const promptRef = useRef(null);
  const mobileInputRef = useRef(null);

  useEffect(() => { if (DEMO_MODE) localStorage.setItem(KEYS.texts, JSON.stringify(texts)); }, [texts]);
  useEffect(() => { if (DEMO_MODE) localStorage.setItem(KEYS.history, JSON.stringify(history)); }, [history]);

  useEffect(() => {
    if (DEMO_MODE) return undefined;
    let active = true;
    async function applySession(session) {
      const currentUser = session?.user || null;
      if (!active) return;
      setUser(currentUser);
      setSignedIn(Boolean(currentUser));
      if (!currentUser) { setTexts([]); setHistory([]); return; }
      setSyncError('');
      const [textResult, historyResult] = await Promise.all([
        database.from('practice_texts').select('id,title,body,updated_at').order('updated_at', { ascending: false }),
        database.from('practice_sessions').select('id,text_title,started_at,duration_seconds,errors_count,characters_typed,mistakes').order('started_at', { ascending: false }),
      ]);
      if (!active) return;
      if (textResult.error || historyResult.error) {
        setSyncError('Не удалось загрузить облачные данные. Обновите страницу или войдите снова.');
        return;
      }
      setTexts(textResult.data || []);
      setHistory((historyResult.data || []).map((item) => ({
        id: item.id,
        title: item.text_title || 'Текст без названия',
        date: item.started_at,
        seconds: Number(item.duration_seconds) || 0,
        characters: Number(item.characters_typed) || 0,
        errors: Number(item.errors_count) || 0,
        mistakes: Array.isArray(item.mistakes) ? item.mistakes : [],
      })));
    }
    database.auth.getSession().then(({ data, error }) => {
      if (error) setSyncError('Не удалось проверить вход в аккаунт.');
      applySession(data?.session);
    });
    const { data: listener } = database.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => applySession(session), 0);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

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
    if (DEMO_MODE) {
      localStorage.removeItem(KEYS.session);
      setSignedIn(false);
    } else {
      database.auth.signOut();
    }
  }

  async function saveText() {
    const body = source.trim();
    if (!body) return;
    const nextTitle = title.trim() || body.split(/\s+/).slice(0, 5).join(' ');
    if (!DEMO_MODE) {
      const query = selectedId
        ? database.from('practice_texts').update({ title: nextTitle, body, updated_at: new Date().toISOString() }).eq('id', selectedId).select().single()
        : database.from('practice_texts').insert({ user_id: user.id, title: nextTitle, body }).select().single();
      const { data, error } = await query;
      if (error) { setSyncError(`Не удалось сохранить текст: ${error.message}`); return; }
      setTexts((items) => [data, ...items.filter((entry) => entry.id !== data.id)]);
      setSelectedId(data.id);
      setTitle(data.title);
      setSyncError('');
      return;
    }
    const id = selectedId || crypto.randomUUID();
    const next = [{ id, title: nextTitle, body, updatedAt: new Date().toISOString() }, ...texts.filter((item) => item.id !== id)];
    setTexts(next);
    setSelectedId(id);
    setTitle(nextTitle);
  }

  async function deleteText() {
    if (!selectedId) return;
    if (!DEMO_MODE) {
      const { error } = await database.from('practice_texts').delete().eq('id', selectedId);
      if (error) { setSyncError(`Не удалось удалить текст: ${error.message}`); return; }
    }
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

  async function finishSession(finalPosition, finalMistakes, endTime, sessionStart = startedAt) {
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
    if (!DEMO_MODE && user) {
      database.from('practice_sessions').insert({
        user_id: user.id,
        text_id: selectedId || null,
        text_title: session.title,
        text_snapshot: target,
        started_at: new Date(sessionStart || endTime).toISOString(),
        completed_at: new Date(endTime).toISOString(),
        duration_seconds: seconds,
        characters_typed: finalPosition,
        errors_count: finalMistakes.length,
        mistakes: finalMistakes,
      }).then(({ error }) => {
        if (error) setSyncError(`Не удалось сохранить занятие: ${error.message}`);
      });
    }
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
    requestAnimationFrame(() => {
      if (window.matchMedia('(max-width: 640px)').matches) mobileInputRef.current?.focus();
      else promptRef.current?.focus();
    });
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

      // Ignore non-English layouts and symbols. Only Latin letters and the
      // physical space key participate in a typing session.
      if (!/^[a-z ]$/i.test(event.key)) return;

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
        <a className="brand" href="#top" aria-label="Letterform — начало страницы"><span className="brand-mark">L</span><span className="brand-name">letterform<small>ENGLISH PRACTICE</small></span></a>
        <div className="top-actions">
          {signedIn && <span className="local-badge"><i />{DEMO_MODE ? 'Тестовый режим' : 'Облако синхронизировано'}</span>}
          {signedIn && <button className="button button-quiet button-small" onClick={signOut}>Выйти</button>}
        </div>
      </header>

      <section className="intro">
        <div><p className="eyebrow">WORKSPACE <span>/</span> WRITING</p><h1>Практика письма</h1><p className="intro-copy">Тренируйтесь на своих текстах и следите за прогрессом.</p></div>
        {signedIn && <div className="heading-meta"><span className="meta-label">СЕГОДНЯ</span><strong>{new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date())}</strong></div>}
      </section>

      {!signedIn ? (
        <section className="card auth-card">
          <div>
            <strong>{DEMO_MODE ? 'Тестовый стенд' : 'Войдите в Letterform'}</strong>
            <p>{DEMO_MODE ? 'Данные теста сохраняются только в этом браузере.' : 'Ваши тексты и занятия сохраняются в облаке.'}</p>
          </div>
          <button className="button" onClick={async () => {
            if (DEMO_MODE) { localStorage.setItem(KEYS.session, 'demo'); setSignedIn(true); return; }
            const { error } = await database.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname } });
            if (error) setSyncError(`Не удалось начать вход Google: ${error.message}`);
          }}>Войти через Google</button>
          {isEmbeddedBrowser && <p className="auth-browser-hint">Google может блокировать вход во встроенном браузере. Откройте меню браузера и выберите «Открыть в Safari» или «Открыть в Chrome», затем войдите снова.</p>}
        </section>
      ) : (
        <>
          {syncError && <p className="sync-error" role="alert">{syncError}</p>}
          {!analyticsVisible && <button className="button button-quiet analytics-reopen" onClick={() => setAnalyticsVisible(true)}>Показать «Ваш прогресс»</button>}
          <div className={`workspace-grid${analyticsVisible ? '' : ' analytics-hidden'}`}><section className="card editor-card">
            {!training ? (
              <>
                <div className="section-heading"><div><label htmlFor="source">Текст для тренировки</label><p>Вставьте отрывок на английском или выберите сохранённый.</p></div><span className="private-tag">Личная библиотека</span></div>
                <div className="library-row">
                  <select value={selectedId} onChange={(event) => chooseText(event.target.value)} aria-label="Сохранённые тексты">
                    <option value="">Выберите сохранённый текст</option>
                    {texts.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
                  </select>
                  <button className="button button-quiet" onClick={deleteText} disabled={!selectedId}>Удалить</button>
                </div>
                <label className="field-label" htmlFor="text-title">Название</label><input id="text-title" className="title-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Например, Chapter 1" />
                <label className="field-label" htmlFor="source">Текст</label>
                <textarea id="source" value={source} onChange={(event) => setSource(event.target.value)} placeholder="Вставьте английский текст, который хотите потренировать…" />
                <div className="editor-footer">
                  <span className="helper">{source.trim() ? `${source.trim().split(/\s+/).length} слов · ` : ''}Учитываются буквы и пробелы.</span>
                  <div className="button-row">
                    <button className="button button-quiet" onClick={() => { setSource(''); setTitle(''); setSelectedId(''); }}>Очистить</button>
                    <button className="button button-quiet" onClick={saveText}>Сохранить текст</button>
                    <button className="button" onClick={startTraining}>Начать тренировку</button>
                  </div>
                </div>
              </>
            ) : (
              <section className="practice">
                <div className="practice-heading"><div><span className="eyebrow">ACTIVE SESSION</span><strong>{title || 'Тренировка'}</strong></div><span className="session-live"><i />Печатайте прямо по тексту</span></div>
                <div className="progress-track" aria-label={`Прогресс ${Math.round((position / Math.max(target.length, 1)) * 100)} процентов`}><span style={{ width: `${Math.min(100, (position / Math.max(target.length, 1)) * 100)}%` }} /></div>
                <div className="metrics-grid live-metrics">
                  <Metric label="Слов / мин" value={live.wpm} />
                  <Metric label="Точность" value={live.accuracy === null ? '—' : live.accuracy} unit={live.accuracy === null ? '' : '%'} />
                  <Metric label="Ошибки" value={mistakes.length} />
                  <Metric label="Время" value={formatDuration(elapsed)} />
                </div>
                <div className="typing-prompt" ref={promptRef} tabIndex={0} aria-label="Текст для печати">
                  <input
                    ref={mobileInputRef}
                    className="mobile-typing-input"
                    aria-label="Печатайте здесь"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck="false"
                    enterKeyHint="done"
                  />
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

          {analyticsVisible && <aside className={`analytics-section${analyticsCollapsed ? ' analytics-collapsed' : ''}`}>
            <div className="aside-heading"><div><p className="eyebrow">OVERVIEW</p><h2>Ваш прогресс</h2></div><div className="analytics-heading-actions"><span className="session-count">{history.length} {history.length === 1 ? 'сессия' : history.length < 5 ? 'сессии' : 'сессий'}</span><button className="analytics-control" aria-label={analyticsCollapsed ? 'Развернуть прогресс' : 'Свернуть прогресс'} title={analyticsCollapsed ? 'Развернуть' : 'Свернуть'} aria-expanded={!analyticsCollapsed} onClick={() => setAnalyticsCollapsed((value) => !value)}>{analyticsCollapsed ? 'Развернуть' : 'Свернуть'}</button><button className="analytics-control analytics-close" aria-label="Скрыть прогресс" title="Скрыть" onClick={() => { setAnalyticsVisible(false); setAnalyticsCollapsed(false); }}>×</button></div></div>
            {!analyticsCollapsed && <>
              <div className="metrics-grid">
                <Metric label="Слов / мин" value={totals.wpm} />
                <Metric label="Точность" value={totals.accuracy === null ? '—' : totals.accuracy} unit={totals.accuracy === null ? '' : '%'} />
                <Metric label="Ошибки" value={totals.errors} />
                <Metric label="Время занятий" value={formatDuration(totals.seconds)} />
              </div>
              <div className="history-head"><h3>Последние занятия</h3><span>{history.length ? 'НОВЫЕ СНАЧАЛА' : ''}</span></div>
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
            </>}
          </aside>}</div>
        </>
      )}
      <footer className="page-footer">Ваш темп. Ваш текст. Ваш прогресс.</footer>
    </main>
  );
}

export default App;
