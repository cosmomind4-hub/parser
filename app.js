/* ═══════════════════════════════════════════════════════════════════════════
   Утро — ритуал · логика приложения (ваниль, без зависимостей)
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const TECHNIQUES = window.TECHNIQUES || [];
  const SECTIONS   = window.SECTIONS   || [];
  const PROGRAMS   = window.PROGRAMS   || [];
  const byId = (id) => TECHNIQUES.find((t) => t.id === id);

  /* ── Хранилище ──────────────────────────────────────────────────────────── */
  const K = { settings: "mr.settings", history: "mr.history", journal: "mr.journal", goal: "mr.goal", affirm: "mr.affirmations" };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const defaults = { theme: "auto", reminderOn: false, reminderTime: "07:30", sound: true, vibrate: true };
  let settings = Object.assign({}, defaults, read(K.settings, {}));
  let history  = read(K.history, {});   // { 'YYYY-MM-DD': { done:{techId:ts}, program:ts, action:str, checkin:{done,note,ts} } }
  let journal  = read(K.journal, []);   // [{date, techId, values, ts}] newest first
  let goal     = read(K.goal, null);    // см. ensureGoal()

  const saveSettings = () => write(K.settings, settings);
  const saveHistory  = () => write(K.history, history);
  const saveJournal  = () => write(K.journal, journal);
  const saveGoal     = () => write(K.goal, goal);

  const DEFAULT_IFTHEN = "ЕСЛИ получил результат и захотелось сбавить → ТО сразу ставлю следующую планку и делаю один шаг";
  const DEFAULT_TARGET = 1000000;

  // Строка дня на главной (индекс = день недели, пн→вс). В духе Конора, не цитаты.
  const DAY_LINES = [
    "Новая неделя. Пол прежний, планка выше.",
    "Уверенность — это сделанное. Добавь сегодня один факт.",
    "Середина недели — место, где средние сбавляют. Ты не средний.",
    "Тянет выдохнуть? Это сигнал поднять планку.",
    "Закрой неделю так, чтобы в понедельник стартовать с нового пола.",
    "Чемпион тренируется и в день без боя. Один шаг.",
    "Спасибо за взятое. Завтра берём следующее.",
  ];
  const dayLine = () => DAY_LINES[(new Date().getDay() + 6) % 7];

  /* ── Даты ───────────────────────────────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, "0");
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const curMonthKey = () => mKeyOf(new Date());
  function daysLeftInMonth() { const n = new Date(); const last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate(); return last - n.getDate(); }
  function monthTitle(mk) { const [y, m] = mk.split("-").map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); }
  function monthShort(mk) { const [y, m] = mk.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("ru-RU", { month: "short" }); }

  function dayRec(k) { return history[k] || (history[k] = { done: {}, program: 0 }); }
  function isDone(techId, k = todayKey()) { return !!(history[k] && history[k].done && history[k].done[techId]); }
  function doneCountFor(k) { const r = history[k]; return r && r.done ? Object.keys(r.done).length : 0; }
  function markDone(techId) { const r = dayRec(todayKey()); if (!r.done[techId]) { r.done[techId] = Date.now(); saveHistory(); } }
  function markProgramDone() { dayRec(todayKey()).program = Date.now(); saveHistory(); }

  // Шаг дня (обязательство) и вечерний чек-ин
  function getAction(k = todayKey()) { return history[k] && history[k].action || ""; }
  function setAction(text) { dayRec(todayKey()).action = (text || "").trim(); saveHistory(); }
  function getCheckin(k = todayKey()) { return history[k] && history[k].checkin || null; }
  function setCheckin(done, note) { dayRec(todayKey()).checkin = { done: !!done, note: (note || "").trim(), ts: Date.now() }; saveHistory(); }
  function dayClosed(k) { const r = history[k]; return !!(r && r.checkin && r.checkin.done); }

  // Стрик теперь = подряд дни с ЗАКРЫТЫМ действием дня
  function computeStreak() {
    let n = 0, cur = new Date();
    if (!dayClosed(todayKey())) cur = addDays(cur, -1);
    while (dayClosed(keyOf(cur))) { n++; cur = addDays(cur, -1); }
    return n;
  }
  function totalSessions() { let n = 0; for (const k in history) n += doneCountFor(k); return n; }
  function closedDaysCount() { let n = 0; for (const k in history) if (dayClosed(k)) n++; return n; }

  /* ── Цель месяца ───────────────────────────────────────────────────────── */
  function ensureGoal() {
    if (!goal) {
      goal = { target: DEFAULT_TARGET, floor: 0, monthKey: curMonthKey(), fact: 0, monthsStreak: 0,
               closedThisMonth: false, closedTarget: 0, log: {}, ifThen: DEFAULT_IFTHEN, onboarded: false };
      saveGoal();
    }
    if (goal.ifThen == null) goal.ifThen = DEFAULT_IFTHEN;
    rolloverGoal();
  }
  function rolloverGoal() {
    let guard = 0;
    while (goal.monthKey !== curMonthKey() && guard++ < 120) {
      const closed = !!goal.closedThisMonth || (goal.target > 0 && goal.fact >= goal.target);
      goal.log[goal.monthKey] = { plan: goal.closedTarget || goal.target, fact: goal.fact || 0, closed };
      goal.monthsStreak = closed ? (goal.monthsStreak + 1) : 0;
      goal.floor = Math.max(goal.floor || 0, goal.fact || 0);
      const [y, m] = goal.monthKey.split("-").map(Number);
      goal.monthKey = mKeyOf(new Date(y, m, 1)); // следующий месяц
      goal.fact = 0; goal.closedThisMonth = false; goal.closedTarget = 0;
      saveGoal();
    }
  }
  function goalPct() { return goal.target > 0 ? Math.min(100, Math.round((goal.fact / goal.target) * 100)) : 0; }
  function enterFact(v) {
    goal.fact = Math.max(0, Math.round(v) || 0);
    let justWon = false;
    if (goal.target > 0 && goal.fact >= goal.target && !goal.closedThisMonth) {
      goal.closedThisMonth = true; goal.closedTarget = goal.target; justWon = true;
    }
    saveGoal();
    return justWon;
  }
  function setTarget(v) { goal.target = Math.max(0, Math.round(v) || 0); saveGoal(); }

  /* ── Деньги ─────────────────────────────────────────────────────────────── */
  const fmtMoney = (n) => (Math.round(n || 0)).toLocaleString("ru-RU") + " ₽";
  function fmtShort(n) {
    n = Math.round(n || 0);
    if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace(".", ",") + " млн";
    if (n >= 1e3) return Math.round(n / 1e3) + "к";
    return String(n);
  }
  const parseMoney = (s) => Number(String(s).replace(/[^\d]/g, "")) || 0;

  /* ── Журнал ─────────────────────────────────────────────────────────────── */
  function saveAnswers(techId, values) {
    if (!Object.values(values).some((v) => v && v.trim())) return;
    journal.unshift({ date: todayKey(), techId, values, ts: Date.now() });
    if (journal.length > 300) journal.length = 300;
    saveJournal();
  }
  function lastAnswers(techId) { const e = journal.find((j) => j.techId === techId); return e ? e.values : null; }

  /* ── Аффирмации (свои, редактируемые) ──────────────────────────────────────── */
  // Образец берём из scheme-шагов техники "affirmations" — единый источник текста.
  function defaultAffirmations() {
    const t = byId("affirmations"); if (!t) return [];
    const out = [];
    for (const s of t.steps) if (s.type === "scheme" && Array.isArray(s.cards)) for (const c of s.cards) out.push(c.text);
    return out;
  }
  function hasCustomAffirmations() { const a = read(K.affirm, null); return Array.isArray(a) && a.length > 0; }
  function getAffirmations() { const a = read(K.affirm, null); return (Array.isArray(a) && a.length) ? a : defaultAffirmations(); }
  function saveAffirmations(arr) { write(K.affirm, arr); }
  function openAffirmEditor(onSaved) {
    const list = getAffirmations();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Мои аффирмации</h2>
      <p class="sheet-sub">По одной на строке. Читаешь их вслух в технике. Пустые строки не сохраняются.</p>
      <label class="field"><textarea id="af-ta" rows="8" class="ta">${esc(list.join("\n"))}</textarea></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="af-reset">Вернуть образец</button>
        <button class="sheet-btn" id="af-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      wrap.querySelector("#af-ta").focus();
      wrap.querySelector("#af-save").addEventListener("click", () => {
        const arr = wrap.querySelector("#af-ta").value.split("\n").map((s) => s.trim()).filter(Boolean);
        if (!arr.length) { toast("Добавь хотя бы одну строку"); return; }
        saveAffirmations(arr); close(); toast("Аффирмации сохранены"); if (onSaved) onSaved();
      });
      wrap.querySelector("#af-reset").addEventListener("click", () => {
        localStorage.removeItem(K.affirm); close(); toast("Вернул образец"); if (onSaved) onSaved();
      });
    });
  }

  /* ── Оценка длительности ────────────────────────────────────────────────── */
  function estimateSeconds(steps) {
    let s = 0;
    for (const st of steps) {
      if (st.type === "timer") s += st.seconds || 0;
      else if (st.type === "breath") s += (st.cycles || 1) * (st.pattern || []).reduce((a, p) => a + (p.seconds || 0), 0);
      else if (st.type === "prompt") s += 55;
      else if (st.type === "research") s += 28;
      else if (st.type === "example") s += 20;
      else s += 16;
    }
    return s + 25; // + обязательство дня
  }
  const briefSteps = (steps) => steps.filter((st) => st.type !== "example" && st.type !== "research");
  function programSteps(prog) { return prog.techniqueIds.flatMap((id) => { const t = byId(id); return t ? briefSteps(t.steps) : []; }); }
  const fmtMin = (sec) => `~${Math.max(1, Math.round(sec / 60))} мин`;

  /* ── Утилиты UI ─────────────────────────────────────────────────────────── */
  const app = document.getElementById("app");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHK = `<svg viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6"/></svg>`;
  const CHEVRON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`;

  let toastTimer;
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg; el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove("show"); setTimeout(() => (el.hidden = true), 300); }, 2400);
  }
  function haptic(ms = 12) { if (settings.vibrate && navigator.vibrate) { try { navigator.vibrate(ms); } catch {} } }

  let audioCtx;
  function beep(freq = 660, dur = 0.14) {
    if (!settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = freq; o.type = "sine"; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.start(); o.stop(audioCtx.currentTime + dur + 0.02);
    } catch {}
  }

  function applyTheme() {
    const r = document.documentElement;
    if (settings.theme === "auto") r.removeAttribute("data-theme");
    else r.setAttribute("data-theme", settings.theme);
  }
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return "Доброй ночи"; if (h < 12) return "Доброе утро";
    if (h < 18) return "Добрый день"; return "Добрый вечер";
  }
  const isEvening = () => new Date().getHours() >= 18 || new Date().getHours() < 4;
  function prettyDate(k) {
    const [y, m, d] = k.split("-").map(Number);
    const s = new Date(y, m - 1, d).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function plural(n, a, b, c) {
    const m = n % 100, d = n % 10;
    if (m >= 11 && m <= 14) return c; if (d === 1) return a; if (d >= 2 && d <= 4) return b; return c;
  }

  /* ═════════════════════════════════════════════════════════════════════════
     МОДАЛЬНОЕ ОКНО (нижний лист)
     ═════════════════════════════════════════════════════════════════════════ */
  function openModal(innerHTML, onMount) {
    const wrap = document.createElement("div");
    wrap.className = "sheet-wrap";
    wrap.innerHTML = `<div class="sheet-scrim"></div><div class="sheet" role="dialog" aria-modal="true">${innerHTML}</div>`;
    document.body.appendChild(wrap);
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => wrap.classList.add("show"));
    const close = () => { wrap.classList.remove("show"); document.body.style.overflow = Player.isOpen() ? "hidden" : ""; setTimeout(() => wrap.remove(), 250); };
    wrap.querySelector(".sheet-scrim").addEventListener("click", close);
    wrap.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
    if (onMount) onMount(wrap, close);
    return { wrap, close };
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ОНБОРДИНГ (первый запуск)
     ═════════════════════════════════════════════════════════════════════════ */
  function onboard() {
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Твоя цель</h2>
      <p class="sheet-sub">Ориентир повторяется каждый месяц. Достигнутый уровень становится новым полом — не потолком.</p>
      <label class="field"><span class="field-cap">Цель на месяц, ₽</span>
        <input id="onb-target" class="money-inp" inputmode="numeric" value="${DEFAULT_TARGET.toLocaleString("ru-RU")}"></label>
      <div class="ifthen-box">
        <div class="ifthen-cap">⚡ Твой план против довольствия</div>
        <textarea id="onb-ifthen" rows="3" class="ta">${esc(DEFAULT_IFTHEN)}</textarea>
        <div class="ifthen-note">Сработает в момент фиксации победы — когда захочется сбавить.</div>
      </div>
      <button class="sheet-btn" id="onb-go">Поехали</button>
    `, (wrap, close) => {
      const inp = wrap.querySelector("#onb-target");
      inp.addEventListener("input", () => { const v = parseMoney(inp.value); inp.value = v ? v.toLocaleString("ru-RU") : ""; });
      wrap.querySelector("#onb-go").addEventListener("click", () => {
        goal.target = parseMoney(inp.value) || DEFAULT_TARGET;
        goal.ifThen = wrap.querySelector("#onb-ifthen").value.trim() || DEFAULT_IFTHEN;
        goal.onboarded = true; saveGoal(); close(); renderHome(); toast("Цель установлена");
      });
    });
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ГЛАВНЫЙ ЭКРАН
     ═════════════════════════════════════════════════════════════════════════ */
  function renderHome() {
    const tdy = todayKey();
    let html = `
      <header class="greeting">
        <h1 class="hello">${greeting()}</h1>
        <div class="date">${esc(prettyDate(tdy))}</div>
        <div class="day-line">${esc(dayLine())}</div>
      </header>`;

    html += goalWidget();
    html += checkinCard();

    // Программа-герой
    const prog = PROGRAMS[0];
    if (prog) {
      const ids = prog.techniqueIds;
      const doneN = ids.filter((id) => isDone(id, tdy)).length;
      const allDone = doneN === ids.length;
      const est = fmtMin(estimateSeconds(programSteps(prog)));
      html += `
      <section class="hero" style="--pcolor:${prog.accent}">
        <div class="sun"></div>
        <h2>${esc(prog.title)}</h2>
        <div class="hero-sub">${esc(prog.about)}</div>
        <div class="hero-meta"><span><b>${ids.length}</b> техник</span><span>${est}</span><span><b>${doneN}/${ids.length}</b> сегодня</span></div>
        <button class="hero-btn ${allDone ? "done" : ""}" data-program="${prog.id}">
          ${allDone ? "Пройдено сегодня · повторить" : (doneN > 0 ? "Продолжить утро" : "Начать утро")}
        </button>
        <div class="hero-steps">${ids.map((id) => `<i class="${isDone(id, tdy) ? "on" : ""}"></i>`).join("")}</div>
      </section>`;
    }

    for (const sec of SECTIONS) {
      const items = TECHNIQUES.filter((t) => t.section === sec.id);
      if (!items.length) continue;
      html += `
      <section class="section">
        <div class="section-head"><span class="s-emoji">${sec.emoji}</span><h3>${esc(sec.title)}</h3><span class="s-hint">${esc(sec.hint)}</span></div>
        <div class="t-list">${items.map((t) => techniqueCard(t, tdy)).join("")}</div>
      </section>`;
    }

    html += `<div class="app-foot">Благодарен за взятое. Голоден до следующего.</div>`;
    app.innerHTML = html;

    app.querySelector("[data-program]")?.addEventListener("click", (e) => { const p = PROGRAMS.find((x) => x.id === e.currentTarget.dataset.program); if (p) Player.openProgram(p); });
    app.querySelectorAll("[data-tech]").forEach((el) => el.addEventListener("click", () => { const t = byId(el.dataset.tech); if (t) Player.openTechnique(t); }));
    app.querySelector("[data-fact]")?.addEventListener("click", openFactSheet);
    app.querySelector("[data-raise]")?.addEventListener("click", () => Player.openTechnique(byId("bar-shift")));
    app.querySelector("[data-checkin]")?.addEventListener("click", openCheckinSheet);
    app.querySelector("[data-replay]")?.addEventListener("click", () => { const t = byId("evening-replay"); if (t) Player.openTechnique(t); });
  }

  function goalWidget() {
    const pct = goalPct();
    const won = goal.target > 0 && goal.fact >= goal.target;
    const dleft = daysLeftInMonth();
    return `
      <section class="goal ${won ? "won" : ""}">
        <div class="goal-head"><span class="goal-cap">Цель месяца</span><span class="goal-month">${esc(monthTitle(goal.monthKey))}</span></div>
        <div class="goal-amount">${fmtMoney(goal.fact)}<span class="goal-of"> / ${fmtMoney(goal.target)}</span></div>
        <div class="goal-bar"><i style="width:${pct}%"></i></div>
        <div class="goal-meta">
          <span>${won ? "Планка взята 🔓" : pct + "%"}</span>
          <span>${dleft} ${plural(dleft, "день", "дня", "дней")} до конца</span>
          <span>🏆 ${goal.monthsStreak} ${plural(goal.monthsStreak, "мес", "мес", "мес")} подряд</span>
          ${goal.floor > 0 ? `<span>пол ${fmtShort(goal.floor)}</span>` : ""}
        </div>
        <div class="goal-actions">
          <button data-fact class="goal-btn">Внести факт</button>
          <button data-raise class="goal-btn ghost">${won ? "Сдвинуть планку" : "Поднять планку"}</button>
        </div>
        <div class="ifthen-pin">⚡ ${esc(goal.ifThen)}</div>
      </section>`;
  }

  function checkinCard() {
    const action = getAction();
    const ci = getCheckin();
    if (!action) {
      // нет шага дня: вечером мягко подтолкнуть
      if (isEvening()) return `<button class="checkin-card nudge" data-program="${PROGRAMS[0] ? PROGRAMS[0].id : ""}">
        <div class="ci-top">Вечер · шаг дня не задан</div>
        <div class="ci-action">Утро пропущено. Закрой день «Пересъёмкой» и стартуй завтра</div></button>`;
      return "";
    }
    if (ci) {
      return `<div class="checkin-card done-${ci.done ? "yes" : "no"}">
        <div class="ci-top">Шаг дня ${ci.done ? "закрыт ✓" : "не сделан"}</div>
        <div class="ci-action">${esc(action)}</div>
        ${ci.note ? `<div class="ci-note">${esc(ci.note)}</div>` : ""}
        ${byId("evening-replay") ? `<button class="ci-replay" data-replay>🎬 Пересъёмка дня →</button>` : ""}</div>`;
    }
    return `<button class="checkin-card pending" data-checkin>
      <div class="ci-top">${isEvening() ? "Вечерний чек-ин" : "Обязательство дня"} · нажми вечером</div>
      <div class="ci-action">${esc(action)}</div>
      <div class="ci-cta">Сделал шаг дня? →</div></button>`;
  }

  function techniqueCard(t, k) {
    const done = isDone(t.id, k);
    return `
      <button class="card ${done ? "is-done" : ""}" data-tech="${t.id}" style="--tcolor:${t.accent}">
        <span class="t-ico">${t.emoji}</span>
        <span class="t-body"><span class="t-title">${esc(t.title)}</span><span class="t-when">${esc(t.when)}</span></span>
        ${done ? `<span class="check-dot">${CHK}</span>` : `<span class="t-go">${CHEVRON}</span>`}
      </button>`;
  }

  /* ── Внести факт ──────────────────────────────────────────────────────────── */
  function openFactSheet() {
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Факт за ${esc(monthTitle(goal.monthKey))}</h2>
      <p class="sheet-sub">Сколько реально сделал к этому моменту. Планка: ${fmtMoney(goal.target)}.</p>
      <label class="field"><span class="field-cap">Доход за месяц, ₽</span>
        <input id="fact-inp" class="money-inp" inputmode="numeric" value="${goal.fact ? goal.fact.toLocaleString("ru-RU") : ""}" placeholder="0"></label>
      <button class="sheet-btn" id="fact-go">Сохранить</button>
    `, (wrap, close) => {
      const inp = wrap.querySelector("#fact-inp");
      inp.focus();
      inp.addEventListener("input", () => { const v = parseMoney(inp.value); inp.value = v ? v.toLocaleString("ru-RU") : ""; });
      wrap.querySelector("#fact-go").addEventListener("click", () => {
        const won = enterFact(parseMoney(inp.value));
        close();
        if (won) { beep(720, 0.18); haptic([15, 40, 15]); setTimeout(() => Player.openTechnique(byId("bar-shift"), { won: true }), 260); }
        else { renderHome(); toast("Факт сохранён"); }
      });
    });
  }

  /* ── Вечерний чек-ин ──────────────────────────────────────────────────────── */
  function openCheckinSheet() {
    const action = getAction();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Сделал шаг дня?</h2>
      <div class="ci-quote">${esc(action)}</div>
      <label class="field"><span class="field-cap">Одна строка — как прошло</span>
        <textarea id="ci-note" rows="2" class="ta" placeholder="Коротко: что сделал / что помешало"></textarea></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="ci-no">Нет</button>
        <button class="sheet-btn" id="ci-yes">Да, сделал</button>
      </div>
    `, (wrap, close) => {
      const note = () => wrap.querySelector("#ci-note").value;
      wrap.querySelector("#ci-yes").addEventListener("click", () => {
        setCheckin(true, note()); if (getAction()) saveAnswers("_day", { "Шаг дня": getAction(), "Итог": note() || "сделано" });
        close(); beep(720, 0.16); haptic(20);
        const s = computeStreak(); render_current_view(); toast(s > 0 ? `🔥 ${s} ${plural(s, "день", "дня", "дней")} подряд` : "Отмечено");
      });
      wrap.querySelector("#ci-no").addEventListener("click", () => {
        setCheckin(false, note()); close(); render_current_view(); toast("Отмечено. Пересними этот день вечером — завтра реванш");
      });
    });
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ПЛЕЕР ТЕХНИКИ / ПРОГРАММЫ
     ═════════════════════════════════════════════════════════════════════════ */
  const Player = (function () {
    const root = document.getElementById("player");
    let slides = [], pos = 0, ctx = null, cleanup = null, runAnswers = {};

    function openTechnique(t, opts) {
      if (!t) return;
      ctx = { kind: "technique", title: t.title, accent: t.accent, opts: opts || {}, tech: t };
      slides = t.steps.map((step) => ({ tech: t, step }));
      slides.push({ commit: true, tech: t });
      slides.push({ final: true, tech: t });
      start();
    }
    function openProgram(prog) {
      ctx = { kind: "program", title: prog.title, accent: prog.accent, prog };
      slides = [];
      const ids = prog.techniqueIds.map(byId).filter(Boolean);
      ids.forEach((t, i) => {
        slides.push({ transition: true, tech: t, pos: { i: i + 1, n: ids.length } });
        briefSteps(t.steps).forEach((step) => slides.push({ tech: t, step, prog: true }));
      });
      slides.push({ commit: true, tech: ids[ids.length - 1] || null, program: prog });
      slides.push({ final: true, program: prog });
      start();
    }

    function start() { pos = 0; runAnswers = {}; root.hidden = false; document.body.style.overflow = "hidden"; render(); }
    function close() { stopStep(); root.hidden = true; document.body.style.overflow = ""; root.innerHTML = ""; render_current_view(); }
    function stopStep() { if (cleanup) { try { cleanup(); } catch {} cleanup = null; } }
    function advance() { stopStep(); if (pos < slides.length) pos++; haptic(10); render(); }

    const ANCHOR = /first|step|action|then|transfer|continue|repeat|next/i;
    function suggestDayAction() {
      if (getAction()) return getAction();
      for (const k in runAnswers) if (ANCHOR.test(k) && runAnswers[k]) return runAnswers[k];
      return "";
    }

    function render() {
      stopStep();
      const total = slides.length, accent = ctx.accent, slide = slides[pos];
      const progPct = Math.round((pos / (total - 1)) * 100);
      if (slide && slide.final) { renderFinal(slide); return; }

      const techForKicker = slide.tech || ctx.tech;
      const kicker = ctx.kind === "program"
        ? `<span class="k-emoji">${techForKicker ? techForKicker.emoji : "🌅"}</span> ${esc(ctx.title)} · ${curTechPos()}`
        : `<span class="k-emoji">${techForKicker ? techForKicker.emoji : "✨"}</span> ${esc(ctx.title)}`;

      let stage = "", footLabel = "Дальше", footGhost = false;
      if (slide.transition) { stage = stageTransition(slide); footLabel = "Начать технику"; }
      else if (slide.commit) { stage = stageCommit(); footLabel = "Взять шаг на день"; }
      else { const r = stageForStep(slide.step, slide.tech); stage = r.html; footLabel = r.footLabel || footLabel; footGhost = !!r.footGhost; }

      const isLastContent = pos === slides.length - 2;
      if (isLastContent && footLabel === "Дальше") footLabel = ctx.kind === "program" ? "Завершить утро" : "Готово";

      root.innerHTML = `
        <div class="player-top">
          <button class="p-close" aria-label="Закрыть">✕</button>
          <div class="p-progress"><i style="width:${progPct}%; --pcolor:${accent}"></i></div>
          <div class="p-count">${Math.min(pos + 1, total - 1)}/${total - 1}</div>
        </div>
        <div class="p-scroll"><div class="p-stage step-anim" style="--pcolor:${accent}">
          <div class="p-kicker">${kicker}</div>${stage}
        </div></div>
        <div class="p-foot" style="--pcolor:${accent}">
          <button class="p-next ${footGhost ? "ghost" : ""}">${footLabel}</button>
          ${slide.step && (slide.step.type === "timer" || slide.step.type === "breath") ? `<button class="p-skip">Пропустить</button>` : ""}
        </div>`;

      root.querySelector(".p-close").addEventListener("click", close);
      root.querySelector(".p-next").addEventListener("click", () => {
        if (slide.step && slide.step.type === "prompt") collectAnswers(slide);
        else if (slide.step && slide.step.type === "raisebar") { if (!applyRaiseBar()) return; }
        else if (slide.commit) { saveCommit(); }
        advance();
      });
      root.querySelector(".p-skip")?.addEventListener("click", advance);

      if (!slide.transition && !slide.commit && slide.step) {
        if (slide.step.type === "timer") runTimer(slide.step);
        else if (slide.step.type === "breath") runBreath(slide.step);
        else if (slide.step.type === "prompt") setTimeout(() => root.querySelector(".fields textarea,.fields input")?.focus(), 350);
        else if (slide.step.type === "affirm") root.querySelector("[data-afedit]")?.addEventListener("click", () => openAffirmEditor(() => render()));
      }
    }

    function curTechPos() {
      if (ctx.kind !== "program") return "";
      let idx = 0; for (let i = pos; i >= 0; i--) { if (slides[i].transition) { idx = slides[i].pos.i; break; } }
      if (slides[pos] && slides[pos].commit) idx = ctx.prog.techniqueIds.length;
      return `${idx}/${ctx.prog.techniqueIds.length}`;
    }

    function stageTransition(slide) {
      const t = slide.tech;
      return `<h1 class="p-h1">${esc(t.title)}</h1><p class="p-lead">${esc(t.tagline)}</p><div style="margin-top:auto"></div>`;
    }

    function stageCommit() {
      const sug = suggestDayAction();
      return `
        <h1 class="p-h1">Обязательство дня</h1>
        <p class="prompt-note">Один конкретный шаг сегодня к цели месяца (${fmtMoney(goal.target)}). Не поле — обязательство.</p>
        <div class="fields"><div class="field"><textarea id="dayaction" rows="3" placeholder="Сегодня я сделаю…">${esc(sug)}</textarea></div></div>
        <div class="commit-hint">Вечером отметишь: сделал или нет. Стрик считается по закрытым шагам.</div>`;
    }
    function saveCommit() { const v = root.querySelector("#dayaction"); if (v) setAction(v.value); }

    function stageForStep(step, tech) {
      switch (step.type) {
        case "intro": return { html: `<h1 class="p-h1">${esc(tech.title)}</h1><p class="p-body-txt">${esc(step.body)}</p>` };
        case "text": return { html: `${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}<p class="p-body-txt">${esc(step.body)}</p>` };
        case "ifthen": return { html: `
          <h1 class="p-h1">Твой план на этот случай</h1>
          <div class="try-card"><div class="ty-body">⚡ ${esc(goal.ifThen)}</div></div>
          <p class="prompt-note" style="margin-top:14px">Показываю его именно сейчас — в момент, когда тянет сбавить.</p>` };
        case "scheme": {
          const cards = step.cards.map((c, i) => `<div class="sc"><span class="sc-num">${i + 1}</span><div class="sc-label">${esc(c.label)}</div><div class="sc-text">${esc(c.text)}</div></div>`).join("");
          return { html: `<h1 class="p-h1">${esc(step.title || "Схема действия")}</h1><div class="scheme">${cards}</div>${step.note ? `<div class="scheme-note">${esc(step.note)}</div>` : ""}` };
        }
        case "example": return { html: `<h1 class="p-h1">Как это выглядит</h1><div class="quote">${step.meta ? `<div class="q-meta">${esc(step.meta)}</div>` : ""}<div class="q-body">${esc(step.body)}</div></div>` };
        case "try": return { html: `<h1 class="p-h1">${esc(step.title || "Попробуй")}</h1><div class="try-card"><div class="ty-body">${esc(step.body)}</div></div>` };
        case "research": return { html: `<h1 class="p-h1">${esc(step.title || "Что показало исследование")}</h1><div class="study">${step.subtitle ? `<div class="st-sub">${esc(step.subtitle)}</div>` : ""}<div class="st-body">${esc(step.body)}</div>${step.chart ? chartHTML(step.chart) : ""}${step.source ? `<div class="st-source">Источник: <b>${esc(step.source)}</b></div>` : ""}</div>` };
        case "affirm": {
          const list = getAffirmations();
          const items = list.map((s, i) => `<div class="af-line"><span class="af-num">${i + 1}</span><div class="af-text">${esc(s)}</div></div>`).join("");
          return { html: `<h1 class="p-h1">${esc(step.title || "Мои аффирмации")}</h1>${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}<div class="af-list">${items || `<div class="empty-note">Список пуст — добавь свои.</div>`}</div><button class="af-edit" data-afedit>✏️ Редактировать</button>` };
        }
        case "timer": return { html: timerHTML(step), footLabel: "Дальше", footGhost: true };
        case "breath": return { html: breathHTML(step), footLabel: "Дальше", footGhost: true };
        case "raisebar": {
          const suggest = Math.round((goal.target * 1.2) / 10000) * 10000;
          return { html: `
            <h1 class="p-h1">Новая планка</h1>
            <p class="prompt-note">Текущий уровень — твой новый пол: ${fmtMoney(goal.target)}. Поставь следующую планку выше.</p>
            <label class="field"><span class="field-cap">Следующая планка, ₽</span>
              <input id="raisebar-inp" class="money-inp" inputmode="numeric" value="${suggest.toLocaleString("ru-RU")}"></label>
            <div id="raisebar-warn" class="raisebar-warn" hidden>⚠️ Это ниже уже достигнутого уровня (${fmtShort(goal.floor)}).</div>`,
            footLabel: "Поднять планку" };
        }
        case "prompt": {
          const prev = lastAnswers(tech.id) || {};
          const fields = step.fields.map((f) => `<div class="field"><textarea rows="2" data-fid="${f.id}" placeholder="${esc(f.placeholder)}">${esc(prev[f.id] || f.value || "")}</textarea></div>`).join("");
          return { html: `<h1 class="p-h1">${esc(step.title)}</h1>${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}<div class="fields">${fields}</div>`, footLabel: "Сохранить и дальше" };
        }
        default: return { html: `<p class="p-body-txt">${esc(step.body || "")}</p>` };
      }
    }

    function applyRaiseBar() {
      const inp = root.querySelector("#raisebar-inp");
      const v = parseMoney(inp ? inp.value : 0);
      if (v <= 0) { toast("Укажи планку"); return false; }
      if (goal.floor > 0 && v < goal.floor) {
        const warn = root.querySelector("#raisebar-warn"); if (warn) warn.hidden = false;
        if (!confirm(`Ты опускаешь планку ниже уже достигнутого (${fmtMoney(goal.floor)}). Всё равно поставить ${fmtMoney(v)}?`)) return false;
      }
      setTarget(v); toast(`Планка: ${fmtMoney(v)}`);
      return true;
    }

    function chartHTML(ch) {
      const span = (ch.max - ch.min) || 1;
      const bars = ch.items.map((it) => {
        const pct = Math.max(2, Math.min(100, ((it.value - ch.min) / span) * 100));
        return `<div class="bar ${it.highlight ? "hi" : ""}"><div class="bar-top"><span class="bar-label">${esc(it.label)}</span><span class="bar-val">${esc(it.display ?? it.value)}</span></div><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div></div>`;
      }).join("");
      return `<div class="chart"><div class="ch-title">${esc(ch.title)}</div>${bars}${ch.note ? `<div class="ch-note">${esc(ch.note)}</div>` : ""}</div>`;
    }

    function collectAnswers(slide) {
      const values = {};
      root.querySelectorAll(".fields [data-fid]").forEach((el) => { values[el.dataset.fid] = el.value.trim(); runAnswers[el.dataset.fid] = el.value.trim(); });
      saveAnswers(slide.tech.id, values);
    }

    const RR = 104, CIRC = 2 * Math.PI * RR;
    const fmtClock = (s) => { const m = Math.floor(s / 60); return m ? `${m}:${pad(s % 60)}` : String(s); };
    function timerHTML(step) {
      return `<div class="timer-wrap"><div class="ring"><svg viewBox="0 0 240 240"><circle class="ring-bg" cx="120" cy="120" r="${RR}" stroke-width="14"/><circle class="ring-fg" cx="120" cy="120" r="${RR}" stroke-width="14" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><div class="ring-mid"><div class="ring-time">${fmtClock(step.seconds)}</div><div class="ring-label">${esc(step.label || "")}</div></div></div>${step.hint ? `<div class="timer-hint">${esc(step.hint)}</div>` : ""}<div class="timer-ctrls"><button data-act="pause">Пауза</button></div></div>`;
    }
    function runTimer(step) {
      const total = step.seconds; let left = total, paused = false;
      const fg = root.querySelector(".ring-fg"), timeEl = root.querySelector(".ring-time"), pauseBtn = root.querySelector('[data-act="pause"]');
      const tick = () => { fg.style.strokeDashoffset = String(CIRC * (1 - left / total)); timeEl.textContent = fmtClock(left); };
      tick();
      const iv = setInterval(() => {
        if (paused) return; left--;
        if (left <= 0) { clearInterval(iv); tick(); beep(); haptic([20, 60, 20]); setTimeout(advance, 450); return; }
        tick();
      }, 1000);
      pauseBtn?.addEventListener("click", () => { paused = !paused; pauseBtn.textContent = paused ? "Продолжить" : "Пауза"; });
      cleanup = () => clearInterval(iv);
    }

    function breathHTML(step) {
      return `<div class="breath-wrap"><div class="breath-orb" id="orb" style="transform:scale(.55)"><span id="orbnum"></span></div><div class="breath-phase" id="bphase">Приготовься…</div><div class="breath-sub" id="bsub">Цикл 1 из ${step.cycles || 1}</div></div>`;
    }
    function runBreath(step) {
      const pattern = step.pattern || [], cycles = step.cycles || 1;
      const orb = root.querySelector("#orb"), num = root.querySelector("#orbnum"), phaseEl = root.querySelector("#bphase"), subEl = root.querySelector("#bsub");
      let cyc = 0, idx = -1, left = 0, iv;
      function nextPhase() {
        idx++; if (idx >= pattern.length) { idx = 0; cyc++; }
        if (cyc >= cycles) { finish(); return; }
        const p = pattern[idx]; left = p.seconds; phaseEl.textContent = p.label; subEl.textContent = `Цикл ${cyc + 1} из ${cycles}`;
        const lbl = (p.label || "").toLowerCase(); const target = lbl.includes("вдох") ? 1 : lbl.includes("выдох") ? 0.55 : null;
        if (target != null) { orb.style.transition = `transform ${p.seconds}s linear`; orb.style.transform = `scale(${target})`; }
        num.textContent = left;
      }
      function finish() { clearInterval(iv); beep(560); haptic(30); setTimeout(advance, 400); }
      nextPhase();
      iv = setInterval(() => { left--; if (left <= 0) { nextPhase(); return; } num.textContent = left; }, 1000);
      cleanup = () => clearInterval(iv);
    }

    function renderFinal(slide) {
      if (ctx.kind === "program" && slide.program) { slide.program.techniqueIds.forEach(markDone); markProgramDone(); }
      else if (slide.tech) { markDone(slide.tech.id); }
      const streak = computeStreak();
      const isProg = ctx.kind === "program";
      const isBar = ctx.tech && ctx.tech.id === "bar-shift";
      const action = getAction();
      root.innerHTML = `
        <div class="player-top"><button class="p-close" aria-label="Закрыть">✕</button><div class="p-progress"><i style="width:100%; --pcolor:${ctx.accent}"></i></div><div class="p-count">✓</div></div>
        <div class="done-screen">
          <div class="done-emoji">${isProg ? "🌅" : (isBar ? "📈" : (slide.tech ? slide.tech.emoji : "✅"))}</div>
          <h2>${isProg ? "Заряжен. Иди забирай" : (isBar ? "Планка сдвинута" : "Готово")}</h2>
          <p>${isBar ? `Новый уровень: ${esc(fmtMoney(goal.target))}. Пол не опускается.` : (isProg ? "Заявил — теперь подтверди. Шаг дня взят, вечером закрой его." : esc((slide.tech && slide.tech.title) || "") + " — отмечено.")}</p>
          ${action ? `<div class="done-action">🎯 ${esc(action)}</div>` : ""}
          ${streak > 0 ? `<div class="streak-pill">🔥 ${streak} ${plural(streak, "день", "дня", "дней")} подряд · чемпион не пропускает</div>` : ""}
          <button class="p-next" style="--pcolor:${ctx.accent}; max-width:280px; margin-top:22px">На главную</button>
        </div>`;
      beep(720, 0.18); haptic([15, 40, 15]);
      root.querySelector(".p-close").addEventListener("click", close);
      root.querySelector(".p-next").addEventListener("click", close);
    }

    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !root.hidden) close(); });
    return { openTechnique, openProgram, close, isOpen: () => !root.hidden };
  })();

  /* ═════════════════════════════════════════════════════════════════════════
     ПРОГРЕСС / СТАТИСТИКА
     ═════════════════════════════════════════════════════════════════════════ */
  function renderStats() {
    const tdy = todayKey();
    const streak = computeStreak();
    const closedToday = dayClosed(tdy);
    const activeDays = closedDaysCount();

    const mr = 42, mc = 2 * Math.PI * mr, ringPct = goalPct();
    let html = `
      <header class="greeting"><h1 class="hello">Прогресс</h1><div class="date">Деньги — цель, техники — средство</div></header>

      <div class="panel"><h3>Доход по месяцам · факт против планки</h3>${incomeChart()}</div>

      <div class="stat-ring-row">
        <div class="mini-ring"><svg viewBox="0 0 100 100"><circle class="mr-bg" cx="50" cy="50" r="${mr}" stroke-width="10"/><circle class="mr-fg" cx="50" cy="50" r="${mr}" stroke-width="10" stroke-dasharray="${mc}" stroke-dashoffset="${mc * (1 - ringPct / 100)}"/></svg><div class="mr-txt"><div class="mr-num">${ringPct}%</div><div class="mr-sub">месяц</div></div></div>
        <div class="sr-info"><h3>${fmtMoney(goal.fact)} из ${fmtMoney(goal.target)}</h3><p>${ringPct >= 100 ? "Планка взята. Это пол. Ставь следующую 📈" : `Осталось ${fmtMoney(Math.max(0, goal.target - goal.fact))} · ${daysLeftInMonth()} дн.`}</p></div>
      </div>

      <div class="stat-grid">
        <div class="stat-box ${streak > 0 && !closedToday ? "warn" : ""}"><div class="sb-num"><span class="fire">🔥</span> ${streak}</div><div class="sb-lbl">${streak > 0 && !closedToday ? "не рви цепочку сегодня" : plural(streak, "день", "дня", "дней") + " подряд"}</div></div>
        <div class="stat-box"><div class="sb-num">🏆 ${goal.monthsStreak}</div><div class="sb-lbl">${plural(goal.monthsStreak, "месяц", "месяца", "месяцев")} с закрытой целью</div></div>
        <div class="stat-box"><div class="sb-num">${activeDays}</div><div class="sb-lbl">${plural(activeDays, "закрытый шаг дня", "закрытых шага дня", "закрытых шагов дня")}</div></div>
        <div class="stat-box"><div class="sb-num">${fmtShort(goal.floor)}</div><div class="sb-lbl">текущий пол</div></div>
      </div>

      <div class="panel"><h3>Последние 7 дней · закрытые шаги</h3>${weekHTML()}</div>
      <div class="panel"><h3>Активность за ~15 недель</h3>${heatHTML()}<div class="heat-legend">меньше <span class="cell"></span><span class="cell l1"></span><span class="cell l2"></span><span class="cell l3"></span> больше</div></div>
      <div class="panel"><h3>Журнал ответов</h3>${journalHTML()}</div>`;
    app.innerHTML = html;
  }

  function incomeChart() {
    // собрать месяцы из лога + текущий
    const months = Object.keys(goal.log).sort();
    const data = months.map((mk) => ({ mk, plan: goal.log[mk].plan, fact: goal.log[mk].fact, closed: goal.log[mk].closed }));
    data.push({ mk: goal.monthKey, plan: goal.target, fact: goal.fact, closed: goal.fact >= goal.target, current: true });
    const show = data.slice(-6);
    const max = Math.max(1, ...show.map((d) => Math.max(d.plan, d.fact)));
    const cols = show.map((d) => {
      const fh = Math.round((d.fact / max) * 100);
      const ph = Math.round((d.plan / max) * 100);
      const ok = d.fact >= d.plan && d.plan > 0;
      return `<div class="mc-col ${d.current ? "cur" : ""}">
        <div class="mc-bars">
          <div class="mc-plan" style="bottom:${ph}%" title="план ${fmtShort(d.plan)}"></div>
          <div class="mc-fact ${ok ? "ok" : ""}" style="height:${Math.max(2, fh)}%"></div>
        </div>
        <div class="mc-val">${fmtShort(d.fact)}</div>
        <div class="mc-lbl">${esc(monthShort(d.mk))}</div>
      </div>`;
    }).join("");
    return `<div class="mchart">${cols}</div><div class="mc-legend"><span><i class="mc-dot ok"></i>факт ≥ планки</span><span><i class="mc-dot"></i>факт ниже</span><span><i class="mc-line"></i>планка</span></div>`;
  }

  function weekHTML() {
    const labels = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
    const tdy = keyOf(new Date()), days = [];
    for (let i = 6; i >= 0; i--) { const d = addDays(new Date(), -i); days.push({ k: keyOf(d), dow: (d.getDay() + 6) % 7 }); }
    return `<div class="week">${days.map((d) => {
      const closed = dayClosed(d.k);
      return `<div class="wd ${d.k === tdy ? "is-today" : ""}"><div class="wbar ${closed ? "" : "empty"}" style="height:${closed ? 100 : 0}%"></div><div class="wlbl">${labels[d.dow]}</div></div>`;
    }).join("")}</div>`;
  }

  function heatHTML() {
    const tdy = keyOf(new Date()), weeks = 15, start = addDays(new Date(), -(weeks * 7 - 1));
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const cells = [];
    for (let i = 0; i < weeks * 7 + 7; i++) {
      const d = addDays(start, i); if (d > new Date()) break;
      const k = keyOf(d), closed = dayClosed(k), n = doneCountFor(k);
      const lvl = closed ? "l3" : n >= 2 ? "l2" : n === 1 ? "l1" : "";
      cells.push(`<div class="cell ${lvl} ${k === tdy ? "today" : ""}" title="${k}"></div>`);
    }
    return `<div class="heat">${cells.join("")}</div>`;
  }

  function journalHTML() {
    const list = journal.filter((j) => j.techId !== "_day");
    if (!list.length) return `<div class="empty-note">Пока пусто. Пройди технику с полями — ответы появятся здесь.</div>`;
    return `<div class="journal">${list.slice(0, 20).map((j) => {
      const t = byId(j.techId);
      const lines = Object.values(j.values).filter((v) => v && v.trim()).map((v) => `<div class="jr-line">${esc(v)}</div>`).join("");
      if (!lines) return "";
      return `<div class="jr"><div class="jr-head"><span class="jr-title">${t ? t.emoji + " " + esc(t.title) : "Техника"}</span><span class="jr-date">${esc(shortDate(j.date))}</span></div>${lines}</div>`;
    }).join("")}</div>`;
  }
  function shortDate(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }); }

  /* ═════════════════════════════════════════════════════════════════════════
     НАСТРОЙКИ
     ═════════════════════════════════════════════════════════════════════════ */
  function renderSettings() {
    const notifState = ("Notification" in window) ? Notification.permission : "unsupported";
    const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    let html = `
      <header class="greeting"><h1 class="hello">Настройки</h1><div class="date">Под себя</div></header>

      <div class="set-group">
        <div class="set-row"><div class="sr-main"><div class="sr-title">Цель месяца</div><div class="sr-desc">${fmtMoney(goal.target)} · пол ${fmtShort(goal.floor)}</div></div>
          <button class="chip" id="edit-goal">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">План «если-то»</div><div class="sr-desc">${esc(goal.ifThen)}</div></div>
          <button class="chip" id="edit-ifthen">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Мои аффирмации</div><div class="sr-desc">${hasCustomAffirmations() ? `${getAffirmations().length} ${plural(getAffirmations().length, "своя", "свои", "своих")} · читаешь вслух в технике` : "образец — можно переписать под себя"}</div></div>
          <button class="chip" id="edit-affirm">Изменить</button></div>
      </div>

      <div class="set-group">
        <div class="set-row"><div class="sr-main"><div class="sr-title">Утреннее напоминание</div><div class="sr-desc">Пуш о том, что пора пройти утро</div></div>
          <label class="switch"><input type="checkbox" id="rem-on" ${settings.reminderOn ? "checked" : ""}><span class="sl"></span></label></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Время</div><div class="sr-desc">Когда напоминать</div></div>
          <input type="time" id="rem-time" value="${settings.reminderTime}"></div>
        <div class="set-row"><button class="btn-text sr-main" id="rem-test"><div class="sr-title">Проверить уведомление</div><div class="sr-desc">Статус: ${notifLabel(notifState)}</div></button></div>
      </div>

      <div class="set-group install-guide">
        <div class="set-row"><div class="sr-main"><div class="sr-title">${installed ? "Приложение установлено ✓" : "Установить на экран «Домой»"}</div>
          <div class="sr-desc">Без установки напоминания и ритуал держатся хуже.</div></div>
          ${deferredInstall ? `<button class="chip" id="btn-install">Установить</button>` : ""}</div>
        ${installed ? "" : `<div class="guide-steps">
          <div class="gs"><b>iPhone (Safari):</b> «Поделиться» ↑ → «На экран „Домой"».</div>
          <div class="gs"><b>Android (Chrome):</b> меню ⋮ → «Установить приложение» / «На главный экран».</div>
          <div class="gs"><b>Будильник:</b> продублируй утро системным будильником на ${esc(settings.reminderTime)} — пуши в браузере засыпают, будильник нет.</div>
        </div>`}
      </div>

      <div class="set-group">
        <div class="set-row"><div class="sr-main"><div class="sr-title">Тема</div><div class="sr-desc">Оформление</div></div>
          <select id="set-theme"><option value="auto" ${settings.theme === "auto" ? "selected" : ""}>Как в системе</option><option value="light" ${settings.theme === "light" ? "selected" : ""}>Светлая</option><option value="dark" ${settings.theme === "dark" ? "selected" : ""}>Тёмная</option></select></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Звук</div><div class="sr-desc">Сигнал в конце таймера</div></div>
          <label class="switch"><input type="checkbox" id="set-sound" ${settings.sound ? "checked" : ""}><span class="sl"></span></label></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Вибрация</div><div class="sr-desc">Отклик на действия</div></div>
          <label class="switch"><input type="checkbox" id="set-vibrate" ${settings.vibrate ? "checked" : ""}><span class="sl"></span></label></div>
      </div>

      <div class="set-group"><div class="set-row"><button class="btn-text sr-main btn-danger" id="btn-reset"><div class="sr-title">Сбросить прогресс</div><div class="sr-desc">Удалить историю, журнал, стрик и цель</div></button></div></div>
      <div class="app-foot">Утро — ритуал · работает офлайн · данные только на этом устройстве</div>`;
    app.innerHTML = html;

    document.getElementById("edit-goal").addEventListener("click", editGoalSheet);
    document.getElementById("edit-ifthen").addEventListener("click", editIfThenSheet);
    document.getElementById("edit-affirm").addEventListener("click", () => openAffirmEditor(renderSettings));
    document.getElementById("rem-on").addEventListener("change", onReminderToggle);
    document.getElementById("rem-time").addEventListener("change", (e) => { settings.reminderTime = e.target.value; saveSettings(); scheduleReminder(); renderSettings(); toast("Время сохранено"); });
    document.getElementById("rem-test").addEventListener("click", testNotification);
    document.getElementById("set-theme").addEventListener("change", (e) => { settings.theme = e.target.value; saveSettings(); applyTheme(); });
    document.getElementById("set-sound").addEventListener("change", (e) => { settings.sound = e.target.checked; saveSettings(); if (e.target.checked) beep(); });
    document.getElementById("set-vibrate").addEventListener("change", (e) => { settings.vibrate = e.target.checked; saveSettings(); haptic(); });
    document.getElementById("btn-install")?.addEventListener("click", doInstall);
    document.getElementById("btn-reset").addEventListener("click", doReset);
  }

  function editGoalSheet() {
    openModal(`
      <div class="sheet-grip"></div><h2 class="sheet-h">Цель месяца</h2>
      <label class="field"><span class="field-cap">Планка, ₽</span><input id="eg-target" class="money-inp" inputmode="numeric" value="${goal.target.toLocaleString("ru-RU")}"></label>
      ${goal.floor > 0 ? `<div class="sheet-sub">Достигнутый пол: ${fmtMoney(goal.floor)}. Планка ниже него — шаг назад.</div>` : ""}
      <button class="sheet-btn" id="eg-go">Сохранить</button>
    `, (wrap, close) => {
      const inp = wrap.querySelector("#eg-target");
      inp.addEventListener("input", () => { const v = parseMoney(inp.value); inp.value = v ? v.toLocaleString("ru-RU") : ""; });
      wrap.querySelector("#eg-go").addEventListener("click", () => {
        const v = parseMoney(inp.value);
        if (goal.floor > 0 && v < goal.floor && !confirm(`Планка ниже достигнутого (${fmtMoney(goal.floor)}). Всё равно сохранить?`)) return;
        setTarget(v); close(); renderSettings(); toast("Цель обновлена");
      });
    });
  }
  function editIfThenSheet() {
    openModal(`
      <div class="sheet-grip"></div><h2 class="sheet-h">План «если-то»</h2>
      <p class="sheet-sub">Показывается в момент фиксации победы — когда тянет сбавить.</p>
      <label class="field"><span class="field-cap">Формула</span><textarea id="eit" rows="4" class="ta">${esc(goal.ifThen)}</textarea></label>
      <button class="sheet-btn" id="eit-go">Сохранить</button>
    `, (wrap, close) => {
      wrap.querySelector("#eit-go").addEventListener("click", () => { goal.ifThen = wrap.querySelector("#eit").value.trim() || DEFAULT_IFTHEN; saveGoal(); close(); renderSettings(); toast("План сохранён"); });
    });
  }

  function notifLabel(s) { return { granted: "разрешены", denied: "запрещены в браузере", default: "не запрошены", unsupported: "не поддерживаются" }[s] || s; }
  async function onReminderToggle(e) {
    const on = e.target.checked;
    if (on && "Notification" in window) {
      let p = Notification.permission; if (p === "default") p = await Notification.requestPermission();
      if (p !== "granted") { e.target.checked = false; settings.reminderOn = false; saveSettings(); toast("Разреши уведомления в браузере"); renderSettings(); return; }
    }
    settings.reminderOn = on; saveSettings(); scheduleReminder(); toast(on ? "Напоминание включено" : "Напоминание выключено");
  }
  async function testNotification() {
    if (!("Notification" in window)) { toast("Браузер не поддерживает уведомления"); return; }
    let p = Notification.permission; if (p === "default") p = await Notification.requestPermission();
    if (p !== "granted") { toast("Уведомления не разрешены"); renderSettings(); return; }
    showNotif("Вставай. Уровень сам себя не удержит 🥊", "15 минут: спасибо, заявление, кино дня, один шаг."); toast("Отправлено"); renderSettings();
  }
  async function showNotif(title, body) {
    try { const reg = await navigator.serviceWorker?.ready; if (reg && reg.showNotification) { reg.showNotification(title, { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "mr-morning" }); return; } } catch {}
    try { new Notification(title, { body, icon: "icons/icon-192.png" }); } catch {}
  }
  let reminderTimer = null;
  function scheduleReminder() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    if (!settings.reminderOn || !("Notification" in window) || Notification.permission !== "granted") return;
    const [h, m] = settings.reminderTime.split(":").map(Number);
    const now = new Date(), next = new Date(); next.setHours(h, m, 0, 0); if (next <= now) next.setDate(next.getDate() + 1);
    reminderTimer = setTimeout(() => { if (doneCountFor(todayKey()) === 0) showNotif("Вставай. Уровень сам себя не удержит 🥊", "15 минут: спасибо, заявление, кино дня, один шаг."); scheduleReminder(); }, Math.min(next - now, 2 ** 31 - 1));
  }
  function doReset() {
    if (!confirm("Удалить весь прогресс, журнал, стрик и цель? Это необратимо.")) return;
    history = {}; journal = []; goal = null; saveHistory(); saveJournal(); localStorage.removeItem(K.goal);
    ensureGoal(); toast("Сброшено"); go("home");
  }

  /* ── Установка PWA ──────────────────────────────────────────────────────── */
  let deferredInstall = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; if (currentView === "settings") renderSettings(); });
  async function doInstall() {
    if (!deferredInstall) { toast("Открой меню браузера → добавь на экран «Домой»"); return; }
    deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch {} deferredInstall = null; renderSettings();
  }

  /* ═════════════════════════════════════════════════════════════════════════
     РОУТЕР
     ═════════════════════════════════════════════════════════════════════════ */
  let currentView = "home";
  function render_current_view() {
    rolloverGoal();
    if (currentView === "home") renderHome();
    else if (currentView === "stats") renderStats();
    else if (currentView === "settings") renderSettings();
    window.scrollTo(0, 0);
  }
  function go(view) {
    currentView = view;
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-current", t.dataset.view === view ? "true" : "false"));
    render_current_view();
  }
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { haptic(8); go(t.dataset.view); }));

  /* ── Старт ──────────────────────────────────────────────────────────────── */
  applyTheme();
  ensureGoal();
  go("home");
  scheduleReminder();
  if (!goal.onboarded) setTimeout(onboard, 300);

  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !Player.isOpen()) render_current_view(); });
})();
