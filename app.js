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
  const K = { settings: "mr.settings", history: "mr.history", journal: "mr.journal" };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const defaults = { theme: "auto", reminderOn: false, reminderTime: "07:30", sound: true, vibrate: true };
  let settings = Object.assign({}, defaults, read(K.settings, {}));
  let history  = read(K.history, {});   // { 'YYYY-MM-DD': { done:{techId:ts}, program:ts } }
  let journal  = read(K.journal, []);   // [{date, techId, values, ts}] newest first

  const saveSettings = () => write(K.settings, settings);
  const saveHistory  = () => write(K.history, history);
  const saveJournal  = () => write(K.journal, journal);

  /* ── Даты ───────────────────────────────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, "0");
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

  function dayRec(k) { return history[k] || (history[k] = { done: {}, program: 0 }); }
  function isDone(techId, k = todayKey()) { return !!(history[k] && history[k].done && history[k].done[techId]); }
  function doneCountFor(k) { const r = history[k]; return r && r.done ? Object.keys(r.done).length : 0; }

  function markDone(techId) {
    const r = dayRec(todayKey());
    if (!r.done[techId]) { r.done[techId] = Date.now(); saveHistory(); }
  }
  function markProgramDone() { dayRec(todayKey()).program = Date.now(); saveHistory(); }

  function computeStreak() {
    let n = 0;
    let cur = new Date();
    if (doneCountFor(todayKey()) === 0) cur = addDays(cur, -1); // сегодня ещё не делал — считаем до вчера
    while (doneCountFor(keyOf(cur)) > 0) { n++; cur = addDays(cur, -1); }
    return n;
  }
  function totalSessions() {
    let n = 0;
    for (const k in history) n += doneCountFor(k);
    return n;
  }

  /* ── Журнал ответов ─────────────────────────────────────────────────────── */
  function saveAnswers(techId, values) {
    const hasAny = Object.values(values).some((v) => v && v.trim());
    if (!hasAny) return;
    journal.unshift({ date: todayKey(), techId, values, ts: Date.now() });
    if (journal.length > 300) journal.length = 300;
    saveJournal();
  }
  function lastAnswers(techId) {
    const e = journal.find((j) => j.techId === techId);
    return e ? e.values : null;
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
    return s;
  }
  const briefSteps = (steps) => steps.filter((st) => st.type !== "example" && st.type !== "research");
  function programSteps(prog) {
    return prog.techniqueIds.flatMap((id) => { const t = byId(id); return t ? briefSteps(t.steps) : []; });
  }
  const fmtMin = (sec) => `~${Math.max(1, Math.round(sec / 60))} мин`;

  /* ── Мелкие утилиты UI ──────────────────────────────────────────────────── */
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
    toastTimer = setTimeout(() => { el.classList.remove("show"); setTimeout(() => (el.hidden = true), 300); }, 2200);
  }
  function haptic(ms = 12) { if (settings.vibrate && navigator.vibrate) { try { navigator.vibrate(ms); } catch {} } }

  // короткий звуковой сигнал (окончание таймера)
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
    if (h < 5) return "Доброй ночи";
    if (h < 12) return "Доброе утро";
    if (h < 18) return "Добрый день";
    return "Добрый вечер";
  }
  function prettyDate(k) {
    const [y, m, d] = k.split("-").map(Number);
    const s = new Date(y, m - 1, d).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    return s.charAt(0).toUpperCase() + s.slice(1);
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
      </header>`;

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

    // Разделы
    for (const sec of SECTIONS) {
      const items = TECHNIQUES.filter((t) => t.section === sec.id);
      if (!items.length) continue;
      html += `
      <section class="section">
        <div class="section-head">
          <span class="s-emoji">${sec.emoji}</span>
          <h3>${esc(sec.title)}</h3>
          <span class="s-hint">${esc(sec.hint)}</span>
        </div>
        <div class="t-list">
          ${items.map((t) => techniqueCard(t, tdy)).join("")}
        </div>
      </section>`;
    }

    html += `<div class="app-foot">12 техник · собрано для твоего утра</div>`;
    app.innerHTML = html;

    app.querySelector("[data-program]")?.addEventListener("click", (e) => {
      const p = PROGRAMS.find((x) => x.id === e.currentTarget.dataset.program);
      if (p) Player.openProgram(p);
    });
    app.querySelectorAll("[data-tech]").forEach((el) =>
      el.addEventListener("click", () => { const t = byId(el.dataset.tech); if (t) Player.openTechnique(t); })
    );
  }

  function techniqueCard(t, k) {
    const done = isDone(t.id, k);
    return `
      <button class="card ${done ? "is-done" : ""}" data-tech="${t.id}" style="--tcolor:${t.accent}">
        <span class="t-ico">${t.emoji}</span>
        <span class="t-body">
          <span class="t-title">${esc(t.title)}</span>
          <span class="t-when">${esc(t.when)}</span>
        </span>
        ${done ? `<span class="check-dot">${CHK}</span>` : `<span class="t-go">${CHEVRON}</span>`}
      </button>`;
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ПЛЕЕР ТЕХНИКИ / ПРОГРАММЫ
     ═════════════════════════════════════════════════════════════════════════ */
  const Player = (function () {
    const root = document.getElementById("player");
    let slides = [];       // [{tech, step}] + финальный {final:true}
    let pos = 0;
    let ctx = null;        // { kind, title, accent, techIds:Set }
    let cleanup = null;    // функция остановки таймера/дыхания текущего шага

    function openTechnique(t) {
      ctx = { kind: "technique", title: t.title, accent: t.accent, techIds: new Set([t.id]) };
      slides = t.steps.map((step) => ({ tech: t, step }));
      slides.push({ final: true, tech: t });
      start();
    }

    function openProgram(prog) {
      ctx = { kind: "program", title: prog.title, accent: prog.accent, techIds: new Set(prog.techniqueIds), prog };
      slides = [];
      const ids = prog.techniqueIds.map(byId).filter(Boolean);
      ids.forEach((t, i) => {
        slides.push({ transition: true, tech: t, pos: { i: i + 1, n: ids.length } });
        briefSteps(t.steps).forEach((step) => slides.push({ tech: t, step, prog: true }));
      });
      slides.push({ final: true, program: prog });
      start();
    }

    function start() {
      pos = 0;
      root.hidden = false;
      document.body.style.overflow = "hidden";
      render();
    }

    function close() {
      stopStep();
      root.hidden = true;
      document.body.style.overflow = "";
      root.innerHTML = "";
      render_current_view(); // обновить главную/статистику (отметки)
    }

    function stopStep() { if (cleanup) { try { cleanup(); } catch {} cleanup = null; } }

    function advance() {
      stopStep();
      // сохранить ответы, если текущий шаг — prompt
      if (pos < slides.length) pos++;
      haptic(10);
      render();
    }

    function render() {
      stopStep();
      const total = slides.length;
      const progPct = Math.round((pos / (total - 1)) * 100);
      const accent = ctx.accent;
      const slide = slides[pos];

      // финал
      if (slide && slide.final) { renderFinal(slide); return; }

      const kicker = ctx.kind === "program"
        ? `<span class="k-emoji">${slide.tech.emoji}</span> ${esc(ctx.title)}${slide.pos || curTechPos() ? ` · ${curTechPos()}` : ""}`
        : `<span class="k-emoji">${slide.tech.emoji}</span> ${esc(slide.tech.title)}`;

      let stage = "", footLabel = "Дальше", footGhost = false;

      if (slide.transition) {
        stage = stageTransition(slide);
        footLabel = "Начать технику";
      } else {
        const r = stageForStep(slide.step, slide.tech);
        stage = r.html; footLabel = r.footLabel || footLabel; footGhost = !!r.footGhost;
      }

      const isLastContent = pos === slides.length - 2; // перед финалом
      if (isLastContent && footLabel === "Дальше") footLabel = ctx.kind === "program" ? "Завершить утро" : "Готово";

      root.innerHTML = `
        <div class="player-top">
          <button class="p-close" aria-label="Закрыть">✕</button>
          <div class="p-progress"><i style="width:${progPct}%; --pcolor:${accent}"></i></div>
          <div class="p-count">${Math.min(pos + 1, total - 1)}/${total - 1}</div>
        </div>
        <div class="p-scroll">
          <div class="p-stage step-anim" style="--pcolor:${accent}">
            <div class="p-kicker">${kicker}</div>
            ${stage}
          </div>
        </div>
        <div class="p-foot" style="--pcolor:${accent}">
          <button class="p-next ${footGhost ? "ghost" : ""}">${footLabel}</button>
          ${slide.step && (slide.step.type === "timer" || slide.step.type === "breath")
            ? `<button class="p-skip">Пропустить</button>` : ""}
        </div>`;

      root.querySelector(".p-close").addEventListener("click", close);
      const nextBtn = root.querySelector(".p-next");
      nextBtn.addEventListener("click", () => {
        if (slide.step && slide.step.type === "prompt") collectAnswers(slide);
        advance();
      });
      root.querySelector(".p-skip")?.addEventListener("click", advance);

      // активаторы шагов (таймер/дыхание)
      if (!slide.transition && slide.step) {
        if (slide.step.type === "timer") runTimer(slide.step);
        else if (slide.step.type === "breath") runBreath(slide.step);
        else if (slide.step.type === "prompt") setTimeout(() => root.querySelector(".fields textarea,.fields input")?.focus(), 350);
      }
    }

    function curTechPos() {
      if (ctx.kind !== "program") return "";
      const ids = ctx.prog.techniqueIds;
      // найти индекс техники текущего слайда
      let idx = 0; for (let i = pos; i >= 0; i--) { if (slides[i].transition) { idx = slides[i].pos.i; break; } }
      return `${idx}/${ids.length}`;
    }

    /* ── Рендер содержимого по типу шага ──────────────────────────────────── */
    function stageTransition(slide) {
      const t = slide.tech;
      return `
        <h1 class="p-h1">${esc(t.title)}</h1>
        <p class="p-lead">${esc(t.tagline)}</p>
        <div style="margin-top:auto"></div>`;
    }

    function stageForStep(step, tech) {
      switch (step.type) {
        case "intro":
          return { html: `<h1 class="p-h1">${esc(tech.title)}</h1><p class="p-body-txt">${esc(step.body)}</p>` };

        case "text":
          return { html: `${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}<p class="p-body-txt">${esc(step.body)}</p>` };

        case "scheme": {
          const cards = step.cards.map((c, i) => `
            <div class="sc"><span class="sc-num">${i + 1}</span>
              <div class="sc-label">${esc(c.label)}</div>
              <div class="sc-text">${esc(c.text)}</div></div>`).join("");
          return { html: `
            <h1 class="p-h1">${esc(step.title || "Схема действия")}</h1>
            <div class="scheme">${cards}</div>
            ${step.note ? `<div class="scheme-note">${esc(step.note)}</div>` : ""}` };
        }

        case "example":
          return { html: `
            <h1 class="p-h1">Как это выглядит</h1>
            <div class="quote">
              ${step.meta ? `<div class="q-meta">${esc(step.meta)}</div>` : ""}
              <div class="q-body">${esc(step.body)}</div>
            </div>` };

        case "try":
          return { html: `
            <h1 class="p-h1">${esc(step.title || "Попробуй")}</h1>
            <div class="try-card"><div class="ty-body">${esc(step.body)}</div></div>` };

        case "research":
          return { html: `
            <h1 class="p-h1">${esc(step.title || "Что показало исследование")}</h1>
            <div class="study">
              ${step.subtitle ? `<div class="st-sub">${esc(step.subtitle)}</div>` : ""}
              <div class="st-body">${esc(step.body)}</div>
              ${step.chart ? chartHTML(step.chart) : ""}
              ${step.source ? `<div class="st-source">Источник: <b>${esc(step.source)}</b></div>` : ""}
            </div>` };

        case "timer":
          return { html: timerHTML(step), footLabel: "Дальше", footGhost: true };

        case "breath":
          return { html: breathHTML(step), footLabel: "Дальше", footGhost: true };

        case "prompt": {
          const prev = lastAnswers(tech.id) || {};
          const fields = step.fields.map((f) => `
            <div class="field">
              <textarea rows="2" data-fid="${f.id}" placeholder="${esc(f.placeholder)}">${esc(prev[f.id] || "")}</textarea>
            </div>`).join("");
          return { html: `
            <h1 class="p-h1">${esc(step.title)}</h1>
            ${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}
            <div class="fields">${fields}</div>`, footLabel: "Сохранить и дальше" };
        }

        default:
          return { html: `<p class="p-body-txt">${esc(step.body || "")}</p>` };
      }
    }

    function chartHTML(ch) {
      const span = (ch.max - ch.min) || 1;
      const bars = ch.items.map((it) => {
        const pct = Math.max(2, Math.min(100, ((it.value - ch.min) / span) * 100));
        return `
          <div class="bar ${it.highlight ? "hi" : ""}">
            <div class="bar-top"><span class="bar-label">${esc(it.label)}</span><span class="bar-val">${esc(it.display ?? it.value)}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          </div>`;
      }).join("");
      return `<div class="chart"><div class="ch-title">${esc(ch.title)}</div>${bars}${ch.note ? `<div class="ch-note">${esc(ch.note)}</div>` : ""}</div>`;
    }

    function collectAnswers(slide) {
      const values = {};
      root.querySelectorAll(".fields [data-fid]").forEach((el) => { values[el.dataset.fid] = el.value.trim(); });
      saveAnswers(slide.tech.id, values);
    }

    /* ── Таймер ───────────────────────────────────────────────────────────── */
    const R = 104, CIRC = 2 * Math.PI * R;
    function timerHTML(step) {
      return `
        <div class="timer-wrap">
          <div class="ring">
            <svg viewBox="0 0 240 240">
              <circle class="ring-bg" cx="120" cy="120" r="${R}" stroke-width="14"/>
              <circle class="ring-fg" cx="120" cy="120" r="${R}" stroke-width="14"
                      stroke-dasharray="${CIRC}" stroke-dashoffset="0"/>
            </svg>
            <div class="ring-mid">
              <div class="ring-time">${fmtClock(step.seconds)}</div>
              <div class="ring-label">${esc(step.label || "")}</div>
            </div>
          </div>
          ${step.hint ? `<div class="timer-hint">${esc(step.hint)}</div>` : ""}
          <div class="timer-ctrls"><button data-act="pause">Пауза</button></div>
        </div>`;
    }
    const fmtClock = (s) => { const m = Math.floor(s / 60); return m ? `${m}:${pad(s % 60)}` : String(s); };

    function runTimer(step) {
      const total = step.seconds;
      let left = total, paused = false;
      const fg = root.querySelector(".ring-fg");
      const timeEl = root.querySelector(".ring-time");
      const pauseBtn = root.querySelector('[data-act="pause"]');
      const tick = () => {
        fg.style.strokeDashoffset = String(CIRC * (1 - left / total));
        timeEl.textContent = fmtClock(left);
      };
      tick();
      const iv = setInterval(() => {
        if (paused) return;
        left--;
        if (left <= 0) { clearInterval(iv); tick(); beep(); haptic([20, 60, 20]); setTimeout(advance, 450); return; }
        tick();
      }, 1000);
      pauseBtn?.addEventListener("click", () => {
        paused = !paused; pauseBtn.textContent = paused ? "Продолжить" : "Пауза";
      });
      cleanup = () => clearInterval(iv);
    }

    /* ── Дыхание ──────────────────────────────────────────────────────────── */
    function breathHTML(step) {
      return `
        <div class="breath-wrap">
          <div class="breath-orb" id="orb" style="transform:scale(.55)"><span id="orbnum"></span></div>
          <div class="breath-phase" id="bphase">Приготовься…</div>
          <div class="breath-sub" id="bsub">Цикл 1 из ${step.cycles || 1}</div>
        </div>`;
    }
    function runBreath(step) {
      const pattern = step.pattern || [];
      const cycles = step.cycles || 1;
      const orb = root.querySelector("#orb"), num = root.querySelector("#orbnum");
      const phaseEl = root.querySelector("#bphase"), subEl = root.querySelector("#bsub");
      let cyc = 0, idx = -1, left = 0, iv, started = false;

      function nextPhase() {
        idx++;
        if (idx >= pattern.length) { idx = 0; cyc++; }
        if (cyc >= cycles) { finish(); return; }
        const p = pattern[idx];
        left = p.seconds;
        phaseEl.textContent = p.label;
        subEl.textContent = `Цикл ${cyc + 1} из ${cycles}`;
        const lbl = (p.label || "").toLowerCase();
        const target = lbl.includes("вдох") ? 1 : lbl.includes("выдох") ? 0.55 : null;
        if (target != null) { orb.style.transition = `transform ${p.seconds}s linear`; orb.style.transform = `scale(${target})`; }
        num.textContent = left;
      }
      function finish() { clearInterval(iv); beep(560); haptic(30); setTimeout(advance, 400); }

      nextPhase();
      iv = setInterval(() => {
        left--;
        if (left <= 0) { nextPhase(); return; }
        num.textContent = left;
      }, 1000);
      cleanup = () => clearInterval(iv);
    }

    /* ── Финал ────────────────────────────────────────────────────────────── */
    function renderFinal(slide) {
      // отметить выполнение
      if (ctx.kind === "program" && slide.program) {
        slide.program.techniqueIds.forEach(markDone);
        markProgramDone();
      } else if (slide.tech) {
        markDone(slide.tech.id);
      }
      const streak = computeStreak();
      const isProg = ctx.kind === "program";
      root.innerHTML = `
        <div class="player-top">
          <button class="p-close" aria-label="Закрыть">✕</button>
          <div class="p-progress"><i style="width:100%; --pcolor:${ctx.accent}"></i></div>
          <div class="p-count">✓</div>
        </div>
        <div class="done-screen">
          <div class="done-emoji">${isProg ? "🌅" : (slide.tech ? slide.tech.emoji : "✅")}</div>
          <h2>${isProg ? "Утро пройдено" : "Готово"}</h2>
          <p>${isProg ? "Пять техник за спиной. Хорошего дня." : esc((slide.tech && slide.tech.title) || "") + " — отмечено."}</p>
          ${streak > 0 ? `<div class="streak-pill">🔥 ${streak} ${plural(streak, "день", "дня", "дней")} подряд</div>` : ""}
          <button class="p-next" style="--pcolor:${ctx.accent}; max-width:280px; margin-top:22px">На главную</button>
        </div>`;
      beep(720, 0.18); haptic([15, 40, 15]);
      root.querySelector(".p-close").addEventListener("click", close);
      root.querySelector(".p-next").addEventListener("click", close);
    }

    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !root.hidden) close(); });

    return { openTechnique, openProgram, close, isOpen: () => !root.hidden };
  })();

  function plural(n, a, b, c) {
    const m = n % 100, d = n % 10;
    if (m >= 11 && m <= 14) return c;
    if (d === 1) return a;
    if (d >= 2 && d <= 4) return b;
    return c;
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ПРОГРЕСС / СТАТИСТИКА
     ═════════════════════════════════════════════════════════════════════════ */
  function renderStats() {
    const tdy = todayKey();
    const streak = computeStreak();
    const total = totalSessions();
    const progN = PROGRAMS[0] ? PROGRAMS[0].techniqueIds.length : 0;
    const todayN = doneCountFor(tdy);
    const ringPct = progN ? Math.min(100, Math.round((PROGRAMS[0].techniqueIds.filter((id) => isDone(id, tdy)).length / progN) * 100)) : 0;

    // активных дней
    const activeDays = Object.keys(history).filter((k) => doneCountFor(k) > 0).length;

    const mr = 42, mc = 2 * Math.PI * mr;
    let html = `
      <header class="greeting"><h1 class="hello">Прогресс</h1><div class="date">Твой утренний ритм</div></header>

      <div class="stat-ring-row">
        <div class="mini-ring">
          <svg viewBox="0 0 100 100">
            <circle class="mr-bg" cx="50" cy="50" r="${mr}" stroke-width="10"/>
            <circle class="mr-fg" cx="50" cy="50" r="${mr}" stroke-width="10" stroke-dasharray="${mc}" stroke-dashoffset="${mc * (1 - ringPct / 100)}"/>
          </svg>
          <div class="mr-txt"><div class="mr-num">${ringPct}%</div><div class="mr-sub">утро</div></div>
        </div>
        <div class="sr-info">
          <h3>Сегодня: ${todayN} ${plural(todayN, "техника", "техники", "техник")}</h3>
          <p>${ringPct >= 100 ? "Утренняя программа пройдена 🌅" : "Открой «Утро · 15 минут», чтобы закрыть день"}</p>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-box"><div class="sb-num"><span class="fire">🔥</span> ${streak}</div><div class="sb-lbl">${plural(streak, "день", "дня", "дней")} подряд</div></div>
        <div class="stat-box"><div class="sb-num">${total}</div><div class="sb-lbl">техник пройдено</div></div>
        <div class="stat-box"><div class="sb-num">${activeDays}</div><div class="sb-lbl">активных дней</div></div>
        <div class="stat-box"><div class="sb-num">${journal.length}</div><div class="sb-lbl">записей в журнале</div></div>
      </div>

      <div class="panel">
        <h3>Последние 7 дней</h3>
        ${weekHTML()}
      </div>

      <div class="panel">
        <h3>Активность за ~15 недель</h3>
        ${heatHTML()}
        <div class="heat-legend">меньше
          <span class="cell"></span><span class="cell l1"></span><span class="cell l2"></span><span class="cell l3"></span>
        больше</div>
      </div>

      <div class="panel">
        <h3>Журнал ответов</h3>
        ${journalHTML()}
      </div>`;
    app.innerHTML = html;
  }

  function weekHTML() {
    const labels = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
    const tdy = keyOf(new Date());
    const days = [];
    for (let i = 6; i >= 0; i--) { const d = addDays(new Date(), -i); days.push({ k: keyOf(d), dow: (d.getDay() + 6) % 7 }); }
    const max = Math.max(1, ...days.map((d) => doneCountFor(d.k)));
    return `<div class="week">${days.map((d) => {
      const n = doneCountFor(d.k);
      const h = n ? Math.max(10, Math.round((n / max) * 100)) : 0;
      return `<div class="wd ${d.k === tdy ? "is-today" : ""}">
        <div class="wbar ${n ? "" : "empty"}" style="height:${h}%"></div>
        <div class="wlbl">${labels[d.dow]}</div></div>`;
    }).join("")}</div>`;
  }

  function heatHTML() {
    const tdy = keyOf(new Date());
    // начать с понедельника ~15 недель назад
    const weeks = 15;
    const start = addDays(new Date(), -(weeks * 7 - 1));
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // выровнять на понедельник
    const cells = [];
    for (let i = 0; i < weeks * 7 + 7; i++) {
      const d = addDays(start, i);
      if (d > new Date()) break;
      const k = keyOf(d);
      const n = doneCountFor(k);
      const lvl = n === 0 ? "" : n <= 1 ? "l1" : n <= 3 ? "l2" : "l3";
      cells.push(`<div class="cell ${lvl} ${k === tdy ? "today" : ""}" title="${k}: ${n}"></div>`);
    }
    return `<div class="heat">${cells.join("")}</div>`;
  }

  function journalHTML() {
    if (!journal.length) return `<div class="empty-note">Пока пусто. Пройди технику с полями — ответы появятся здесь.</div>`;
    return `<div class="journal">${journal.slice(0, 20).map((j) => {
      const t = byId(j.techId);
      const lines = Object.values(j.values).filter((v) => v && v.trim())
        .map((v) => `<div class="jr-line">${esc(v)}</div>`).join("");
      if (!lines) return "";
      return `<div class="jr">
        <div class="jr-head"><span class="jr-title">${t ? t.emoji + " " + esc(t.title) : "Техника"}</span><span class="jr-date">${esc(shortDate(j.date))}</span></div>
        ${lines}</div>`;
    }).join("")}</div>`;
  }
  function shortDate(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }); }

  /* ═════════════════════════════════════════════════════════════════════════
     НАСТРОЙКИ
     ═════════════════════════════════════════════════════════════════════════ */
  function renderSettings() {
    const notifState = ("Notification" in window) ? Notification.permission : "unsupported";
    let html = `
      <header class="greeting"><h1 class="hello">Настройки</h1><div class="date">Под себя</div></header>

      <div class="set-group">
        <div class="set-row">
          <div class="sr-main"><div class="sr-title">Утреннее напоминание</div>
            <div class="sr-desc">Пуш о том, что пора пройти утро</div></div>
          <label class="switch"><input type="checkbox" id="rem-on" ${settings.reminderOn ? "checked" : ""}><span class="sl"></span></label>
        </div>
        <div class="set-row">
          <div class="sr-main"><div class="sr-title">Время</div><div class="sr-desc">Когда напоминать</div></div>
          <input type="time" id="rem-time" value="${settings.reminderTime}">
        </div>
        <div class="set-row">
          <button class="btn-text sr-main" id="rem-test"><div class="sr-title">Проверить уведомление</div>
            <div class="sr-desc">Статус: ${notifLabel(notifState)}</div></button>
        </div>
      </div>
      <div class="app-foot" style="text-align:left; margin-top:10px">
        Пуши срабатывают, пока приложение открыто или недавно использовалось. Для гарантированного
        сигнала продублируй его системным будильником. Установка на экран «Домой» повышает надёжность.
      </div>

      <div class="set-group">
        <div class="set-row">
          <div class="sr-main"><div class="sr-title">Тема</div><div class="sr-desc">Оформление</div></div>
          <select id="set-theme">
            <option value="auto"  ${settings.theme === "auto" ? "selected" : ""}>Как в системе</option>
            <option value="light" ${settings.theme === "light" ? "selected" : ""}>Светлая</option>
            <option value="dark"  ${settings.theme === "dark" ? "selected" : ""}>Тёмная</option>
          </select>
        </div>
        <div class="set-row">
          <div class="sr-main"><div class="sr-title">Звук</div><div class="sr-desc">Сигнал в конце таймера</div></div>
          <label class="switch"><input type="checkbox" id="set-sound" ${settings.sound ? "checked" : ""}><span class="sl"></span></label>
        </div>
        <div class="set-row">
          <div class="sr-main"><div class="sr-title">Вибрация</div><div class="sr-desc">Отклик на действия</div></div>
          <label class="switch"><input type="checkbox" id="set-vibrate" ${settings.vibrate ? "checked" : ""}><span class="sl"></span></label>
        </div>
      </div>

      <div class="set-group" id="install-group" ${deferredInstall ? "" : 'style="display:none"'}>
        <div class="set-row">
          <button class="btn-text sr-main" id="btn-install"><div class="sr-title">Установить приложение</div>
            <div class="sr-desc">Добавить на экран «Домой»</div></button>
        </div>
      </div>

      <div class="set-group">
        <div class="set-row">
          <button class="btn-text sr-main btn-danger" id="btn-reset"><div class="sr-title">Сбросить прогресс</div>
            <div class="sr-desc">Удалить историю, журнал и стрик</div></button>
        </div>
      </div>

      <div class="app-foot">Утро — ритуал · работает офлайн · данные хранятся только на этом устройстве</div>`;
    app.innerHTML = html;

    document.getElementById("rem-on").addEventListener("change", onReminderToggle);
    document.getElementById("rem-time").addEventListener("change", (e) => { settings.reminderTime = e.target.value; saveSettings(); scheduleReminder(); toast("Время сохранено"); });
    document.getElementById("rem-test").addEventListener("click", testNotification);
    document.getElementById("set-theme").addEventListener("change", (e) => { settings.theme = e.target.value; saveSettings(); applyTheme(); });
    document.getElementById("set-sound").addEventListener("change", (e) => { settings.sound = e.target.checked; saveSettings(); if (e.target.checked) beep(); });
    document.getElementById("set-vibrate").addEventListener("change", (e) => { settings.vibrate = e.target.checked; saveSettings(); haptic(); });
    document.getElementById("btn-install")?.addEventListener("click", doInstall);
    document.getElementById("btn-reset").addEventListener("click", doReset);
  }

  function notifLabel(s) {
    return { granted: "разрешены", denied: "запрещены в браузере", default: "не запрошены", unsupported: "не поддерживаются" }[s] || s;
  }

  async function onReminderToggle(e) {
    const on = e.target.checked;
    if (on && "Notification" in window) {
      let p = Notification.permission;
      if (p === "default") p = await Notification.requestPermission();
      if (p !== "granted") { e.target.checked = false; settings.reminderOn = false; saveSettings(); toast("Разреши уведомления в браузере"); renderSettings(); return; }
    }
    settings.reminderOn = on; saveSettings();
    scheduleReminder();
    toast(on ? "Напоминание включено" : "Напоминание выключено");
  }

  async function testNotification() {
    if (!("Notification" in window)) { toast("Браузер не поддерживает уведомления"); return; }
    let p = Notification.permission;
    if (p === "default") p = await Notification.requestPermission();
    if (p !== "granted") { toast("Уведомления не разрешены"); renderSettings(); return; }
    showNotif("Доброе утро 🌅", "Пора пройти утренние техники — 15 минут.");
    toast("Отправлено");
    renderSettings();
  }

  async function showNotif(title, body) {
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg && reg.showNotification) {
        reg.showNotification(title, { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "mr-morning" });
        return;
      }
    } catch {}
    try { new Notification(title, { body, icon: "icons/icon-192.png" }); } catch {}
  }

  let reminderTimer = null;
  function scheduleReminder() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    if (!settings.reminderOn || !("Notification" in window) || Notification.permission !== "granted") return;
    const [h, m] = settings.reminderTime.split(":").map(Number);
    const now = new Date();
    const next = new Date(); next.setHours(h, m, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    const ms = next - now;
    // setTimeout надёжен только пока вкладка жива; это разумный максимум без сервера пушей
    reminderTimer = setTimeout(() => {
      if (doneCountFor(todayKey()) === 0) showNotif("Доброе утро 🌅", "15 минут на себя — пройди утренние техники.");
      scheduleReminder();
    }, Math.min(ms, 2 ** 31 - 1));
  }

  function doReset() {
    if (!confirm("Удалить весь прогресс, журнал и стрик? Это необратимо.")) return;
    history = {}; journal = []; saveHistory(); saveJournal();
    toast("Прогресс сброшен");
    renderSettings();
  }

  /* ── Установка PWA ──────────────────────────────────────────────────────── */
  let deferredInstall = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); deferredInstall = e;
    const g = document.getElementById("install-group"); if (g) g.style.display = "";
  });
  async function doInstall() {
    if (!deferredInstall) { toast("В браузере: меню → «На экран Домой»"); return; }
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch {}
    deferredInstall = null;
    const g = document.getElementById("install-group"); if (g) g.style.display = "none";
  }

  /* ═════════════════════════════════════════════════════════════════════════
     РОУТЕР / НАВИГАЦИЯ
     ═════════════════════════════════════════════════════════════════════════ */
  let currentView = "home";
  function render_current_view() {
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
  go("home");
  scheduleReminder();

  // Сервис-воркер
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }

  // при возврате на вкладку — обновить (день мог смениться)
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !Player.isOpen()) render_current_view(); });
})();
