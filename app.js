/* ═══════════════════════════════════════════════════════════════════════════
   Утро — ритуал · логика приложения (ваниль, без зависимостей)
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  // Весь контент идёт через слой правок (content.js): исходник + правки владельца.
  const C = window.Content;
  const TECHNIQUES = () => C.techniques();
  const SECTIONS   = () => C.sections();
  const PROGRAMS   = () => C.programs();
  const byId = (id) => C.tech(id);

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

  // Строка дня — один список на главную и на «Гонг», владелец ведёт его сам.
  const dayLine = () => C.dayLineFor(new Date().getDay());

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

  // Запись дня могла прийти из копии или старой версии без поля done —
  // тогда отметка техники падала. Достраиваем на месте.
  function dayRec(k) {
    const r = history[k] || (history[k] = {});
    if (!r.done || typeof r.done !== "object") r.done = {};
    if (typeof r.program !== "number") r.program = 0;
    return r;
  }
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
  // Пол и месячный стрик выводятся из лога: иначе исправленный факт прошлого
  // месяца остался бы виден только на графике, а статистика врала бы дальше.
  function recalcFromLog() {
    const months = Object.keys(goal.log || {}).sort();
    let floor = 0, streak = 0;
    for (const mk of months) {
      const rec = goal.log[mk] || {};
      floor = Math.max(floor, rec.fact || 0);
      streak = rec.closed ? streak + 1 : 0;
    }
    // Текущий месяц в пол не идёт: пол — это уже закрытые месяцы, как в rolloverGoal.
    if (months.length) goal.floor = floor;
    goal.monthsStreak = streak;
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
  // labels — формулировка вопроса на момент ответа. Хранится вместе с ответом,
  // чтобы переименованное или удалённое поле не оставило запись без подписи.
  function saveAnswers(techId, values, labels) {
    if (!Object.values(values).some((v) => v && v.trim())) return;
    journal.unshift({ date: todayKey(), techId, values, labels: labels || null, ts: Date.now() });
    if (journal.length > 300) journal.length = 300;
    saveJournal();
  }
  // Последний непустой ответ на конкретное поле. Одна техника может писать в журнал
  // с нескольких экранов, поэтому «последняя запись» про это поле может ничего не знать.
  function lastAnswerFor(techId, fieldId) {
    for (const j of journal) {
      if (j.techId !== techId || !j.values) continue;
      const v = j.values[fieldId];
      if (v && String(v).trim()) return String(v).trim();
    }
    return "";
  }

  /* ── Трек выхода ──────────────────────────────────────────────────────────
     Трек должен играть не один экран, а весь выход: ты его включаешь на первом
     экране и под него же бьёшь по воздуху. Поэтому аудио живёт отдельно от
     экранов плеера и глохнет только на «Гонге» или когда ты вышел. ───────── */
  const TRACK_SRC = "audio/walkout.m4a";
  const VOICE_DIR = "audio/voice/";
  const Track = (function () {
    let el = null, subs = [], keep = false;
    function node() {
      if (!el) {
        el = new Audio(TRACK_SRC);
        el.preload = "none";
        el.addEventListener("timeupdate", fire);
        el.addEventListener("play", fire);
        el.addEventListener("pause", fire);
        el.addEventListener("ended", fire);
        el.addEventListener("error", () => { fire(); });
      }
      return el;
    }
    function fire() { subs.forEach((f) => { try { f(); } catch {} }); }
    return {
      src: TRACK_SRC,
      playing: () => !!el && !el.paused && !el.ended && !el.error,
      time: () => (el ? el.currentTime || 0 : 0),
      duration: () => (el && isFinite(el.duration) ? el.duration : 0),
      failed: () => !!(el && el.error),
      async toggle() {
        const a = node();
        if (a.error) a.load();                  // после сбоя даём ещё попытку: сеть могла вернуться
        if (a.paused || a.ended || a.error) { try { await a.play(); } catch { fire(); } } else a.pause();
        fire();
      },
      seek(frac) { const a = node(); const d = a.duration; if (isFinite(d) && d > 0) { a.currentTime = Math.max(0, Math.min(d, d * frac)); fire(); } },
      stop() { if (el) { el.pause(); el.currentTime = 0; } keep = false; fire(); },
      // Трек играет под голос: пока говорит тренер, музыку приглушаем, иначе
      // слов не разобрать. На «Пике» — наоборот, полная громкость.
      gain(v) { if (el) el.volume = Math.max(0, Math.min(1, v)); },
      async start() { const a = node(); if (a.paused || a.ended) { try { await a.play(); } catch { fire(); } } fire(); },
      pause() { if (el && !el.paused) { el.pause(); fire(); return true; } return false; },
      async resume() { if (el && el.paused && el.currentTime > 0) { try { await el.play(); } catch {} fire(); } },
      // «Выход под трек» заканчивается тем, что он встаёт и идёт работать под эту
      // же музыку. Поэтому с такого шага трек переживает и «Гонг», и закрытие.
      keepAlive(on) { keep = !!on; },
      kept: () => keep,
      on(f) { subs.push(f); return () => { subs = subs.filter((x) => x !== f); }; },
    };
  })();
  const fmtClockSec = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };

  /* ── Голос тренера ────────────────────────────────────────────────────────
     Утро ведёт дорожка в наушниках, экран — вспомогательный. Файла может не
     быть (их кладут в audio/voice/ отдельно) — тогда шаг работает как обычный
     текст с таймером, и ничего не ломается. ───────────────────────────────── */
  const Voice = (function () {
    let el = null, done = null, bad = {}, file = "", turn = 0;
    function node() {
      if (!el) {
        el = new Audio();
        el.preload = "auto";
        const fin = () => { Track.gain(1); const f = done; done = null; if (f) try { f(); } catch {} };
        el.addEventListener("ended", fin);
        el.addEventListener("error", () => { if (file) bad[file] = true; fin(); });
      }
      return el;
    }
    return {
      // true, если дорожка действительно пошла: вызывающий по этому решает,
      // ждать ли её конца.
      async play(src, onDone, opts) {
        if (!src || bad[src]) return false;
        const duck = !(opts && opts.loud);
        const a = node();
        // Каждый запуск — свой номер. Отменённый play() отклоняется уже после
        // того, как следующий шаг повесил свой done: без номера его ответ
        // обнулил бы чужой коллбэк, и шаг завис бы молча.
        const my = ++turn;
        file = src; done = onDone || null;
        a.src = VOICE_DIR + src;
        Track.gain(duck ? 0.3 : 1);
        try { await a.play(); return my === turn; }
        catch (err) {
          if (my !== turn) return false;                 // нас уже сменили — молчим
          // Прерванный play() — не сломанный файл: в чёрный список не пишем,
          // иначе один свайп глушил бы дорожку до перезапуска приложения.
          if (!err || err.name !== "AbortError") bad[src] = true;
          Track.gain(1); done = null; return false;
        }
      },
      pause() { if (el && !el.paused) { el.pause(); return true; } return false; },
      async resume() { if (el && el.paused && el.src) { try { await el.play(); } catch {} } },
      stop() { turn++; done = null; if (el) { el.pause(); try { el.removeAttribute("src"); el.load(); } catch {} } Track.gain(1); },
      failed: (src) => !!bad[src],
      playing: () => !!el && !el.paused && !el.ended,
    };
  })();
  // Озвучка включается в Настройках: иногда наушников нет, и тогда утро должно
  // проходиться молча, по тексту и таймерам.
  const voiceFileFor = (step) => (C.pref("voiceLead") && step && step.voice && !Voice.failed(step.voice)) ? step.voice : "";
  const isLedStep = (step) => !!(step && (step.voice || step.seconds));

  /* ── Личные списки ─────────────────────────────────────────────────────────── */
  const getAffirmations = () => C.affirmations();

  // Аффирмация дня: следующая по кругу каждый календарный день.

  function openAffirmEditor(onSaved) {
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Мои аффирмации</h2>
      <p class="sheet-sub">По одной на строке. Весь список читаешь вслух на экране «В полный голос» и в технике «Аффирмации». Пустые строки не сохраняются.</p>
      ${C.voiceStale("affirmations") ? `<div class="voice-warn">Озвучка не совпадает с этим списком: голос называет другие формулы. Либо подставь текст озвучки, либо выгрузи новый и перезапиши дорожки <b>v/03-affirm.m4a</b> и <b>v/06-voice.m4a</b>.</div>` : ""}
      <label class="field"><textarea id="af-ta" rows="9" class="ta">${esc(getAffirmations().join("\n"))}</textarea></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="af-reset">Вернуть образец</button>
        <button class="sheet-btn" id="af-save">Сохранить</button>
      </div>
      ${C.voiceStale("affirmations") ? `<button class="af-edit" id="af-voice">🎧 Взять текст озвучки</button>
                 <button class="af-edit" id="af-export">⬇ Выгрузить текст для новой озвучки</button>` : ""}
    `, (wrap, close) => {
      wrap.querySelector("#af-voice")?.addEventListener("click", () => {
        C.useVoiceText("affirmations"); close(); toastUndo("Текст взят из озвучки", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#af-export")?.addEventListener("click", () => {
        exportVoiceText("affirmations", wrap.querySelector("#af-ta").value.split("\n").map((x) => x.trim()).filter(Boolean));
        close();
      });
      wrap.querySelector("#af-ta").focus();
      wrap.querySelector("#af-save").addEventListener("click", () => {
        const arr = wrap.querySelector("#af-ta").value.split("\n").map((s) => s.trim()).filter(Boolean);
        if (!arr.length) { toast("Добавь хотя бы одну строку"); return; }
        C.setAffirmations(arr); close(); toastUndo("Аффирмации сохранены", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#af-reset").addEventListener("click", () => {
        C.resetAffirmations(); close(); toastUndo("Вернул образец", onSaved); if (onSaved) onSaved();
      });
    });
  }

  const DOW = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
  function openDayLinesEditor(onSaved) {
    const l = C.dayLines();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Строки дня</h2>
      <p class="sheet-sub">По строке на день недели — она показывается на «Гонге» в конце утра.</p>
      ${DOW.map((d, i) => `<label class="field"><span class="field-cap">${d}</span>
        <textarea rows="2" class="ta" data-dl="${i}">${esc(l[i] || "")}</textarea></label>`).join("")}
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="dl-reset">Вернуть образец</button>
        <button class="sheet-btn" id="dl-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      wrap.querySelector("#dl-save").addEventListener("click", () => {
        const arr = DOW.map((_, i) => wrap.querySelector(`[data-dl="${i}"]`).value.trim());
        if (!arr.some(Boolean)) { toast("Заполни хотя бы одну строку"); return; }
        C.setDayLines(arr); close(); toastUndo("Строки дня сохранены", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#dl-reset").addEventListener("click", () => {
        C.resetDayLines(); close(); toastUndo("Вернул образец", onSaved); if (onSaved) onSaved();
      });
    });
  }

  /* Образ цели — его картина лучшей жизни, по ней записана дорожка «ради чего».
     Если текст разошёлся с голосом, честно говорим об этом и даём два выхода:
     подставить текст озвучки или оставить свой и переозвучить. */
  function openVisionEditor(onSaved) {
    const stale = C.voiceStale("vision");
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Образ цели</h2>
      <p class="sheet-sub">Твоя картина, твоими словами. По ней идёт дорожка «Увидь, ради чего» в «Кино дня».</p>
      ${stale ? `<div class="voice-warn">Озвучка не совпадает с этим текстом: голос говорит старое. Либо подставь текст озвучки, либо выгрузи новый и перезапиши дорожку <b>v/04-reward.m4a</b>.</div>` : ""}
      <label class="field"><span class="field-cap">Что ты видишь</span>
        <textarea rows="6" class="ta" id="vi-text">${esc(C.vision() || "")}</textarea></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="vi-reset">Вернуть образец</button>
        <button class="sheet-btn" id="vi-save">Сохранить</button>
      </div>
      ${stale ? `<button class="af-edit" id="vi-voice">🎧 Взять текст озвучки</button>
                 <button class="af-edit" id="vi-export">⬇ Выгрузить текст для новой озвучки</button>` : ""}
    `, (wrap, close) => {
      wrap.querySelector("#vi-save").addEventListener("click", () => {
        const v = wrap.querySelector("#vi-text").value.trim();
        if (!v) { toast("Текст пустой"); return; }
        C.setVision(v); close(); toastUndo("Образ цели сохранён", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#vi-reset").addEventListener("click", () => {
        C.resetVision(); close(); toastUndo("Вернул образец", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#vi-voice")?.addEventListener("click", () => {
        C.useVoiceText("vision"); close(); toastUndo("Текст взят из озвучки", onSaved); if (onSaved) onSaved();
      });
      wrap.querySelector("#vi-export")?.addEventListener("click", () => {
        exportVoiceText("vision", wrap.querySelector("#vi-text").value);
        close();
      });
    });
  }

  /* «Заказать новую озвучку» — это выгрузить текст, с которого её записывать.
     Файл он отдаёт туда, где делается голос, и кладёт результат в audio/voice/. */
  function exportVoiceText(kind, draft) {
    // Берём то, что он написал прямо сейчас: кнопку жмут ради свежего текста,
    // а сохранить его он мог и не успеть.
    const list = kind === "affirmations"
      ? (Array.isArray(draft) && draft.length ? draft : C.affirmations())
      : null;
    const text = kind === "vision" ? (typeof draft === "string" && draft.trim() ? draft.trim() : C.vision()) : "";
    const lines = kind === "affirmations"
      ? ["Дорожка: v/03-affirm.m4a и v/06-voice.m4a", "Голос называет каждую формулу дважды, с паузой под шёпот.", ""]
          .concat(list.map((x, i) => `${i + 1}) ${x}`))
      : ["Дорожка: v/04-reward.m4a", "Голос ведёт по этой картине, медленно, с паузами.", "", text];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `utro-ozvuchka-${kind}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Текст выгружен");
  }

  function openTrackEditor(onSaved) {
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Трек выхода</h2>
      <p class="sheet-sub">Встроенный трек играет прямо в приложении и не глохнет при переходе на следующий экран — под него же идёт бой с тенью. Либо своя ссылка: откроется в стороннем приложении.</p>
      <label class="field"><span class="field-cap">Что включать</span>
        <select class="inp" id="tr-mode">
          <option value="builtin"${C.pref("trackMode") === "builtin" ? " selected" : ""}>Встроенный трек (выход Макгрегора, 3:46)</option>
          <option value="link"${C.pref("trackMode") === "link" ? " selected" : ""}>Своя ссылка</option>
          <option value="off"${C.pref("trackMode") === "off" ? " selected" : ""}>Без трека</option>
        </select></label>
      <label class="field"><span class="field-cap">Ссылка</span>
        <input class="inp" id="tr-url" inputmode="url" placeholder="https://…" value="${esc(String(C.pref("trackUrl") || ""))}"></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="tr-clear">Убрать ссылку</button>
        <button class="sheet-btn" id="tr-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      wrap.querySelector("#tr-save").addEventListener("click", () => {
        const v = wrap.querySelector("#tr-url").value.trim();
        const m = wrap.querySelector("#tr-mode").value;
        if (v && !/^https?:\/\//i.test(v)) { toast("Ссылка должна начинаться с http:// или https://"); return; }
        if (m === "link" && !v) { toast("Для своей ссылки нужна сама ссылка"); return; }
        // Переключили источник — глушим то, что играет сейчас, иначе трек
        // останется в фоне при выключенном плеере.
        if (m !== "builtin") Track.stop();
        C.setPref("trackUrl", v); C.setPref("trackMode", m); close();
        toast(m === "builtin" ? "Встроенный трек" : m === "link" ? "Трек сохранён" : "Трек выключен");
        if (onSaved) onSaved();
      });
      wrap.querySelector("#tr-clear").addEventListener("click", () => {
        const wasLink = C.pref("trackMode") === "link";
        C.setPref("trackUrl", ""); if (wasLink) C.setPref("trackMode", "off");
        if (wasLink) Track.stop();            // встроенный трек ссылкой не управляется
        close(); toast("Ссылка убрана"); if (onSaved) onSaved();
      });
    });
  }

  // Главная пара «если-то» дублируется в goal.ifThen — на ней держится старый код и экспорт.
  function mainIfThenText() { return C.pairText(C.mainIfthen()); }
  function syncMainIfThen() { const t = mainIfThenText(); if (t && goal) { goal.ifThen = t; saveGoal(); } }

  function openIfThenEditor(onSaved) {
    let work = C.ifthens();               // рабочая копия: пустая пара живёт до сохранения
    const rows = () => work.map((p, i) => `
      <div class="pair-row" data-i="${i}">
        <div class="pair-main">${p.main ? `<span class="pair-badge">главная</span>` : ""}</div>
        <label class="field"><span class="field-cap">ЕСЛИ</span><textarea rows="2" class="ta" data-if="${i}">${esc(p.if)}</textarea></label>
        <label class="field"><span class="field-cap">ТО</span><textarea rows="2" class="ta" data-then="${i}">${esc(p.then)}</textarea></label>
        <div class="pair-acts">
          ${p.main ? "" : `<button class="chip ghost" data-mkmain="${i}">Сделать главной</button>`}
          <button class="chip ghost danger-soft" data-del="${i}">Удалить</button>
        </div>
      </div>`).join("");
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Мои «если-то»</h2>
      <p class="sheet-sub">Пары на утро. Главная показывается в «Сдвиге планки» и на главном экране.</p>
      <div id="pairs" class="pairs">${rows()}</div>
      <button class="chip" id="pair-add">＋ Добавить пару</button>
      <button class="sheet-btn" id="pair-save">Сохранить</button>
    `, (wrap, close) => {
      const collect = () => {
        const list = work.map((p) => Object.assign({}, p));
        wrap.querySelectorAll("[data-if]").forEach((el) => { const i = +el.dataset.if; if (list[i]) list[i].if = el.value.trim(); });
        wrap.querySelectorAll("[data-then]").forEach((el) => { const i = +el.dataset.then; if (list[i]) list[i].then = el.value.trim(); });
        return list;
      };
      const redraw = (list) => { work = list; wrap.querySelector("#pairs").innerHTML = rows(); bind(); };
      function bind() {
        wrap.querySelectorAll("[data-mkmain]").forEach((b) => b.addEventListener("click", () => {
          const list = collect(); const i = +b.dataset.mkmain;
          list.forEach((p, j) => (p.main = j === i)); redraw(list);
        }));
        wrap.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
          const list = collect(); const i = +b.dataset.del;
          if (list.length <= 1) { toast("Нужна хотя бы одна пара"); return; }
          list.splice(i, 1); redraw(list);
        }));
      }
      bind();
      wrap.querySelector("#pair-add").addEventListener("click", () => {
        const list = collect(); list.push({ if: "", then: "", uses: 0, main: false }); redraw(list);
      });
      wrap.querySelector("#pair-save").addEventListener("click", () => {
        const list = collect().filter((p) => p.if || p.then);
        if (!list.length) { toast("Нужна хотя бы одна пара"); return; }
        C.setIfthens(list); syncMainIfThen(); close(); toastUndo("Список сохранён", onSaved); if (onSaved) onSaved();
      });
    });
  }

  /* ── Редактор экрана ─────────────────────────────────────────────────────
     Правки живут отдельным слоем поверх techniques.js и привязаны к id шага,
     поэтому переустановка и перестановка экранов их не стирают. ────────── */
  const STEP_TEXT_FIELDS = [
    ["title", "Заголовок"], ["subtitle", "Подзаголовок"], ["body", "Текст"],
    ["note", "Примечание"], ["label", "Подпись в кольце"], ["hint", "Подсказка"],
    ["meta", "Кто/откуда"], ["source", "Источник"],
  ];
  // Какие текстовые поля предлагать для своего экрана: у исходных мы показываем
  // только те ключи, что в нём есть, а у своего показывать нечего — поэтому тип.
  const OWN_TEXT_BY_TYPE = {
    text:   ["title", "subtitle", "body", "note"],
    timer:  ["label", "hint"],
    prompt: ["title", "note"],
    breath: ["title", "note"],
    scheme: ["title", "note"],
  };

  function openStepEditor(step, tech, onSaved) {
    if (!step || !tech) return;
    const src = C.srcStep(tech.id, step.id) || {};
    const own = C.isOwnStep(tech.id, step.id);
    const skip = step.from === "affirmations" ? ["body"] : [];
    const allow = own ? (OWN_TEXT_BY_TYPE[step.type] || OWN_TEXT_BY_TYPE.text) : null;
    const txt = STEP_TEXT_FIELDS.filter(([k]) => !skip.includes(k) &&
        (allow ? allow.includes(k) : (step[k] !== undefined || src[k] !== undefined)))
      .map(([k, cap]) => `<label class="field"><span class="field-cap">${cap}</span>
        <textarea rows="${k === "body" ? 4 : 2}" class="ta" data-sk="${k}">${esc(step[k] == null ? "" : String(step[k]))}</textarea></label>`).join("");

    const cards = Array.isArray(step.cards) ? step.cards.map((c, i) => `
      <div class="ed-card"><span class="field-cap">Карточка ${i + 1}</span>
        <input class="inp" data-card="${i}" data-ck="label" value="${esc(c.label || "")}">
        <textarea rows="2" class="ta" data-card="${i}" data-ck="text">${esc(c.text || "")}</textarea></div>`).join("") : "";

    // Поля ввода: все, включая скрытые — иначе скрытое не вернуть.
    const flds = C.fieldsAll(tech.id, step.id);
    const canFields = step.type === "prompt" || flds.length > 0;
    const fields = flds.map((f, i) => {
      const fOwn = C.isOwnField(tech.id, step.id, f.id);
      return `
      <div class="ed-card ${f.hidden ? "is-hidden" : ""}">
        <div class="ed-card-top"><span class="field-cap">Поле ${i + 1}${fOwn ? " · своё" : ""}${f.hidden ? " · скрыто" : ""}</span>
          <span class="ord-acts">
            <button class="chip ghost" data-fup="${f.id}" ${i === 0 ? "disabled" : ""}>↑</button>
            <button class="chip ghost" data-fdown="${f.id}" ${i === flds.length - 1 ? "disabled" : ""}>↓</button>
            ${fOwn ? `<button class="chip ghost danger-soft" data-fdel="${f.id}">✕</button>`
                   : `<button class="chip ghost" data-fhide="${f.id}">${f.hidden ? "вернуть" : "скрыть"}</button>`}
          </span></div>
        <input class="inp" data-fk="caption" data-fid="${f.id}" placeholder="Надпись над полем" value="${esc(f.caption || "")}">
        <input class="inp" data-fk="placeholder" data-fid="${f.id}" placeholder="Подсказка в поле" value="${esc(f.placeholder || "")}">
        <input class="inp" data-fk="value" data-fid="${f.id}" placeholder="Значение по умолчанию" value="${esc(f.value || "")}">
        <label class="ed-check"><input type="checkbox" data-fk="remember" data-fid="${f.id}" ${f.prefill !== "none" ? "checked" : ""}> помнить прошлый ответ</label>
      </div>`; }).join("");

    const secs = (step.type === "timer" || step.seconds !== undefined || src.seconds !== undefined) ? `
      <label class="field"><span class="field-cap">Таймер, секунд (5–600)</span>
        <input class="inp" inputmode="numeric" data-sk-num="seconds" value="${step.seconds || 60}"></label>` : "";
    // Озвучка: видно, какая дорожка играет, и её можно снять — тогда экран
    // снова обычный текст с таймером. Сам файл кладётся в audio/voice/.
    const vsrc = step.voiceOf;
    const stale = vsrc ? C.voiceStale(vsrc) : false;
    const voice = (step.voice || src.voice) ? `
      <div class="ed-group"><span class="field-cap">Озвучка</span>
        <div class="voice-row">
          <span class="voice-file">${step.voice ? esc(step.voice) : "снята"}</span>
          <button class="chip ghost" id="ed-voice-toggle">${step.voice ? "снять" : "вернуть"}</button>
        </div>
        ${stale ? `<div class="voice-warn">Озвучка не совпадает с текстом: ${vsrc === "vision" ? "образ цели" : "список аффирмаций"} правился после записи.
          <button class="chip ghost" id="ed-voice-export">⬇ выгрузить текст</button></div>` : ""}
        <label class="field"><span class="field-cap">Тишина после дорожки, секунд (0–600)</span>
          <input class="inp" inputmode="numeric" data-sk-num="hold" value="${step.hold == null ? 0 : step.hold}"></label>
      </div>` : "";
    const cyc = step.type === "breath" ? `
      <label class="field"><span class="field-cap">Циклов дыхания</span>
        <input class="inp" inputmode="numeric" data-sk-num="cycles" value="${step.cycles || 1}"></label>
      <label class="field"><span class="field-cap">Ритм — «фаза:секунды» через запятую</span>
        <input class="inp" data-rhythm value="${esc((step.pattern || []).map((p) => `${p.label}:${p.seconds}`).join(", "))}"></label>` : "";

    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Этот экран</h2>
      <p class="sheet-sub">${esc(tech.title)} · ${esc(C.STEP_TYPE_LABELS[step.type] || step.type)}${own ? " · свой" : (C.stepEdited(tech.id, step.id) ? " · изменён" : "")}</p>
      ${txt}${cards}${secs}${voice}${cyc}
      ${canFields ? `<div class="ed-group"><span class="field-cap">Поля ввода</span>${fields}
        <button class="chip" id="ed-addfield">＋ Добавить поле</button></div>` : ""}
      <label class="ed-check"><input type="checkbox" id="ed-inprog" ${C.inProgram(step) ? "checked" : ""}> показывать в программах</label>
      ${own ? "" : `<label class="ed-check"><input type="checkbox" id="ed-hide" ${step.hidden ? "checked" : ""}> скрыть экран совсем</label>`}
      <div class="ci-btns">
        ${own ? `<button class="sheet-btn danger-soft" id="ed-del">Удалить экран</button>`
              : `<button class="sheet-btn danger-soft" id="ed-reset">Сбросить к исходному</button>`}
        <button class="sheet-btn" id="ed-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      // Собрать и записать всё, что набрано в листе. silent — для случая, когда
      // владелец жмёт ↑ или «＋ поле»: набранный текст не должен пропасть.
      function applyEdits(silent) {
        const patch = {};
        wrap.querySelectorAll("[data-sk]").forEach((el) => { patch[el.dataset.sk] = el.value.trim(); });
        // У своего экрана пустой заголовок допустим: он просто не рисуется.
        if (patch.title !== undefined && !patch.title && src.title && !own) {
          if (!silent) toast("Заголовок не может быть пустым");
          return false;
        }
        wrap.querySelectorAll("[data-sk-num]").forEach((el) => {
          let n = parseInt(el.value, 10) || 0;
          if (el.dataset.skNum === "seconds") n = Math.max(5, Math.min(600, n));
          else if (el.dataset.skNum === "hold") n = Math.max(0, Math.min(600, n));
          else n = Math.max(1, Math.min(60, n));
          patch[el.dataset.skNum] = n;
        });
        const rh = wrap.querySelector("[data-rhythm]");
        if (rh) {
          const pat = rh.value.split(",").map((x) => x.split(":")).filter((x) => x.length === 2)
            .map((x) => ({ label: x[0].trim(), seconds: Math.max(1, Math.min(60, parseInt(x[1], 10) || 1)) }));
          if (pat.length) patch.pattern = pat;
        }
        if (Array.isArray(step.cards)) {
          const cs = step.cards.map((c) => Object.assign({}, c));
          wrap.querySelectorAll("[data-card]").forEach((el) => { const i = +el.dataset.card; if (cs[i]) cs[i][el.dataset.ck] = el.value.trim(); });
          patch.cards = cs;
        }
        // Значения по умолчанию в слой не пишем — иначе «не тронут» перестанет
        // быть не тронутым и обновление контента не дойдёт до этого экрана.
        const wantProg = wrap.querySelector("#ed-inprog").checked;
        patch.inProgram = wantProg === C.inProgram(src.id ? src : step) ? undefined : wantProg;
        const hideBox = wrap.querySelector("#ed-hide");
        if (hideBox) patch.hidden = hideBox.checked ? true : undefined;
        const byField = {};
        wrap.querySelectorAll("[data-fid]").forEach((el) => {
          const o = byField[el.dataset.fid] || (byField[el.dataset.fid] = {});
          const sf = (C.fieldsAll(tech.id, step.id).find((x) => x.id === el.dataset.fid)) || {};
          const srcF = ((src.fields || []).find((x) => x.id === el.dataset.fid)) || sf;
          if (el.dataset.fk === "remember") {
            const was = srcF.prefill;
            // «помнить» — поведение по умолчанию, поэтому галочку в слой не пишем,
            // если она совпадает с тем, что уже в исходнике.
            o.prefill = el.checked ? (was === "none" ? "last" : was) : "none";
          } else {
            const v = el.value.trim();
            // "" !== отсутствующий ключ: иначе слой забьётся пустышками и шаг
            // перестанет считаться нетронутым.
            o[el.dataset.fk] = (v === "" && srcF[el.dataset.fk] === undefined) ? undefined : v;
          }
        });
        C.batch(() => {
          C.patchStep(tech.id, step.id, patch);
          for (const fid in byField) C.patchField(tech.id, step.id, fid, byField[fid]);
        });
        return true;
      }
      // Перестановка и добавление поля меняют сам лист — перерисовываем его
      // заново, уже с новым составом.
      const reopen = (fn) => {
        if (!applyEdits(true)) return;
        fn();
        close();
        const fresh = (C.tech(tech.id) || tech);
        const st = C.stepsAll(tech.id).find((x) => x.id === step.id);
        if (st) openStepEditor(st, fresh, onSaved);
        render_current_view();
      };
      wrap.querySelectorAll("[data-fup]").forEach((b) => b.addEventListener("click", () =>
        reopen(() => C.moveField(tech.id, step.id, b.dataset.fup, -1))));
      wrap.querySelectorAll("[data-fdown]").forEach((b) => b.addEventListener("click", () =>
        reopen(() => C.moveField(tech.id, step.id, b.dataset.fdown, 1))));
      wrap.querySelectorAll("[data-fhide]").forEach((b) => b.addEventListener("click", () => {
        const f = C.fieldsAll(tech.id, step.id).find((x) => x.id === b.dataset.fhide);
        reopen(() => C.patchField(tech.id, step.id, b.dataset.fhide, { hidden: f && f.hidden ? undefined : true }));
      }));
      wrap.querySelectorAll("[data-fdel]").forEach((b) => b.addEventListener("click", () => {
        if (!confirm("Удалить это поле? Ответы в журнале останутся.")) return;
        reopen(() => C.deleteField(tech.id, step.id, b.dataset.fdel));
      }));
      wrap.querySelector("#ed-addfield")?.addEventListener("click", () => reopen(() => C.addField(tech.id, step.id)));
      wrap.querySelector("#ed-voice-toggle")?.addEventListener("click", () => {
        // Снять дорожку — значит вернуть обычный текстовый экран; вернуть —
        // отдать ключ исходнику, тот подставит файл релиза обратно.
        reopen(() => C.patchStep(tech.id, step.id, { voice: step.voice ? "" : undefined }));
      });
      wrap.querySelector("#ed-voice-export")?.addEventListener("click", () => { exportVoiceText(step.voiceOf); });

      wrap.querySelector("#ed-save").addEventListener("click", () => {
        if (!applyEdits(false)) return;
        close(); toastUndo("Сохранено"); if (onSaved) onSaved();
      });
      wrap.querySelector("#ed-reset")?.addEventListener("click", () => {
        C.resetStep(tech.id, step.id); close(); toastUndo("Вернул исходный текст"); if (onSaved) onSaved();
      });
      wrap.querySelector("#ed-del")?.addEventListener("click", () => {
        if (!confirm("Удалить этот экран? Его тексты пропадут, ответы в журнале останутся.")) return;
        C.deleteStep(tech.id, step.id); close(); toastUndo("Экран удалён"); if (onSaved) onSaved();
      });
    });
  }

  /* ── Состав техники: экраны ─────────────────────────────────────────────── */
  function openStepsEditor(techId, onBack) {
    const back = onBack || renderHome;
    const rows = () => {
      const t = C.srcTech(techId); if (!t) return "";
      const list = C.stepsAll(techId);
      if (!list.length) return `<div class="empty-note">Экранов нет. Добавь первый.</div>`;
      return list.map((st, i) => {
        const o = C.isOwnStep(techId, st.id);
        const name = st.title || st.label || "Без заголовка";
        return `<div class="ord-row ${st.hidden ? "is-hidden" : ""}">
          <span class="ord-title">${esc(name)}<span class="ord-sub">${esc(C.STEP_TYPE_LABELS[st.type] || st.type)}${o ? " · свой" : ""}${st.hidden ? " · скрыт" : ""}${C.inProgram(st) ? "" : " · только в библиотеке"}</span></span>
          <button class="chip ghost" data-sup="${st.id}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="chip ghost" data-sdown="${st.id}" ${i === list.length - 1 ? "disabled" : ""}>↓</button>
          <button class="chip ghost" data-sedit="${st.id}">✎</button>
          ${o ? `<button class="chip ghost danger-soft" data-sdel="${st.id}">✕</button>`
              : `<button class="chip ghost" data-shide="${st.id}">${st.hidden ? "👁" : "🚫"}</button>`}
        </div>`;
      }).join("");
    };
    const t0 = C.tech(techId) || C.srcTech(techId) || { title: "" };
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Экраны · ${esc(t0.title)}</h2>
      <p class="sheet-sub">Порядок, добавление и удаление. ✎ — тексты и секунды.</p>
      <div id="st-list" class="ord">${rows()}</div>
      <div class="ord-add">
        <select id="st-type">${Object.keys(C.STEP_TYPE_LABELS).map((k) => `<option value="${k}">${esc(C.STEP_TYPE_LABELS[k])}</option>`).join("")}</select>
        <button class="chip" id="st-add">＋ Добавить экран</button>
      </div>
      <button class="sheet-btn" id="st-close">Готово</button>
    `, (wrap, close) => {
      const redraw = () => { wrap.querySelector("#st-list").innerHTML = rows(); bind(); render_current_view(); };
      function bind() {
        wrap.querySelectorAll("[data-sup]").forEach((b) => b.addEventListener("click", () => { C.moveStep(techId, b.dataset.sup, -1); redraw(); }));
        wrap.querySelectorAll("[data-sdown]").forEach((b) => b.addEventListener("click", () => { C.moveStep(techId, b.dataset.sdown, 1); redraw(); }));
        wrap.querySelectorAll("[data-shide]").forEach((b) => b.addEventListener("click", () => {
          const st = C.stepsAll(techId).find((x) => x.id === b.dataset.shide);
          C.patchStep(techId, b.dataset.shide, { hidden: st && st.hidden ? undefined : true }); redraw();
        }));
        wrap.querySelectorAll("[data-sdel]").forEach((b) => b.addEventListener("click", () => {
          if (!confirm("Удалить экран?")) return;
          C.deleteStep(techId, b.dataset.sdel); redraw();
        }));
        wrap.querySelectorAll("[data-sedit]").forEach((b) => b.addEventListener("click", () => {
          const st = C.stepsAll(techId).find((x) => x.id === b.dataset.sedit);
          const tech = C.tech(techId) || C.srcTech(techId);
          // После правки экрана возвращаемся в список — но только из тех мест,
          // где лист действительно закрылся (сохранение, сброс, удаление).
          if (st) { close(); openStepEditor(st, tech, () => { render_current_view(); openStepsEditor(techId, onBack); }); }
        }));
      }
      bind();
      wrap.querySelector("#st-add").addEventListener("click", () => {
        C.addStep(techId, wrap.querySelector("#st-type").value); redraw(); toast("Экран добавлен");
      });
      wrap.querySelector("#st-close").addEventListener("click", () => { close(); back(); });
    });
  }

  /* ── Оценка длительности ────────────────────────────────────────────────── */
  function estimateSeconds(steps, withCommit = true) {
    let s = withCommit ? 0 : -25;
    for (const st of steps) {
      // У ведомого шага время задано прямо: таймер, дорожка и тишина после неё.
      if (st.seconds) s += st.seconds + (st.hold || 0);
      else if (st.type === "breath") s += (st.cycles || 1) * (st.pattern || []).reduce((a, p) => a + (p.seconds || 0), 0);
      else if (st.type === "prompt") s += 55;
      else if (st.type === "research") s += 28;
      else if (st.type === "example") s += 20;
      else s += 16;
    }
    return s + 25; // + обязательство дня
  }
  const progTechs = (prog) => (prog.techniqueIds || []).map(byId).filter(Boolean);
  function programSteps(prog) { return progTechs(prog).flatMap((t) => C.stepsProgram(t)); }
  // Прогресс программы считаем по экранам, а не по техникам: в morning-5 техника одна.
  // Шаг дня спрашивает либо сама техника (поле с action), либо служебный экран.
  const asksActionIn = (steps) => steps.some((st) => (st.fields || []).some((f) => f.action));
  const programHasCommit = (prog) => prog.flow !== "auto" && !asksActionIn(programSteps(prog));
  function programProgress(prog, k) {
    let total = 0, done = 0;
    for (const t of progTechs(prog)) {
      const n = C.stepsProgram(t).length;
      total += n; if (isDone(t.id, k)) done += n;
    }
    if (programHasCommit(prog)) { total += 1; if (getAction(k)) done += 1; }
    return { total, done };
  }
  const fmtMin = (sec) => `~${Math.max(1, Math.round(sec / 60))} мин`;

  /* ── Утилиты UI ─────────────────────────────────────────────────────────── */
  const app = document.getElementById("app");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHK = `<svg viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6"/></svg>`;
  const CHEVRON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`;

  let toastTimer;
  function closeAllSheets() {
    document.querySelectorAll(".sheet-wrap").forEach((w) => {
      w.classList.remove("show"); w.style.pointerEvents = "none"; setTimeout(() => w.remove(), 250);
    });
    document.body.style.overflow = Player.isOpen() ? "hidden" : "";
  }
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg; el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove("show"); setTimeout(() => (el.hidden = true), 300); }, 2400);
  }
  // Тост с кнопкой «Отменить» — откатывает последнюю правку контента.
  // onDone — только перерисовка вида или тела открытого листа. Открывать отсюда
  // новый лист нельзя: прежний ещё на экране, и получилось бы два сразу.
  function toastUndo(msg, onDone) {
    const el = document.getElementById("toast");
    el.innerHTML = `<span></span><button class="toast-undo">Отменить</button>`;
    el.firstChild.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
    el.querySelector(".toast-undo").addEventListener("click", () => {
      // Лист мог снова открыться поверх (редактор из редактора): после отмены он
      // показывал бы отменённое, поэтому закрываем его и обновляем вид.
      if (C.undo()) { toast("Правка отменена"); if (onDone) onDone(); else { closeAllSheets(); render_current_view(); } }
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove("show"); setTimeout(() => { el.hidden = true; el.textContent = ""; }, 300); }, 5000);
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
    // Уходящий лист живёт ещё 250 мс ради анимации. Если за это время открыть
    // следующий (редактор из редактора), старый перехватывал бы нажатия.
    const close = () => { wrap.classList.remove("show"); wrap.style.pointerEvents = "none";
      document.body.style.overflow = Player.isOpen() ? "hidden" : ""; setTimeout(() => wrap.remove(), 250); };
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
  // Трек с «Выхода» играет и после утра — значит, его должно быть чем выключить.
  function trackStrip() {
    if (!Track.playing() && !Track.kept()) return "";
    return `<div class="track-strip" id="trk-strip">
      <span class="ts-dot"></span><span class="ts-txt">${Track.playing() ? "Трек выхода играет" : "Трек на паузе"}</span>
      <button class="chip ghost" data-trk-strip-toggle>${Track.playing() ? "Пауза" : "Играть"}</button>
      <button class="chip ghost" data-trk-strip-stop>Выключить</button>
    </div>`;
  }

  function renderHome() {
    const tdy = todayKey();
    let html = `
      <header class="greeting">
        <h1 class="hello">${greeting()}</h1>
        <div class="date">${esc(prettyDate(tdy))}</div>
        <div class="day-line">${esc(dayLine())}</div>
      </header>`;

    html += trackStrip();
    html += goalWidget();
    html += checkinCard();

    // Программа-герой — та, что выбрана по умолчанию
    const progs = PROGRAMS();
    const prog = progs.find((p) => p.id === C.pref("defaultProgram")) || progs[0];
    if (prog) {
      const { total, done } = programProgress(prog, tdy);
      const allDone = total > 0 && done >= total;
      const est = fmtMin(estimateSeconds(programSteps(prog), programHasCommit(prog)));
      html += `
      <section class="hero" style="--pcolor:${prog.accent}">
        <div class="sun"></div>
        <h2>${esc(prog.title)}</h2>
        <div class="hero-sub">${esc(prog.about)}</div>
        <div class="hero-meta"><span><b>${total}</b> ${plural(total, "экран", "экрана", "экранов")}</span><span>${est}</span><span><b>${done}/${total}</b> сегодня</span></div>
        <button class="hero-btn ${allDone ? "done" : ""}" data-program="${prog.id}">
          ${allDone ? "Пройдено сегодня · повторить" : (done > 0 || Player.hasResume(prog.id) ? "Продолжить утро" : "Начать утро")}
        </button>
        <div class="hero-steps">${Array.from({ length: total }, (_, i) => `<i class="${i < done ? "on" : ""}"></i>`).join("")}</div>
      </section>`;
      // Остальные программы — ссылками под героем
      const others = progs.filter((p) => p.id !== prog.id && !(p.weekly && new Date().getDay() !== Number(C.pref("weeklyDay"))));
      if (others.length) {
        html += `<div class="prog-links">${others.map((p) => {
          const pp = programProgress(p, tdy);
          return `<button class="prog-link ${p.weekly ? "weekly" : ""}" data-program="${p.id}">
            <span class="pl-emoji">${esc(p.emoji)}</span>
            <span class="pl-body"><span class="pl-title">${esc(p.title)}</span><span class="pl-sub">${esc(p.subtitle || "")}${p.weekly ? " · сегодня" : ""}</span></span>
            <span class="pl-go">${pp.total && pp.done >= pp.total ? CHK : CHEVRON}</span></button>`;
        }).join("")}</div>`;
      }
    }

    const edit = !!C.pref("editMode");
    if (edit) html += `<div class="edit-banner">Режим правки: ✎ меняет текст, 🚫 прячет. <button class="chip ghost" id="edit-off">Выключить</button></div>`;

    for (const sec of SECTIONS()) {
      const items = TECHNIQUES().filter((t) => t.section === sec.id);
      if (!items.length) continue;
      html += `
      <section class="section">
        <div class="section-head"><span class="s-emoji">${esc(sec.emoji)}</span><h3>${esc(sec.title)}</h3><span class="s-hint">${esc(sec.hint)}</span>${edit ? `<button class="mini-edit" data-secedit="${sec.id}" aria-label="Изменить раздел">✎</button>` : ""}</div>
        <div class="t-list">${items.map((t) => techniqueCard(t, tdy) + (edit ? `<div class="card-edit"><button class="mini-edit" data-techedit="${t.id}">✎ текст</button><button class="mini-edit" data-techhide="${t.id}">🚫 скрыть</button></div>` : "")).join("")}</div>
      </section>`;
    }

    html += `<div class="app-foot">${esc(C.ui("footMotto"))}</div>`;
    app.innerHTML = html;

    app.querySelector("[data-trk-strip-toggle]")?.addEventListener("click", () => { Track.toggle().then(() => renderHome(), () => renderHome()); });
    app.querySelector("[data-trk-strip-stop]")?.addEventListener("click", () => { Track.stop(); renderHome(); toast("Трек выключен"); });
    app.querySelectorAll("[data-program]").forEach((el) => el.addEventListener("click", () => {
      const p = C.program(el.dataset.program); if (p) Player.openProgram(p);
    }));
    app.querySelectorAll("[data-tech]").forEach((el) => el.addEventListener("click", () => { const t = byId(el.dataset.tech); if (t) Player.openTechnique(t); }));
    app.querySelector("[data-fact]")?.addEventListener("click", openFactSheet);
    app.querySelector("#edit-off")?.addEventListener("click", () => { C.setPref("editMode", false); renderHome(); });
    app.querySelectorAll("[data-secedit]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); openSectionEditor(b.dataset.secedit); }));
    app.querySelectorAll("[data-techedit]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); openTechEditor(b.dataset.techedit); }));
    app.querySelectorAll("[data-techhide]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation(); const t = byId(b.dataset.techhide); if (!t) return;
      C.patchTech(t.id, { hidden: true }); renderHome(); toastUndo(`«${t.title}» скрыта`, renderHome);
    }));
    app.querySelector("[data-raise]")?.addEventListener("click", () => Player.openTechnique(byId("bar-shift")));
    app.querySelector("[data-checkin]")?.addEventListener("click", openCheckinSheet);
    app.querySelector("[data-actedit]")?.addEventListener("click", (e) => { e.stopPropagation(); openActionEditor(); });
    app.querySelector("[data-replay]")?.addEventListener("click", () => { const t = byId("evening-replay"); if (t) Player.openTechnique(t); });
  }

  /* Крупно показываем МЕНЬШУЮ из двух частей: набранную, пока её мало,
     и оставшуюся, когда перевалило за половину. Внимание на меньшей части
     держит усилие; взгляд на уже набранном ближе к цели его ослабляет
     (Ку и Фишбах, 2012). Состояния «100 %» и праздника нет намеренно. */
  function goalFraming() {
    const t = goal.target || 0, f = goal.fact || 0;
    if (t > 0 && f >= t) return { won: true, big: "Уровень взят. Это пол.", small: "" };
    const left = Math.max(0, t - f);
    if (t > 0 && f >= t / 2) return { won: false, big: `Осталось ${fmtMoney(left)}`, small: `${daysLeftInMonth()} дн.` };
    return { won: false, big: `Взято ${fmtMoney(f)}`, small: `из ${fmtMoney(t)}` };
  }

  function goalWidget() {
    const pct = goalPct();
    const fr = goalFraming();
    const dleft = daysLeftInMonth();
    return `
      <section class="goal">
        <div class="goal-head"><span class="goal-cap">Цель месяца</span><span class="goal-month">${esc(monthTitle(goal.monthKey))}</span></div>
        <div class="goal-amount ${fr.won ? "taken" : ""}">${esc(fr.big)}${fr.small ? `<span class="goal-of"> ${esc(fr.small)}</span>` : ""}</div>
        <div class="goal-bar"><i style="width:${pct}%"></i></div>
        <div class="goal-meta">
          <span>${dleft} ${plural(dleft, "день", "дня", "дней")} до конца</span>
          <span>🏆 ${goal.monthsStreak} ${plural(goal.monthsStreak, "мес", "мес", "мес")} подряд</span>
          ${goal.floor > 0 ? `<span>пол ${fmtShort(goal.floor)}</span>` : ""}
        </div>
        <div class="goal-actions">
          ${fr.won
            ? `<button data-raise class="goal-btn">Поставить следующую планку</button>
               <button data-fact class="goal-btn ghost">Внести факт</button>`
            : `<button data-fact class="goal-btn">Внести факт</button>
               <button data-raise class="goal-btn ghost">Поднять планку</button>`}
        </div>
        <div class="ifthen-pin">⚡ ${esc(mainIfThenText())}</div>
      </section>`;
  }

  function checkinCard() {
    const action = getAction();
    const ci = getCheckin();
    if (!action) {
      // нет шага дня: вечером мягко подтолкнуть
      if (isEvening()) return `<button class="checkin-card nudge" data-program="${C.pref("defaultProgram")}">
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
    return `<div class="checkin-card pending">
      <button class="ci-tap" data-checkin>
        <div class="ci-top">${isEvening() ? "Вечерний чек-ин" : "Обязательство дня"} · нажми вечером</div>
        <div class="ci-action">${esc(action)}</div>
        <div class="ci-cta">Сделал шаг дня? →</div></button>
      <button class="mini-edit ci-edit" data-actedit aria-label="Изменить шаг дня">✎</button></div>`;
  }

  function techniqueCard(t, k) {
    const done = isDone(t.id, k);
    return `
      <button class="card ${done ? "is-done" : ""}" data-tech="${t.id}" style="--tcolor:${t.accent}">
        <span class="t-ico">${esc(t.emoji)}</span>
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

  /* ── Правка своих ответов ────────────────────────────────────────────────
     То, что он сам вписал, тоже содержание: шаг дня до чек-ина, записи
     журнала и внесённый факт правятся, пока день не закрыт. ────────────── */
  function openActionEditor() {
    const action = getAction();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Шаг дня</h2>
      <p class="sheet-sub">Пока вечер не отмечен, формулировку можно поправить.</p>
      <label class="field"><span class="field-cap">Сегодня я сделаю…</span>
        <textarea rows="3" class="ta" id="ae-txt">${esc(action)}</textarea></label>
      <button class="sheet-btn" id="ae-save">Сохранить</button>
    `, (wrap, close) => {
      wrap.querySelector("#ae-save").addEventListener("click", () => {
        const v = wrap.querySelector("#ae-txt").value.trim();
        if (!v) { toast("Шаг дня не может быть пустым"); return; }
        setAction(v); close(); render_current_view(); toast("Шаг дня изменён");
      });
    });
  }

  function openJournalEntryEditor(ts, onSaved) {
    const i = journal.findIndex((j) => j.ts === ts);
    if (i < 0) return;
    const j = journal[i];
    const t = byId(j.techId);
    const keys = Object.keys(j.values || {});
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Запись журнала</h2>
      <p class="sheet-sub">${t ? esc(t.title) : "Техника"} · ${esc(shortDate(j.date))}</p>
      ${keys.map((k) => `<label class="field"><span class="field-cap">${esc((j.labels && j.labels[k]) || k)}</span>
        <textarea rows="3" class="ta" data-jk="${esc(k)}">${esc(j.values[k] == null ? "" : String(j.values[k]))}</textarea></label>`).join("")}
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="je-del">Удалить запись</button>
        <button class="sheet-btn" id="je-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      wrap.querySelector("#je-save").addEventListener("click", () => {
        // Сначала собираем в копию: отклонённое сохранение не должно оставить
        // запись пустой в памяти.
        const next = {};
        for (const k in j.values) next[k] = j.values[k];
        wrap.querySelectorAll("[data-jk]").forEach((el) => { next[el.dataset.jk] = el.value.trim(); });
        if (!Object.values(next).some((v) => v && String(v).trim())) {
          toast("Пустую запись не храним — удали её"); return;
        }
        j.values = next; j.edited = Date.now(); saveJournal();
        // Вечерний чек-ин живёт ещё и в истории дня: без этого исправленное
        // «Завтра первым делом я…» не доедет до утреннего шага дня.
        if (j.techId === "_day" && history[j.date]) {
          const r = history[j.date];
          if (next.action !== undefined) r.action = String(next.action || "").trim();
          if (next.tomorrow !== undefined) r.tomorrow = String(next.tomorrow || "").trim();
          if (r.checkin && next.note !== undefined) r.checkin.note = String(next.note || "").trim();
          saveHistory();
        }
        close(); if (onSaved) onSaved(); toast("Запись изменена");
      });
      wrap.querySelector("#je-del").addEventListener("click", () => {
        if (!confirm("Удалить запись из журнала?")) return;
        journal.splice(i, 1); saveJournal(); close(); if (onSaved) onSaved(); toast("Запись удалена");
      });
    });
  }

  // Факт прошедших месяцев: ошибка в цифре иначе остаётся в графике навсегда.
  function openFactHistoryEditor(onSaved) {
    const months = Object.keys(goal.log || {}).sort().reverse();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Факт по месяцам</h2>
      <p class="sheet-sub">Текущий месяц правится кнопкой «Внести факт». Здесь — закрытые.</p>
      ${months.length ? months.map((mk) => `
        <div class="ed-card"><span class="field-cap">${esc(monthTitle(mk))}</span>
          <input class="inp money-inp" data-fh="${mk}" inputmode="numeric" value="${(goal.log[mk].fact || 0).toLocaleString("ru-RU")}">
          <div class="sheet-sub">планка была ${fmtMoney(goal.log[mk].plan || 0)}</div></div>`).join("")
        : `<div class="empty-note">Прошедших месяцев пока нет.</div>`}
      ${months.length ? `<button class="sheet-btn" id="fh-save">Сохранить</button>` : ""}
    `, (wrap, close) => {
      wrap.querySelector("#fh-save")?.addEventListener("click", () => {
        wrap.querySelectorAll("[data-fh]").forEach((el) => {
          const mk = el.dataset.fh, v = parseMoney(el.value);
          const rec = goal.log[mk]; if (!rec) return;
          rec.fact = v; rec.closed = rec.plan > 0 && v >= rec.plan;
        });
        recalcFromLog();
        saveGoal(); close(); if (onSaved) onSaved(); toast("История исправлена");
      });
    });
  }

  /* ── Вечерний чек-ин ──────────────────────────────────────────────────────── */
  // «Завтра первым делом я…» — утром подставляется в шаг дня.
  // Берём самый свежий ответ из вечернего чек-ина и техники evening-replay.
  function setTomorrow(text) { dayRec(todayKey()).tomorrow = (text || "").trim(); saveHistory(); }
  function latestTomorrow() {
    let best = null;
    for (const k in history) {                       // из чек-ина
      const r = history[k];
      if (r && r.tomorrow && r.tomorrow.trim()) { const ts = (r.checkin && r.checkin.ts) || 0;
        if (!best || ts >= best.ts) best = { text: r.tomorrow.trim(), ts }; }
    }
    const j = journal.find((e) => e.techId === "evening-replay" && e.values && e.values.tomorrow && e.values.tomorrow.trim());
    if (j && (!best || j.ts >= best.ts)) best = { text: j.values.tomorrow.trim(), ts: j.ts };
    return best ? best.text : "";
  }

  function openCheckinSheet() {
    const action = getAction();
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Сделал шаг дня?</h2>
      <div class="ci-quote">${esc(action)}</div>
      <label class="field"><span class="field-cap">Одна строка — как прошло</span>
        <textarea id="ci-note" rows="2" class="ta" placeholder="Коротко: что сделал / что помешало"></textarea></label>
      <label class="field"><span class="field-cap">Лучший момент дня — спасибо за… <span class="cap-opt">необязательно</span></span>
        <textarea id="ci-best" rows="2" class="ta" placeholder="За что сегодня спасибо"></textarea></label>
      <label class="field"><span class="field-cap">Завтра первым делом я…</span>
        <textarea id="ci-tmw" rows="2" class="ta" placeholder="Утром это подставится в шаг дня">${esc(getCheckin() ? "" : "")}</textarea></label>
      <div class="ci-btns">
        <button class="sheet-btn danger-soft" id="ci-no">Нет</button>
        <button class="sheet-btn" id="ci-yes">Да, сделал</button>
      </div>
      <button class="btn-text ci-fact" id="ci-fact">Внести факт за месяц →</button>
    `, (wrap, close) => {
      const val = (id) => wrap.querySelector(id).value.trim();
      const finish = (done) => {
        const note = val("#ci-note"), best = val("#ci-best"), tmw = val("#ci-tmw");
        setCheckin(done, note);
        if (tmw) setTomorrow(tmw);
        saveAnswers("_day",
          { action: getAction(), note: note || (done ? "сделано" : "не сделано"), best, tomorrow: tmw },
          { action: "Шаг дня", note: "Как прошло", best: "Лучший момент дня — спасибо за…", tomorrow: "Завтра первым делом я…" });
        close();
      };
      wrap.querySelector("#ci-yes").addEventListener("click", () => {
        finish(true); beep(720, 0.16); haptic(20);
        const s = computeStreak(); render_current_view();
        toast(s > 0 ? `🔥 ${s} ${plural(s, "день", "дня", "дней")} подряд` : "Отмечено");
      });
      wrap.querySelector("#ci-no").addEventListener("click", () => {
        finish(false); render_current_view(); toast("Отмечено. Пересними этот день вечером — завтра реванш");
      });
      wrap.querySelector("#ci-fact").addEventListener("click", () => { close(); setTimeout(openFactSheet, 240); });
    });
  }

  /* ═════════════════════════════════════════════════════════════════════════
     ПЛЕЕР ТЕХНИКИ / ПРОГРАММЫ
     ═════════════════════════════════════════════════════════════════════════ */
  const Player = (function () {
    const root = document.getElementById("player");
    let slides = [], pos = 0, ctx = null, cleanup = null, runAnswers = {}, goNext = advance;

    function openTechnique(t, opts) {
      if (!t) return;
      // Своя техника без экранов — не запускаем, зовём добавить.
      if (!C.stepsFull(t).length) {
        toast("В технике нет экранов — добавь");
        setTimeout(() => openStepsEditor(t.id, render_current_view), 500);
        return;
      }
      ctx = { kind: "technique", title: t.title, accent: t.accent, opts: opts || {}, tech: t };
      slides = C.stepsFull(t).map((step) => ({ tech: t, step }));
      if (!takesAction(C.stepsFull(t))) slides.push({ commit: true, tech: t });
      slides.push({ final: true, tech: t });
      start();
    }
    function openProgram(prog) {
      const techs = progTechs(prog);
      if (!techs.length) { toast("В программе нет техник — добавь"); setTimeout(() => openProgramsEditor(render_current_view), 500); return; }
      ctx = { kind: "program", title: prog.title, accent: prog.accent, prog, auto: prog.flow === "auto" };
      slides = [];
      // Карточка-перебивка между техниками нужна в длинной программе, чтобы не
      // потеряться. В ежедневном утре из двух техник она только добавляет тап:
      // название техники и так видно в шапке экрана.
      const withTransitions = techs.length > 2;
      techs.forEach((t, i) => {
        if (withTransitions) slides.push({ transition: true, tech: t, pos: { i: i + 1, n: techs.length } });
        C.stepsProgram(t).forEach((step) => slides.push({ tech: t, step, prog: true }));
      });
      // Если в программе шаг дня берётся прямо из её полей (round-day), служебный
      // слайд обязательства не показываем — иначе он спрашивает то же самое дважды.
      // А если такого поля нет (или владелец спрятал тот экран), слайд возвращаем:
      // иначе стрик нечем закрывать. Правило общее, в том числе для своих программ.
      if (!slides.some((x) => x.step)) {
        toast("В программе нет экранов — добавь"); setTimeout(() => openProgramsEditor(render_current_view), 500); return;
      }
      // В аудио-утре печатать нечего: шаг дня приходит с вечернего чек-ина, а
      // утро закрывается самим прохождением. Поэтому экран обязательства — только
      // для программ, где его некому заменить.
      const asksAction = ctx.auto || takesAction(slides.filter((x) => x.step).map((x) => x.step));
      if (!asksAction) slides.push({ commit: true, tech: techs[techs.length - 1] || null, program: prog });
      slides.push({ final: true, program: prog });
      start(readResume(prog.id));
    }

    /* Незаконченное утро запоминается: «Включить трек» уводит в музыкальное
       приложение, и вернувшись, он должен попасть на тот же экран. Храним два
       часа и только сегодняшнее. */
    const RESUME_KEY = "mr.resume", RESUME_MS = 2 * 60 * 60 * 1000;
    function saveResume() {
      if (ctx.kind !== "program" || !ctx.prog) return;
      try { localStorage.setItem(RESUME_KEY, JSON.stringify({ prog: ctx.prog.id, pos, answers: runAnswers,
                                                               day: todayKey(), ts: Date.now() })); } catch {}
    }
    function clearResume() { try { localStorage.removeItem(RESUME_KEY); } catch {} }
    function readResume(progId) {
      try {
        const r = JSON.parse(localStorage.getItem(RESUME_KEY) || "null");
        if (!r || r.prog !== progId) return null;
        if (r.day !== todayKey()) return null;              // вчерашнее утро не продолжаем
        if (Date.now() - (r.ts || 0) > RESUME_MS) return null;
        return r;
      } catch { return null; }
    }

    const takesAction = (steps) => steps.some((st) => (st.fields || []).some((f) => f.action));

    function start(from) {
      pos = (from && from.pos) || 0;
      runAnswers = (from && from.answers) || {};
      if (pos >= slides.length - 1) { pos = 0; runAnswers = {}; }
      root.hidden = false; document.body.style.overflow = "hidden";
      if (ctx.auto) holdWake();
      // Вернулся в недопройденное утро уже после «Выхода» — музыка там успела
      // включиться, и без неё оставшиеся экраны идут в тишине.
      if (from && C.pref("trackMode") === "builtin"
          && slides.slice(0, pos).some((x) => x.step && x.step.action === "track-play")) {
        Track.keepAlive(true); Track.start();
      }
      render();
    }
    function close() {
      stopStep(); dropWake();
      if (!Track.kept()) Track.stop();      // с «Выхода» трек идёт с ним в работу
      root.hidden = true; document.body.style.overflow = ""; root.innerHTML = ""; render_current_view();
    }
    function stopStep() { stepCtl = null; if (cleanup) { try { cleanup(); } catch {} cleanup = null; } }
    function advance() { stopStep(); if (pos < slides.length) pos++; haptic(10); render(); }

    const ANCHOR = /first|step|action|then|transfer|continue|repeat|next/i;
    function suggestDayAction() {
      if (getAction()) return getAction();
      for (const k in runAnswers) if (ANCHOR.test(k) && runAnswers[k]) return runAnswers[k];
      return "";
    }

    // Экраны берутся из слоя заново на каждый рендер: правка через ✎ видна сразу.
    function fresh(slide) {
      if (!slide || !slide.step || !slide.tech) return slide;
      const t = byId(slide.tech.id) || slide.tech;
      const st = C.stepsFull(t).find((s) => s.id === slide.step.id);
      if (st) { slide.tech = t; slide.step = st; }
      return slide;
    }

    function render() {
      stopStep();
      const total = slides.length, accent = ctx.accent, slide = fresh(slides[pos]);
      const progPct = Math.round((pos / (total - 1)) * 100);
      if (slide && slide.final) { renderFinal(slide); return; }

      const techForKicker = slide.tech || ctx.tech;
      const tpos = ctx.kind === "program" ? curTechPos() : "";
      const kicker = ctx.kind === "program"
        ? `<span class="k-emoji">${esc(techForKicker ? techForKicker.emoji : "🌅")}</span> ${esc(ctx.title)}${tpos ? ` · ${tpos}` : ""}`
        : `<span class="k-emoji">${esc(techForKicker ? techForKicker.emoji : "✨")}</span> ${esc(ctx.title)}`;

      let stage = "", footLabel = "Дальше", footGhost = false, ledStage = false;
      if (slide.transition) { stage = stageTransition(slide); footLabel = ctx.auto ? "Дальше" : "Начать технику"; }
      else if (slide.commit) { stage = stageCommit(); footLabel = "Взять шаг на день"; }
      else { const r = stageForStep(slide.step, slide.tech); stage = r.html; footLabel = r.footLabel || footLabel; footGhost = !!r.footGhost; ledStage = !!r.led; }

      const isLastContent = pos === slides.length - 2;
      if (isLastContent && footLabel === "Дальше") footLabel = ctx.kind === "program" ? "Завершить утро" : "Готово";

      root.innerHTML = `
        <div class="player-top">
          <button class="p-close" aria-label="Закрыть">✕</button>
          <div class="p-progress"><i style="width:${progPct}%; --pcolor:${accent}"></i></div>
          <div class="p-count">${Math.min(pos + 1, total - 1)}/${total - 1}</div>
          ${slide.step ? `<button class="p-edit" data-stepedit title="Изменить текст этого экрана" aria-label="Изменить текст">✎</button>` : ""}
        </div>
        <div class="p-scroll"><div class="p-stage step-anim" style="--pcolor:${accent}">
          <div class="p-kicker">${kicker}</div>${stage}
        </div></div>
        <div class="p-foot" style="--pcolor:${accent}">
          <button class="p-next ${footGhost ? "ghost" : ""}">${footLabel}</button>
          ${slide.step && (slide.step.type === "timer" || slide.step.type === "breath") ? `<button class="p-skip">Пропустить</button>` : ""}
        </div>`;

      saveResume();
      root.querySelector(".p-close").addEventListener("click", close);
      // Один путь вперёд для кнопки и для свайпа: иначе свайп по экрану с полями
      // уносил бы дальше, не сохранив ответ.
      goNext = () => {
        const st = slide.step;
        if (st && st.type === "prompt") { if (!collectAnswers(slide)) return; }
        else if (st && st.type === "ifthen" && st.mode === "pick") { if (!savePick(slide)) return; }
        else if (st && st.type === "raisebar") { if (!applyRaiseBar()) return; }
        else if (slide.commit) { saveCommit(); }
        advance();
      };
      root.querySelector(".p-next").addEventListener("click", () => goNext());
      root.querySelector(".p-skip")?.addEventListener("click", advance);
      // Перебивка «техника N из 6» в автопотоке держится пару секунд и уходит
      // сама: утро он проходит с закрытыми глазами, нажимать нечего.
      if (slide.transition && ctx.auto) {
        const to = setTimeout(advance, 2600);
        cleanup = () => clearTimeout(to);
      }
      root.querySelector("[data-stepedit]")?.addEventListener("click", () => openStepEditor(slide.step, slide.tech, () => render()));

      if (!slide.transition && !slide.commit && slide.step) {
        const st = slide.step;
        if (st.action === "track-play" && C.pref("trackMode") === "builtin") { Track.keepAlive(true); Track.start(); }
        if (st.type === "timer") runTimer(st);
        else if (st.type === "breath") runBreath(st);
        else if (ledStage) runLed(st, { advanceAtEnd: !!ctx.auto });
        else if (st.type === "prompt") setTimeout(() => root.querySelector(".fields textarea,.fields input")?.focus(), 350);
        else if (st.type === "ifthen" && st.mode === "pick") wirePick(slide);
        if (st.type === "affirm" || st.from === "affirmations")
          root.querySelector("[data-afedit]")?.addEventListener("click", () => openAffirmEditor(() => render()));
        root.querySelector("[data-trackedit]")?.addEventListener("click", () => openTrackEditor(() => render()));
        if ((st.action === "track" || st.action === "track-play") && C.pref("trackMode") === "builtin") wireTrack();
        wireStageTaps();
      }
    }

    /* Утро он проходит с закрытыми глазами, поэтому управление — не кнопки, а
       жесты по всему экрану: тап — пауза, долгий тап — повторить шаг, свайп —
       соседний экран. Кнопки внизу остаются для тех, кто открыл глаза. */
    function wireStageTaps() {
      if (!ctx.auto) return;
      const stage = root.querySelector(".p-stage"); if (!stage) return;
      let x0 = 0, y0 = 0, longTimer = null, longFired = false, downId = null;
      const isControl = (el) => !!(el && el.closest && el.closest("button, a, textarea, input, select, .track-player"));
      stage.addEventListener("pointerdown", (e) => {
        if (isControl(e.target)) return;
        x0 = e.clientX; y0 = e.clientY; longFired = false; downId = e.pointerId;
        longTimer = setTimeout(() => { longFired = true; haptic(25); render(); }, 650);   // повторить шаг
      });
      stage.addEventListener("pointerup", (e) => {
        if (longTimer) { clearTimeout(longTimer); longTimer = null; }
        // Палец должен был лечь на ЭТОТ экран: после «повторить шаг» разметка
        // уже новая, и чужой pointerup на ней читался бы как свайп из угла.
        if (downId === null || e.pointerId !== downId) return;
        downId = null;
        if (longFired || isControl(e.target)) return;
        const dx = e.clientX - x0, dy = e.clientY - y0;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) goNext();
          else if (pos > 0) {
            // Назад — мимо перебивки «техника N из 6»: она в автопотоке сама
            // уходит вперёд через 2,6 с, и шаг назад упирался бы в неё.
            let to = pos - 1;
            while (to > 0 && slides[to] && slides[to].transition) to--;
            stopStep(); pos = to; haptic(10); render();
          }
          return;
        }
        if (Math.abs(dx) < 16 && Math.abs(dy) < 16 && stepCtl) {
          const p = stepCtl.toggle(); haptic(12); toast(p ? "Пауза" : "Дальше идём");
        }
      });
      stage.addEventListener("pointercancel", () => { if (longTimer) { clearTimeout(longTimer); longTimer = null; } downId = null; });
      // Палец лежит, а шаг тем временем ушёл сам — отложенный «повтор» не должен
      // перезапускать уже другой экран.
      const prev = cleanup;
      cleanup = () => { if (longTimer) { clearTimeout(longTimer); longTimer = null; } if (prev) try { prev(); } catch {} };
    }

    /* Экран гаснет — голос должен продолжать. Блокировку снимаем на выходе. */
    let wake = null;
    async function holdWake() {
      // Система снимает блокировку, когда приложение уходит в фон: объект остаётся,
      // но с released === true. Без этой проверки повторный запрос — пустышка.
      try { if ((!wake || wake.released) && navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch {}
    }
    function dropWake() { try { wake && wake.release(); } catch {} wake = null; }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !root.hidden && ctx && ctx.auto) holdWake();
    });

    function curTechPos() {
      if (ctx.kind !== "program") return "";
      const techs = progTechs(ctx.prog), n = techs.length;
      if (n <= 1) return "";
      const slide = slides[pos];
      if (slide && slide.commit) return `${n}/${n}`;
      // Перебивок может не быть, поэтому считаем по технике самого экрана.
      const tid = slide && slide.tech && slide.tech.id;
      const i = techs.findIndex((t) => t.id === tid);
      return `${i >= 0 ? i + 1 : 1}/${n}`;
    }

    // Встроенный плеер: одна большая кнопка, время и полоска — больше на экране
    // в 6 утра ничего и не нужно.
    function trackPlayerHTML() {
      const on = Track.playing(), d = Track.duration(), t = Track.time();
      const pct = d > 0 ? Math.min(100, (t / d) * 100) : 0;
      return `
        <div class="track-player${on ? " on" : ""}" id="trk">
          <button class="trk-play" data-trk-play aria-label="${on ? "Пауза" : "Играть"}">${on ? "⏸" : "▶"}</button>
          <div class="trk-body">
            <div class="trk-bar" data-trk-bar><i style="width:${pct}%"></i></div>
            <div class="trk-time"><span>${fmtClockSec(t)}</span><span>${d > 0 ? fmtClockSec(d - t) : "выход"}</span></div>
          </div>
        </div>
        <p class="trk-err" id="trk-err"${Track.failed() ? "" : " hidden"}>Трек не открылся. Проверь файл ${esc(Track.src)} или поставь свою ссылку кнопкой ниже.</p>`;
    }
    // Плеер обновляется сам, без перерисовки экрана: перерисовка сбросила бы
    // анимацию и фокус, а трек тикает каждую секунду.
    function wireTrack() {
      const box = root.querySelector("#trk"); if (!box) return;
      const paint = () => {
        const b = root.querySelector("#trk"); if (!b) return;
        const on = Track.playing(), d = Track.duration(), t = Track.time();
        b.classList.toggle("on", on);
        const btn = b.querySelector(".trk-play");
        btn.textContent = on ? "⏸" : "▶";
        btn.setAttribute("aria-label", on ? "Пауза" : "Играть");
        b.querySelector(".trk-bar i").style.width = (d > 0 ? Math.min(100, (t / d) * 100) : 0) + "%";
        const times = b.querySelectorAll(".trk-time span");
        times[0].textContent = fmtClockSec(t);
        times[1].textContent = d > 0 ? fmtClockSec(d - t) : "выход";
        const err = root.querySelector("#trk-err");
        if (err) err.hidden = !Track.failed();   // иначе про сломанный файл узнать неоткуда
      };
      const off = Track.on(paint);
      box.querySelector("[data-trk-play]").addEventListener("click", () => { haptic(12); Track.toggle(); });
      box.querySelector("[data-trk-bar]").addEventListener("click", (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        Track.seek((e.clientX - r.left) / r.width);
      });
      const prev = cleanup;
      cleanup = () => { off(); if (prev) try { prev(); } catch {} };   // трек не глушим: он играет дальше
      paint();
    }

    function stageTransition(slide) {
      const t = slide.tech;
      return `<h1 class="p-h1">${esc(t.title)}</h1><p class="p-lead">${esc(t.tagline)}</p><div style="margin-top:auto"></div>`;
    }

    function stageCommit() {
      const sug = suggestDayAction();
      return `
        <h1 class="p-h1">${esc(C.ui("commitTitle"))}</h1>
        <p class="prompt-note">${esc(C.ui("commitNote", { "сумма": fmtMoney(goal.target) }))}</p>
        <div class="fields"><div class="field"><textarea id="dayaction" rows="3" placeholder="Сегодня я сделаю…">${esc(sug)}</textarea></div></div>
        <div class="commit-hint">${esc(C.ui("commitHint"))}</div>`;
    }
    function saveCommit() { const v = root.querySelector("#dayaction"); if (v) setAction(v.value); }

    function stageForStep(step, tech) {
      switch (step.type) {
        case "intro": return { html: `<h1 class="p-h1">${esc(tech.title)}</h1><p class="p-body-txt">${esc(step.body)}</p>` };
        case "text": {
          // from:"affirmations" — экран показывает весь список «Моих аффирмаций»,
          // чтобы правка в одном месте меняла и его, и технику в библиотеке.
          if (step.from === "affirmations") return affirmListStage(step);
          // Ведомый экран: голос говорит, смотреть не на что — кольцо и строка.
          if (ctx.auto && isLedStep(step) && step.action !== "track-play") return {
            html: `
              ${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}
              ${ringHTML("", step.seconds, step.note || "")}
              ${step.body ? `<p class="p-body-txt">${esc(step.body)}</p>` : ""}`,
            led: true, footGhost: true };
          // Ссылку он задаёт сам, но она же приезжает из резервной копии: пускаем
          // только http(s), чтобы javascript: в href ничего не исполнил.
          const isTrack = step.action === "track" || step.action === "track-play";
          const raw = isTrack ? String(C.pref("trackUrl") || "").trim() : "";
          const link = /^https?:\/\//i.test(raw) ? raw : "";
          const mode = isTrack ? C.pref("trackMode") : "off";
          // «Выход под трек»: музыка включается сама и дальше играет под голос.
          if (step.action === "track-play") return {
            html: `
              ${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}
              ${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}
              ${mode === "builtin" ? trackPlayerHTML() : ""}
              ${mode === "link" && link ? `<a class="track-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">▶ Включить трек</a>` : ""}
              ${mode !== "builtin" ? `<button class="af-edit" data-trackedit>${mode === "link" && !link ? "🎧 Задать ссылку на трек" : "🎧 Трек выхода"}</button>` : ""}
              ${ctx.auto ? ringHTML("", step.seconds, "") : ""}`,
            led: !!ctx.auto, footGhost: !!ctx.auto };
          return { html: `
            ${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}
            ${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}
            <p class="p-body-txt">${esc(step.body || "")}</p>
            ${mode === "builtin" ? trackPlayerHTML() : ""}
            ${mode === "link" && link ? `<a class="track-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">▶ Включить трек</a>` : ""}
            ${step.action === "track" ? `<button class="af-edit" data-trackedit>${mode === "link" && !link ? "🎧 Задать ссылку на трек" : "🎧 Трек выхода"}</button>` : ""}` };
        }
        case "ifthen": {
          if (step.mode === "pick") {
            const list = pickList();
            const btns = list.map((p, i) => `<button class="pick-btn" data-pick="${i}"><b>${esc(p.if)}</b><span>→ ${esc(p.then)}</span></button>`).join("");
            return { html: `
              <h1 class="p-h1">${esc(step.title || "Что сегодня может сбить")}</h1>
              ${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}
              <div class="picks">${btns}<button class="pick-btn new" data-pick="new">＋ своё</button></div>
              <div class="fields" id="pick-fields" hidden>
                <div class="field"><span class="field-cap">ЕСЛИ</span><textarea rows="2" data-fid="obstacle" placeholder="что может сбить"></textarea></div>
                <div class="field"><span class="field-cap">ТО</span><textarea rows="2" data-fid="plan" placeholder="что я делаю вместо этого"></textarea></div>
              </div>`, footLabel: "Сохранить и дальше" };
          }
          return { html: `
            <h1 class="p-h1">${esc(step.title || C.ui("ifthenTitle"))}</h1>
            <div class="try-card"><div class="ty-body">⚡ ${esc(mainIfThenText())}</div></div>
            <p class="prompt-note" style="margin-top:14px">${esc(step.note || C.ui("ifthenNote"))}</p>
            ${ctx.auto && isLedStep(step) ? ringHTML("", step.seconds, "") : ""}`,
            led: !!(ctx.auto && isLedStep(step)), footGhost: !!(ctx.auto && isLedStep(step)) };
        }
        case "scheme": {
          const cards = step.cards.map((c, i) => `<div class="sc"><span class="sc-num">${i + 1}</span><div class="sc-label">${esc(c.label)}</div><div class="sc-text">${esc(c.text)}</div></div>`).join("");
          return { html: `<h1 class="p-h1">${esc(step.title || "Схема действия")}</h1><div class="scheme">${cards}</div>${step.note ? `<div class="scheme-note">${esc(step.note)}</div>` : ""}` };
        }
        case "example": return { html: `<h1 class="p-h1">Как это выглядит</h1><div class="quote">${step.meta ? `<div class="q-meta">${esc(step.meta)}</div>` : ""}<div class="q-body">${esc(step.body)}</div></div>` };
        case "try": return { html: `<h1 class="p-h1">${esc(step.title || "Попробуй")}</h1><div class="try-card"><div class="ty-body">${esc(step.body)}</div></div>` };
        case "research": return { html: `<h1 class="p-h1">${esc(step.title || "Что показало исследование")}</h1><div class="study">${step.subtitle ? `<div class="st-sub">${esc(step.subtitle)}</div>` : ""}<div class="st-body">${esc(step.body)}</div>${step.chart ? chartHTML(step.chart) : ""}${step.source ? `<div class="st-source">Источник: <b>${esc(step.source)}</b></div>` : ""}</div>` };
        case "affirm": return affirmListStage(step);
        case "timer": return { html: timerHTML(step), footLabel: "Дальше", footGhost: true };
        case "breath": return { html: breathHTML(step), footLabel: "Дальше", footGhost: true };
        case "raisebar": {
          const suggest = Math.round((goal.target * 1.2) / 10000) * 10000;
          return { html: `
            <h1 class="p-h1">${esc(C.ui("raisebarTitle"))}</h1>
            <p class="prompt-note">${esc(C.ui("raisebarNote", { "сумма": fmtMoney(goal.target) }))}</p>
            <label class="field"><span class="field-cap">Следующая планка, ₽</span>
              <input id="raisebar-inp" class="money-inp" inputmode="numeric" value="${suggest.toLocaleString("ru-RU")}"></label>
            <div id="raisebar-warn" class="raisebar-warn" hidden>⚠️ Это ниже уже достигнутого уровня (${fmtShort(goal.floor)}).</div>`,
            footLabel: "Поднять планку" };
        }
        case "prompt": {
          const fields = step.fields.map((f) => {
            const cap = f.caption ? `<span class="field-cap">${esc(f.caption)}</span>` : "";
            return `<div class="field">${cap}<textarea rows="2" data-fid="${f.id}" placeholder="${esc(f.placeholder || "")}">${esc(prefillFor(f, tech))}</textarea></div>`;
          }).join("");
          return { html: `<h1 class="p-h1">${esc(step.title)}</h1>${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}<div class="fields">${fields}</div>`, footLabel: "Сохранить и дальше" };
        }
        default: return { html: `<p class="p-body-txt">${esc(step.body || "")}</p>` };
      }
    }

    function affirmListStage(step) {
      const items = C.affirmations().map((t, i) =>
        `<div class="af-line"><span class="af-num">${i + 1}</span><div class="af-text">${esc(t)}</div></div>`).join("");
      // В аудио-утре этот экран тоже ведомый: голос называет формулы, список на
      // экране — для тех, кто открыл глаза, и кольцо показывает, сколько осталось.
      const led = !!(ctx.auto && isLedStep(step));
      return {
        html: `<h1 class="p-h1">${esc(step.title || "Мои аффирмации")}</h1>${step.note ? `<p class="prompt-note">${esc(step.note)}</p>` : ""}
          ${led ? ringHTML("", step.seconds, "") : ""}
          ${C.voiceStale("affirmations") && voiceFileFor(step) ? `<p class="prompt-note">Голос называет другие формулы: список правился после записи.</p>` : ""}
          <div class="af-list">${items || `<div class="empty-note">Список пуст — добавь свои.</div>`}</div><button class="af-edit" data-afedit>✏️ Редактировать</button>`,
        led, footGhost: led };
    }

    /* prefill: "tomorrow" — из вечернего «Завтра первым делом я…»;
       "last" — прошлый ответ на это же поле; иначе пусто/значение по умолчанию. */
    function prefillFor(f, tech) {
      const last = lastAnswerFor(tech.id, f.id);
      if (f.prefill === "tomorrow") return latestTomorrow() || last || f.value || "";
      if (f.prefill === "none") return f.value || "";
      return last || f.value || "";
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
      const values = {}, labels = {};
      root.querySelectorAll(".fields [data-fid]").forEach((el) => {
        const v = el.value.trim(); values[el.dataset.fid] = v; runAnswers[el.dataset.fid] = v;
        const cap = el.parentElement.querySelector(".field-cap");
        labels[el.dataset.fid] = cap ? cap.textContent.trim() : (el.placeholder || el.dataset.fid);
      });
      // Поле с action:true — это и есть шаг дня, отдельного обязательства не будет.
      const act = (slide.step.fields || []).find((f) => f.action);
      if (act && values[act.id]) { if (!takeDayAction(values[act.id])) return false; }
      saveAnswers(slide.tech.id, values, labels);
      return true;
    }

    // Шаг дня уже взят — показываем текущий и спрашиваем, менять ли.
    function takeDayAction(text) {
      const cur = getAction();
      if (cur && cur.trim() && cur.trim() !== text.trim()) {
        if (!confirm(`Шаг дня уже взят:\n\n${cur}\n\nЗаменить на:\n\n${text}`)) return true;
      }
      setAction(text);
      return true;
    }

    // Экран «что может сбить» с выбором из «Моих если-то», чаще выбранные — выше.
    const pickList = () => C.ifthens().slice().sort((a, b) => (b.uses || 0) - (a.uses || 0));
    function wirePick(slide) {
      const fields = root.querySelector("#pick-fields");
      const list = pickList();
      const setPair = (p) => {
        fields.hidden = false;
        fields.querySelector('[data-fid="obstacle"]').value = p ? p.if : "";
        fields.querySelector('[data-fid="plan"]').value = p ? p.then : "";
      };
      root.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => {
        root.querySelectorAll("[data-pick]").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        const k = b.dataset.pick;
        setPair(k === "new" ? null : list[Number(k)]);
        if (k === "new") setTimeout(() => fields.querySelector("textarea")?.focus(), 120);
      }));
    }
    function savePick(slide) {
      const obstacle = root.querySelector('[data-fid="obstacle"]')?.value.trim() || "";
      const plan = root.querySelector('[data-fid="plan"]')?.value.trim() || "";
      if (!obstacle && !plan) { toast("Выбери помеху или напиши свою"); return false; }
      runAnswers.obstacle = obstacle; runAnswers.plan = plan;
      C.useIfthen({ if: obstacle, then: plan });  // поднимает пару в списке или добавляет новую
      saveAnswers(slide.tech.id, { obstacle, plan }, { obstacle: "ЕСЛИ (что может сбить)", plan: "ТО (мой ответ)" });
      return true;
    }

    /* ── Ведомый шаг ──────────────────────────────────────────────────────
       Голос ведёт, экран показывает только кольцо и одну строку. Таймер,
       дорожка и `hold` (тишина после неё) считаются вместе: шаг кончается,
       когда кончились оба, и только потом идёт переход. ─────────────────── */
    let stepCtl = null;                 // пауза текущего шага — её дергает тап по экрану
    function ringHTML(label, seconds, hint) {
      return `<div class="timer-wrap"><div class="ring"><svg viewBox="0 0 240 240"><circle class="ring-bg" cx="120" cy="120" r="${RR}" stroke-width="14"/><circle class="ring-fg" cx="120" cy="120" r="${RR}" stroke-width="14" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><div class="ring-mid"><div class="ring-time">${fmtClock(seconds)}</div><div class="ring-label">${esc(label || "")}</div></div></div>${hint ? `<div class="timer-hint">${esc(hint)}</div>` : ""}</div>`;
    }
    function runLed(step, opts) {
      const o = opts || {};
      const total = Math.max(1, Number(step.seconds) || 1);
      const holdTotal = Math.max(0, Number(step.hold) || 0);
      const file = voiceFileFor(step);
      let left = total, holdLeft = holdTotal, phase = "run", paused = false, waiting = false, finished = false;
      const fg = root.querySelector(".ring-fg"), timeEl = root.querySelector(".ring-time"), labelEl = root.querySelector(".ring-label");
      const baseLabel = labelEl ? labelEl.textContent : "";
      const pauseBtn = root.querySelector('[data-act="pause"]');
      const paint = () => {
        const shown = phase === "hold" ? holdLeft : Math.max(0, left);
        if (fg) fg.style.strokeDashoffset = String(CIRC * (1 - Math.max(0, left) / total));
        if (timeEl) timeEl.textContent = fmtClock(shown);
        if (labelEl) labelEl.textContent = paused ? "пауза" : phase === "hold" ? "тишина" : (waiting ? "слушай" : baseLabel);
      };
      let goTo = null;
      function finish() {
        if (finished) return; finished = true;
        clearInterval(iv); beep(560); haptic([20, 60, 20]);
        if (o.advanceAtEnd) goTo = setTimeout(advance, 450);
        else { paint(); }
      }
      function toHold() {
        if (holdTotal > 0) { phase = "hold"; paint(); } else finish();
      }
      function maybeDone() { if (phase === "run" && left <= 0 && !waiting) toHold(); }
      let voiceGoing = false;
      if (file) {
        waiting = true;
        Voice.play(file, () => { waiting = false; voiceGoing = false; paint(); maybeDone(); }, { loud: !!step.trackPeak })
          .then((ok) => { voiceGoing = !!ok; if (!ok) { waiting = false; paint(); maybeDone(); } });
      }
      paint();
      const iv = setInterval(() => {
        if (paused) return;
        if (phase === "hold") { holdLeft--; if (holdLeft <= 0) finish(); else paint(); return; }
        if (left > 0) { left--; paint(); }
        if (left <= 0 && !waiting) toHold();
      }, 1000);
      stepCtl = {
        paused: () => paused,
        toggle() {
          paused = !paused;
          if (paused) { Voice.pause(); Track.pause(); } else { Voice.resume(); Track.resume(); }
          if (pauseBtn) pauseBtn.textContent = paused ? "Продолжить" : "Пауза";
          paint(); return paused;
        },
      };
      pauseBtn?.addEventListener("click", () => stepCtl.toggle());
      cleanup = () => {
        clearInterval(iv); if (goTo) clearTimeout(goTo);
        Voice.stop();
        // Шаг покинут на паузе — трек на ней бы и остался: остальное утро
        // прошло бы в тишине, хотя на экране ничего об этом не говорит.
        if (paused) Track.resume();
        stepCtl = null;
      };
    }

    const RR = 104, CIRC = 2 * Math.PI * RR;
    const fmtClock = (s) => { const m = Math.floor(s / 60); return m ? `${m}:${pad(s % 60)}` : String(s); };
    function timerHTML(step) {
      return `<div class="timer-wrap"><div class="ring"><svg viewBox="0 0 240 240"><circle class="ring-bg" cx="120" cy="120" r="${RR}" stroke-width="14"/><circle class="ring-fg" cx="120" cy="120" r="${RR}" stroke-width="14" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><div class="ring-mid"><div class="ring-time">${fmtClock(step.seconds)}</div><div class="ring-label">${esc(step.label || "")}</div></div></div>${step.hint ? `<div class="timer-hint">${esc(step.hint)}</div>` : ""}<div class="timer-ctrls"><button data-act="pause">Пауза</button></div></div>`;
    }
    // Таймер — частный случай ведомого шага: он всегда уходит дальше сам.
    function runTimer(step) { runLed(step, { advanceAtEnd: true }); }

    function breathHTML(step) {
      return `${step.title ? `<h1 class="p-h1">${esc(step.title)}</h1>` : ""}<div class="breath-wrap"><div class="breath-orb" id="orb" style="transform:scale(.55)"><span id="orbnum"></span></div><div class="breath-phase" id="bphase">Приготовься…</div><div class="breath-sub" id="bsub">Цикл 1 из ${step.cycles || 1}</div></div>`;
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
        // Дыхание идёт без голоса — такт задаёт вибрация: короткий импульс на
        // вдохе и на задержке, длиннее на выдохе. Нет вибро — остаётся кольцо.
        if (step.haptic === "breath") haptic(lbl.includes("выдох") ? 55 : 18);
        if (target != null) { orb.style.transition = `transform ${p.seconds}s linear`; orb.style.transform = `scale(${target})`; }
        num.textContent = left;
      }
      let goTo = null;
      function finish() { clearInterval(iv); beep(560); haptic(30); goTo = setTimeout(advance, 400); }
      let paused = false;
      nextPhase();
      iv = setInterval(() => { if (paused) return; left--; if (left <= 0) { nextPhase(); return; } num.textContent = left; }, 1000);
      stepCtl = {
        paused: () => paused,
        toggle() {
          paused = !paused;
          if (paused) { Track.pause(); orb.style.transition = "none"; } else Track.resume();
          phaseEl.textContent = paused ? "Пауза" : (pattern[idx] || {}).label || "";
          return paused;
        },
      };
      cleanup = () => { clearInterval(iv); if (goTo) clearTimeout(goTo); if (paused) Track.resume(); stepCtl = null; };
    }

    // «Гонг» — конец утренней программы. Не «готово», а звонок к началу боя.
    function gongStepLine() {
      const saved = (getAction() || "").trim();
      const typed = (runAnswers.wish || "").trim();
      // Показываем то, что реально взято на день: если он отказался заменять
      // утренний шаг, «когда» из этого прогона к нему уже не относится.
      if (saved && typed && saved !== typed) return C.ui("gongStep", { "шаг": saved });
      const wish = typed || saved;
      if (!wish) return "";
      const when = (runAnswers.when || "").trim();
      return C.ui("gongStep", { "шаг": when ? `${wish} · ${when}` : wish });
    }

    function renderFinal(slide) {
      if (!Track.kept()) Track.stop();   // трек с «Выхода» играет и после «Гонга»
      Track.gain(1); dropWake();
      if (ctx.kind === "program" && slide.program) { progTechs(slide.program).forEach((t) => markDone(t.id)); markProgramDone(); }
      else if (slide.tech) { markDone(slide.tech.id); }
      const streak = computeStreak();
      const isProg = ctx.kind === "program";
      const isMorning = isProg && ctx.prog && ctx.prog.weekly !== true;
      const isBar = ctx.tech && ctx.tech.id === "bar-shift";
      const stepLine = isMorning ? gongStepLine() : "";
      const action = getAction();
      const headline = isMorning ? C.ui("gongTitle")
                     : isProg ? `${ctx.title} — пройдено`
                     : isBar ? "Планка сдвинута" : "Готово";
      // Строка дня может быть пустой: пустой абзац на экране не рисуем.
      const sub = isMorning ? C.dayLineFor(new Date().getDay())
                : isProg ? (ctx.prog.subtitle || "")
                : isBar ? `Новый уровень: ${fmtMoney(goal.target)}. Пол не опускается.`
                : slide.tech ? `${slide.tech.title} — отмечено.` : "";
      root.innerHTML = `
        <div class="player-top"><button class="p-close" aria-label="Закрыть">✕</button><div class="p-progress"><i style="width:100%; --pcolor:${ctx.accent}"></i></div><div class="p-count">✓</div></div>
        <div class="done-screen${isMorning ? " gong" : ""}">
          <div class="done-emoji">${esc(isMorning ? "🔔" : (isProg ? (ctx.prog.emoji || "📅") : (isBar ? "📈" : (slide.tech ? slide.tech.emoji : "✅"))))}</div>
          <h2>${esc(headline)}</h2>
          ${sub ? `<p>${esc(sub)}</p>` : ""}
          ${isMorning
            ? (stepLine ? `<div class="done-action">🎯 ${esc(stepLine)}</div>` : "")
            : (action ? `<div class="done-action">🎯 ${esc(action)}</div>` : "")}
          ${streak > 0 ? `<div class="streak-pill">🔥 ${streak} ${plural(streak, "день", "дня", "дней")} подряд · ${esc(C.ui("streakSuffix"))}</div>` : ""}
          <button class="p-next" style="--pcolor:${ctx.accent}; max-width:280px; margin-top:22px">${isMorning ? esc(C.ui("gongBtn")) : "На главную"}</button>
        </div>`;
      clearResume();
      beep(720, 0.18); haptic([15, 40, 15]);
      root.querySelector(".p-close").addEventListener("click", close);
      root.querySelector(".p-next").addEventListener("click", close);
    }

    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !root.hidden) close(); });
    return { openTechnique, openProgram, close, isOpen: () => !root.hidden,
             hasResume: (progId) => !!readResume(progId), dropResume: clearResume };
  })();

  /* ═════════════════════════════════════════════════════════════════════════
     ПРОГРЕСС / СТАТИСТИКА
     ═════════════════════════════════════════════════════════════════════════ */
  function renderStats() {
    const tdy = todayKey();
    const streak = computeStreak();
    const closedToday = dayClosed(tdy);
    const activeDays = closedDaysCount();

    const mr = 42, mc = 2 * Math.PI * mr, ringPct = goalPct(), fr = goalFraming();
    let html = `
      <header class="greeting"><h1 class="hello">Прогресс</h1><div class="date">Деньги — цель, техники — средство</div></header>

      <div class="panel"><h3>Доход по месяцам · факт против планки<button class="mini-edit panel-edit" id="st-facthist" aria-label="Исправить факт">✎</button></h3>${incomeChart()}</div>

      <div class="stat-ring-row">
        <div class="mini-ring"><svg viewBox="0 0 100 100"><circle class="mr-bg" cx="50" cy="50" r="${mr}" stroke-width="10"/><circle class="mr-fg" cx="50" cy="50" r="${mr}" stroke-width="10" stroke-dasharray="${mc}" stroke-dashoffset="${mc * (1 - ringPct / 100)}"/></svg><div class="mr-txt"><div class="mr-num">${fr.won ? "пол" : fmtShort(fr.won ? 0 : (goal.fact < (goal.target || 0) / 2 ? goal.fact : Math.max(0, (goal.target || 0) - goal.fact)))}</div><div class="mr-sub">${fr.won ? "взят" : (goal.fact < (goal.target || 0) / 2 ? "взято" : "осталось")}</div></div></div>
        <div class="sr-info"><h3>${esc(fr.big)}</h3><p>${fr.won ? "Поставь следующую планку — она станет новым полом." : esc(fr.small)}</p></div>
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
    app.querySelector("#st-facthist")?.addEventListener("click", () => openFactHistoryEditor(renderStats));
    app.querySelectorAll("[data-jedit]").forEach((b) => b.addEventListener("click", () =>
      openJournalEntryEditor(Number(b.dataset.jedit), renderStats)));
  }

  function incomeChart() {
    // собрать месяцы из лога + текущий
    const months = Object.keys(goal.log || {}).sort();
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
    const list = journal;
    if (!list.length) return `<div class="empty-note">Пока пусто. Пройди технику с полями — ответы появятся здесь.</div>`;
    return `<div class="journal">${list.slice(0, 20).map((j) => {
      // «_day» — вечерний чек-ин: это не техника, но ответы те же, и прятать их
      // из журнала нечестно — он их вписал.
      const t = j.techId === "_day" ? { emoji: "🌙", title: "Вечер · минута" } : byId(j.techId);
      // Вопрос хранится рядом с ответом, поэтому запись читается даже после
      // переименования поля — в журнале останется та формулировка, что была.
      const lines = Object.keys(j.values).filter((k) => j.values[k] && String(j.values[k]).trim()).map((k) => {
        const q = j.labels && j.labels[k];
        return `${q ? `<div class="jr-q">${esc(q)}</div>` : ""}<div class="jr-line">${esc(j.values[k])}</div>`;
      }).join("");
      if (!lines) return "";
      return `<div class="jr"><div class="jr-head"><span class="jr-title">${t ? esc(t.emoji) + " " + esc(t.title) : "Техника"}</span><span class="jr-date">${esc(shortDate(j.date))}${j.edited ? " · правлено" : ""}</span><button class="mini-edit jr-edit" data-jedit="${j.ts}" aria-label="Изменить запись">✎</button></div>${lines}</div>`;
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
        <div class="set-row"><div class="sr-main"><div class="sr-title">Мои «если-то»</div><div class="sr-desc">${C.ifthens().length} ${plural(C.ifthens().length, "пара", "пары", "пар")} · главная: ${esc(mainIfThenText() || "—")}</div></div>
          <button class="chip" id="edit-ifthen">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Мои аффирмации</div><div class="sr-desc">${C.affirmations().length} ${plural(C.affirmations().length, "строка", "строки", "строк")}${C.affirmCustom() ? " · свои" : " · образец"}${C.voiceStale("affirmations") ? " · озвучка не совпадает" : ""}</div></div>
          <button class="chip" id="edit-affirm">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Строки дня</div><div class="sr-desc">${esc(C.dayLineFor(new Date().getDay()) || "—")}</div></div>
          <button class="chip" id="edit-daylines">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Образ цели</div><div class="sr-desc">${esc((C.vision() || "—").slice(0, 46))}${(C.vision() || "").length > 46 ? "…" : ""}${C.voiceStale("vision") ? " · озвучка не совпадает" : ""}</div></div>
          <button class="chip" id="edit-vision">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Трек выхода</div><div class="sr-desc">${{ builtin: "встроенный трек · играет в приложении", link: C.pref("trackUrl") ? "своя ссылка · откроется в стороннем приложении" : "ссылка не задана", off: "выключен" }[C.pref("trackMode")] || "выключен"}</div></div>
          <button class="chip" id="edit-track">Изменить</button></div>
      </div>

      <div class="set-group">
        <div class="set-row"><div class="sr-main"><div class="sr-title">Утро по умолчанию</div><div class="sr-desc">Что запускает большая карточка</div></div>
          <select id="set-defprog">${PROGRAMS().map((p) => `<option value="${p.id}" ${C.pref("defaultProgram") === p.id ? "selected" : ""}>${esc(p.title)}</option>`).join("")}</select></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">День недели для «Недели»</div><div class="sr-desc">Когда показывать недельный разбор</div></div>
          <select id="set-wday">${["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"].map((d, i) => `<option value="${i}" ${Number(C.pref("weeklyDay")) === i ? "selected" : ""}>${d}</option>`).join("")}</select></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Разделы и техники</div><div class="sr-desc">Порядок на главной, свои разделы и техники${C.ownCount() ? ` · своих: ${C.ownCount()}` : ""}</div></div>
          <button class="chip" id="edit-structure">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Состав программ</div><div class="sr-desc">Какие техники и в каком порядке</div></div>
          <button class="chip" id="edit-progs">Изменить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Голос ведёт утро</div><div class="sr-desc">Дорожки тренера в наушниках; выключи — утро пойдёт по тексту и таймерам</div></div>
          <label class="switch"><input type="checkbox" id="set-voice" ${C.pref("voiceLead") ? "checked" : ""}><span class="sl"></span></label></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Режим правки</div><div class="sr-desc">✎ и «скрыть» прямо на карточках главной</div></div>
          <label class="switch"><input type="checkbox" id="set-editmode" ${C.pref("editMode") ? "checked" : ""}><span class="sl"></span></label></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Тексты интерфейса</div><div class="sr-desc">Девиз, пуш, экран «готово»</div></div>
          <button class="chip" id="edit-ui">Изменить</button></div>
      </div>

      <div class="set-group">
        <div class="set-row"><div class="sr-main"><div class="sr-title">Резервная копия</div><div class="sr-desc">Данные живут только здесь — выгрузи файл</div></div>
          <button class="chip" id="bk-export">Выгрузить</button></div>
        <div class="set-row"><div class="sr-main"><div class="sr-title">Загрузить копию</div><div class="sr-desc">Заменит правки, списки, журнал и цель</div></div>
          <button class="chip" id="bk-import">Загрузить</button></div>
        ${C.hiddenList().length ? `<div class="set-row"><div class="sr-main"><div class="sr-title">Скрытое</div><div class="sr-desc">${C.hiddenList().length} ${plural(C.hiddenList().length, "элемент", "элемента", "элементов")} спрятано</div></div>
          <button class="chip" id="edit-hidden">Показать</button></div>` : ""}
        <div class="set-row"><button class="btn-text sr-main" id="ed-resetall"><div class="sr-title">Сбросить все правки текстов</div><div class="sr-desc">${C.editCount() ? `${C.editCount()} ${plural(C.editCount(), "правка", "правки", "правок")} — вернуть исходные тексты` : "правок нет"}</div></button></div>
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
      <div class="app-foot">${esc(C.ui("footMotto"))} · работает офлайн · данные только на этом устройстве</div>`;
    app.innerHTML = html;

    document.getElementById("edit-goal").addEventListener("click", editGoalSheet);
    document.getElementById("edit-ifthen").addEventListener("click", () => openIfThenEditor(renderSettings));
    document.getElementById("edit-affirm").addEventListener("click", () => openAffirmEditor(renderSettings));
    document.getElementById("edit-daylines").addEventListener("click", () => openDayLinesEditor(renderSettings));
    document.getElementById("edit-vision").addEventListener("click", () => openVisionEditor(renderSettings));
    document.getElementById("edit-track").addEventListener("click", () => openTrackEditor(renderSettings));
    document.getElementById("set-voice").addEventListener("change", (e) => {
      C.setPref("voiceLead", e.target.checked);
      toast(e.target.checked ? "Голос ведёт утро" : "Голос выключен — текст и таймеры");
    });
    document.getElementById("set-defprog").addEventListener("change", (e) => { C.setPref("defaultProgram", e.target.value); toast("Сохранено"); });
    document.getElementById("set-wday").addEventListener("change", (e) => { C.setPref("weeklyDay", Number(e.target.value)); toast("Сохранено"); });
    document.getElementById("set-editmode").addEventListener("change", (e) => { C.setPref("editMode", e.target.checked); toast(e.target.checked ? "Режим правки включён" : "Режим правки выключён"); });
    document.getElementById("edit-structure").addEventListener("click", () => openStructureEditor(renderSettings));
    document.getElementById("edit-progs").addEventListener("click", () => openProgramsEditor(renderSettings));
    document.getElementById("edit-ui").addEventListener("click", () => openUiEditor(renderSettings));
    document.getElementById("edit-hidden")?.addEventListener("click", () => openHiddenEditor(renderSettings));
    document.getElementById("bk-export").addEventListener("click", doExport);
    document.getElementById("bk-import").addEventListener("click", doImport);
    document.getElementById("ed-resetall").addEventListener("click", () => {
      if (!C.editCount()) { toast("Правок нет"); return; }
      if (!confirm("Вернуть все тексты к исходным? Свои разделы и техники, списки, журнал и цель не тронутся.")) return;
      C.resetAll(); renderSettings(); toastUndo("Правки сброшены", renderSettings);
    });
    document.getElementById("rem-on").addEventListener("change", onReminderToggle);
    document.getElementById("rem-time").addEventListener("change", (e) => { settings.reminderTime = e.target.value; saveSettings(); scheduleReminder(); renderSettings(); toast("Время сохранено"); });
    document.getElementById("rem-test").addEventListener("click", testNotification);
    document.getElementById("set-theme").addEventListener("change", (e) => { settings.theme = e.target.value; saveSettings(); applyTheme(); });
    document.getElementById("set-sound").addEventListener("change", (e) => { settings.sound = e.target.checked; saveSettings(); if (e.target.checked) beep(); });
    document.getElementById("set-vibrate").addEventListener("change", (e) => { settings.vibrate = e.target.checked; saveSettings(); haptic(); });
    document.getElementById("btn-install")?.addEventListener("click", doInstall);
    document.getElementById("btn-reset").addEventListener("click", doReset);
  }

  /* ── Карточка техники и раздел ──────────────────────────────────────────── */
  function openTechEditor(id, onSaved) {
    const t = byId(id) || C.srcTech(id); if (!t) return;
    const back = onSaved || renderHome;
    const own = C.isOwnTechnique(id);
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Техника</h2>
      <label class="field"><span class="field-cap">Название</span><input class="inp" data-tk="title" value="${esc(t.title)}"></label>
      <label class="field"><span class="field-cap">Подзаголовок</span><input class="inp" data-tk="subtitle" value="${esc(t.subtitle || "")}"></label>
      <label class="field"><span class="field-cap">Эмодзи</span><input class="inp" data-tk="emoji" value="${esc(t.emoji || "")}"></label>
      <label class="field"><span class="field-cap">Когда применять</span><input class="inp" data-tk="when" value="${esc(t.when || "")}"></label>
      <label class="field"><span class="field-cap">Строка перед началом</span><textarea rows="2" class="ta" data-tk="tagline">${esc(t.tagline || "")}</textarea></label>
      <label class="field"><span class="field-cap">Раздел</span>
        <select data-tk="section">${SECTIONS().map((s) => `<option value="${s.id}" ${s.id === t.section ? "selected" : ""}>${esc(s.emoji)} ${esc(s.title)}</option>`).join("")}</select></label>
      ${own ? "" : `<label class="ed-check"><input type="checkbox" id="te-hide" ${t.hidden ? "checked" : ""}> скрыть с главной</label>`}
      <button class="chip" id="te-steps">Экраны: ${C.stepsAll(id).length} · изменить состав</button>
      ${own ? "" : `<button class="chip" id="te-copy">Сделать мою копию</button>`}
      <div class="ci-btns">
        ${own ? `<button class="sheet-btn danger-soft" id="te-del">Удалить технику</button>`
              : `<button class="sheet-btn danger-soft" id="te-reset">Сбросить к исходному</button>`}
        <button class="sheet-btn" id="te-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      const collect = () => {
        const patch = {};
        wrap.querySelectorAll("[data-tk]").forEach((el) => { patch[el.dataset.tk] = el.value.trim(); });
        if (!patch.title) { toast("Название не может быть пустым"); return null; }
        const hideBox = wrap.querySelector("#te-hide");
        patch.hidden = hideBox && hideBox.checked ? true : undefined;
        return patch;
      };
      wrap.querySelector("#te-save").addEventListener("click", () => {
        const patch = collect(); if (!patch) return;
        C.patchTech(id, patch); close(); back(); toastUndo("Сохранено");
      });
      wrap.querySelector("#te-steps").addEventListener("click", () => {
        const patch = collect(); if (patch) C.patchTech(id, patch);   // не терять набранное
        close(); openStepsEditor(id, back);
      });
      wrap.querySelector("#te-copy")?.addEventListener("click", () => {
        const nid = C.duplicateTechnique(id);
        close(); render_current_view();
        if (nid) openTechEditor(nid, onSaved);
        toast("Копия создана — исходная осталась как была");
      });
      wrap.querySelector("#te-reset")?.addEventListener("click", () => {
        C.resetTech(id); close(); back(); toastUndo("Вернул исходное");
      });
      wrap.querySelector("#te-del")?.addEventListener("click", () => {
        if (!confirm(`Удалить «${t.title}» совсем? Ответы в журнале останутся.`)) return;
        C.deleteTechnique(id); close(); back(); toastUndo("Техника удалена");
      });
    });
  }

  function openSectionEditor(id, onSaved) {
    const sec = SECTIONS().find((s) => s.id === id) || C.srcSection(id); if (!sec) return;
    const back = onSaved || renderHome;
    const ownSec = C.isOwnSection(id);
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Раздел</h2>
      <label class="field"><span class="field-cap">Название</span><input class="inp" data-sek="title" value="${esc(sec.title)}"></label>
      <label class="field"><span class="field-cap">Эмодзи</span><input class="inp" data-sek="emoji" value="${esc(sec.emoji || "")}"></label>
      <label class="field"><span class="field-cap">Подсказка справа</span><input class="inp" data-sek="hint" value="${esc(sec.hint || "")}"></label>
      ${ownSec ? "" : `<label class="ed-check"><input type="checkbox" id="se-hide" ${sec.hidden ? "checked" : ""}> скрыть раздел</label>`}
      <div class="ci-btns">
        ${ownSec ? `<button class="sheet-btn danger-soft" id="se-del">Удалить раздел</button>`
                 : `<button class="sheet-btn danger-soft" id="se-reset">Сбросить к исходному</button>`}
        <button class="sheet-btn" id="se-save">Сохранить</button>
      </div>
    `, (wrap, close) => {
      wrap.querySelector("#se-save").addEventListener("click", () => {
        const patch = {};
        wrap.querySelectorAll("[data-sek]").forEach((el) => { patch[el.dataset.sek] = el.value.trim(); });
        if (!patch.title) { toast("Название не может быть пустым"); return; }
        const hb = wrap.querySelector("#se-hide");
        patch.hidden = hb && hb.checked ? true : undefined;
        C.patchSection(id, patch); close(); back(); toastUndo("Сохранено");
      });
      wrap.querySelector("#se-reset")?.addEventListener("click", () => {
        C.resetSection(id); close(); back(); toastUndo("Вернул исходное");
      });
      wrap.querySelector("#se-del")?.addEventListener("click", () => {
        if (!confirm(`Удалить раздел «${sec.title}»? Техники из него переедут в первый раздел.`)) return;
        C.deleteSection(id); close(); back(); toastUndo("Раздел удалён");
      });
    });
  }

  /* ── Свои разделы и техники ─────────────────────────────────────────────── */
  let lastSecOpen = "";                 // какой раздел был раскрыт — чтобы возврат не кидал в начало
  function openStructureEditor(onBack) {
    const back = onBack || renderHome;
    const again = () => { render_current_view(); openStructureEditor(onBack); };
    let curSec = SECTIONS().some((s) => s.id === lastSecOpen) ? lastSecOpen : ((SECTIONS()[0] || {}).id || "");
    const secRows = () => SECTIONS().map((sec, i, arr) => `
      <div class="ord-row ${sec.id === curSec ? "is-cur" : ""}">
        <span class="ord-emoji">${esc(sec.emoji)}</span>
        <span class="ord-title">${esc(sec.title)}<span class="ord-sub">${TECHNIQUES().filter((t) => t.section === sec.id).length} ${plural(TECHNIQUES().filter((t) => t.section === sec.id).length, "техника", "техники", "техник")}${C.isOwnSection(sec.id) ? " · свой" : ""}</span></span>
        <button class="chip ghost" data-secup="${sec.id}" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="chip ghost" data-secdown="${sec.id}" ${i === arr.length - 1 ? "disabled" : ""}>↓</button>
        <button class="chip ghost" data-secopen="${sec.id}">${sec.id === curSec ? "•" : "⋯"}</button>
        <button class="chip ghost" data-secedit="${sec.id}">✎</button>
      </div>`).join("");
    const techRows = () => {
      const items = TECHNIQUES().filter((t) => t.section === curSec);
      if (!items.length) return `<div class="empty-note">В разделе пусто — добавь технику.</div>`;
      return items.map((t, i) => `
        <div class="ord-row">
          <span class="ord-emoji">${esc(t.emoji)}</span>
          <span class="ord-title">${esc(t.title)}<span class="ord-sub">${C.stepsAll(t.id).length} ${plural(C.stepsAll(t.id).length, "экран", "экрана", "экранов")}${C.isOwnTechnique(t.id) ? " · своя" : ""}</span></span>
          <button class="chip ghost" data-tup="${t.id}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="chip ghost" data-tdown="${t.id}" ${i === items.length - 1 ? "disabled" : ""}>↓</button>
          <button class="chip ghost" data-tsteps="${t.id}">экраны</button>
          <button class="chip ghost" data-tedit="${t.id}">✎</button>
        </div>`).join("");
    };
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Разделы и техники</h2>
      <p class="sheet-sub">Порядок на главной, свои разделы и свои техники. Исходные удалять нельзя — их можно спрятать.</p>
      <div class="ed-group"><span class="field-cap">Разделы</span>
        <div id="sx-secs" class="ord">${secRows()}</div>
        <button class="chip" id="sx-addsec">＋ Добавить раздел</button></div>
      <div class="ed-group"><span class="field-cap" id="sx-cap">Техники раздела</span>
        <div id="sx-techs" class="ord">${techRows()}</div>
        <button class="chip" id="sx-addtech">＋ Добавить технику</button></div>
      ${C.orderEdited() ? `<button class="chip ghost danger-soft" id="sx-resetord">Вернуть исходный порядок</button>` : ""}
      <button class="sheet-btn" id="sx-close">Готово</button>
    `, (wrap, close) => {
      const redraw = () => {
        wrap.querySelector("#sx-secs").innerHTML = secRows();
        wrap.querySelector("#sx-techs").innerHTML = techRows();
        const sec = SECTIONS().find((x) => x.id === curSec);
        wrap.querySelector("#sx-cap").textContent = sec ? `Техники раздела «${sec.title}»` : "Техники раздела";
        bind(); render_current_view();
      };
      function bind() {
        wrap.querySelectorAll("[data-secup]").forEach((b) => b.addEventListener("click", () => { C.moveSection(b.dataset.secup, -1); redraw(); }));
        wrap.querySelectorAll("[data-secdown]").forEach((b) => b.addEventListener("click", () => { C.moveSection(b.dataset.secdown, 1); redraw(); }));
        wrap.querySelectorAll("[data-secopen]").forEach((b) => b.addEventListener("click", () => { curSec = lastSecOpen = b.dataset.secopen; redraw(); }));
        wrap.querySelectorAll("[data-secedit]").forEach((b) => b.addEventListener("click", () => {
          const id = b.dataset.secedit; close(); openSectionEditor(id, again);
        }));
        wrap.querySelectorAll("[data-tup]").forEach((b) => b.addEventListener("click", () => { C.moveTechnique(b.dataset.tup, -1); redraw(); }));
        wrap.querySelectorAll("[data-tdown]").forEach((b) => b.addEventListener("click", () => { C.moveTechnique(b.dataset.tdown, 1); redraw(); }));
        wrap.querySelectorAll("[data-tedit]").forEach((b) => b.addEventListener("click", () => {
          const id = b.dataset.tedit; close(); openTechEditor(id, again);
        }));
        wrap.querySelectorAll("[data-tsteps]").forEach((b) => b.addEventListener("click", () => {
          const id = b.dataset.tsteps; close(); openStepsEditor(id, again);
        }));
      }
      bind();
      wrap.querySelector("#sx-addsec").addEventListener("click", () => {
        const id = C.createSection({}); curSec = lastSecOpen = id; toast("Раздел добавлен — назови его");
        close(); openSectionEditor(id, again);
      });
      wrap.querySelector("#sx-addtech").addEventListener("click", () => {
        const id = C.createTechnique({ section: curSec }); render_current_view(); close();
        openTechEditor(id, again);
        toast("Техника создана — назови её и добавь экраны");
      });
      wrap.querySelector("#sx-resetord")?.addEventListener("click", () => {
        if (!confirm("Вернуть исходный порядок разделов, техник и экранов?")) return;
        C.resetOrder(); close(); back(); toastUndo("Порядок возвращён");
      });
      wrap.querySelector("#sx-close").addEventListener("click", () => { close(); back(); });
    });
  }

  /* ── Состав программ ────────────────────────────────────────────────────── */
  function openProgramsEditor(onSaved) {
    const progs = PROGRAMS();
    let cur = C.pref("defaultProgram");
    if (!progs.some((p) => p.id === cur)) cur = progs[0] && progs[0].id;
    const body = (pid) => {
      const p = C.program(pid); if (!p) return "";
      const ids = p.techniqueIds || [];
      const inside = ids.map((id, i) => { const t = byId(id); return t ? `
        <div class="ord-row"><span class="ord-emoji">${esc(t.emoji)}</span><span class="ord-title">${esc(t.title)}</span>
          <button class="chip ghost" data-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="chip ghost" data-down="${i}" ${i === ids.length - 1 ? "disabled" : ""}>↓</button>
          <button class="chip ghost danger-soft" data-rm="${i}">✕</button></div>` : ""; }).join("");
      const rest = TECHNIQUES().filter((t) => !ids.includes(t.id))
        .map((t) => `<option value="${t.id}">${esc(t.emoji)} ${esc(t.title)}</option>`).join("");
      const ownP = C.isOwnProgram(pid);
      return `
        <label class="field"><span class="field-cap">Название</span><input class="inp" id="pe-title" value="${esc(p.title)}"></label>
        <label class="field"><span class="field-cap">Подзаголовок (в ссылке под героем)</span><input class="inp" id="pe-sub" value="${esc(p.subtitle || "")}"></label>
        <label class="field"><span class="field-cap">Описание на карточке</span><textarea rows="2" class="ta" id="pe-about">${esc(p.about || "")}</textarea></label>
        <div class="ord">${inside || `<div class="empty-note">Пока пусто — добавь технику.</div>`}</div>
        <div class="ord-add"><select id="pe-add">${rest}</select><button class="chip" id="pe-addbtn">＋ Добавить</button></div>
        ${ownP ? `<button class="chip ghost danger-soft" id="pe-del">Удалить программу</button>`
               : `<button class="chip ghost danger-soft" id="pe-reset">Сбросить программу к исходной</button>`}
        <div class="sheet-sub">Экранов: ${programSteps(p).length} · ≈ ${Math.max(1, Math.round(estimateSeconds(programSteps(p), programHasCommit(p)) / 60))} мин</div>`;
    };
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Программы</h2>
      <select id="pe-sel" class="pe-sel">${progs.map((p) => `<option value="${p.id}" ${p.id === cur ? "selected" : ""}>${esc(p.title)}</option>`).join("")}</select>
      <div id="pe-body">${body(cur)}</div>
      <button class="chip" id="pe-new">＋ Своя программа</button>
      <button class="sheet-btn" id="pe-close">Готово</button>
    `, (wrap, close) => {
      const redraw = () => { wrap.querySelector("#pe-body").innerHTML = body(cur); bind(); };
      const save = (ids) => { C.patchProgram(cur, { techniqueIds: ids }); redraw(); if (onSaved) onSaved(); };
      function bind() {
        const p = C.program(cur), ids = (p.techniqueIds || []).slice();
        wrap.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => {
          const i = +b.dataset.up; [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; save(ids); }));
        wrap.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", () => {
          const i = +b.dataset.down; [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; save(ids); }));
        wrap.querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => {
          ids.splice(+b.dataset.rm, 1); save(ids); }));
        wrap.querySelector("#pe-addbtn")?.addEventListener("click", () => {
          const v = wrap.querySelector("#pe-add").value; if (!v) return; ids.push(v); save(ids); });
        wrap.querySelector("#pe-reset")?.addEventListener("click", () => {
          C.resetProgram(cur); redraw(); if (onSaved) onSaved(); toastUndo("Вернул исходный состав", () => { refreshSel(); redraw(); });
        });
        wrap.querySelector("#pe-title")?.addEventListener("change", (e) => {
          const v = e.target.value.trim(); if (!v) { toast("Название не может быть пустым"); return; }
          C.patchProgram(cur, { title: v }); refreshSel(); if (onSaved) onSaved(); });
        wrap.querySelector("#pe-sub")?.addEventListener("change", (e) => {
          C.patchProgram(cur, { subtitle: e.target.value.trim() }); if (onSaved) onSaved(); });
        wrap.querySelector("#pe-about")?.addEventListener("change", (e) => {
          C.patchProgram(cur, { about: e.target.value.trim() }); if (onSaved) onSaved(); });
        wrap.querySelector("#pe-del")?.addEventListener("click", () => {
          const p = C.program(cur);
          if (!confirm(`Удалить программу «${p ? p.title : ""}»? Техники останутся.`)) return;
          C.deleteProgram(cur);
          const left = PROGRAMS(); cur = (left[0] || {}).id;
          refreshSel(); redraw(); if (onSaved) onSaved(); toastUndo("Программа удалена", () => { refreshSel(); redraw(); });
        });
      }
      const refreshSel = () => {
        wrap.querySelector("#pe-sel").innerHTML = PROGRAMS()
          .map((p) => `<option value="${p.id}" ${p.id === cur ? "selected" : ""}>${esc(p.title)}</option>`).join("");
      };
      bind();
      wrap.querySelector("#pe-new").addEventListener("click", () => {
        cur = C.createProgram({}); refreshSel(); redraw(); if (onSaved) onSaved();
        toast("Программа создана — назови её и собери состав");
      });
      wrap.querySelector("#pe-sel").addEventListener("change", (e) => { cur = e.target.value; redraw(); });
      wrap.querySelector("#pe-close").addEventListener("click", () => { close(); if (onSaved) onSaved(); });
    });
  }

  /* ── Тексты интерфейса ──────────────────────────────────────────────────── */
  function openUiEditor(onSaved) {
    const keys = Object.keys(C.UI_DEFAULTS);
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Тексты интерфейса</h2>
      <p class="sheet-sub">{сумма} подставляет планку месяца. Пустое поле вернёт исходный текст.</p>
      ${keys.map((k) => `<label class="field"><span class="field-cap">${esc(C.UI_LABELS[k] || k)}</span>
        <textarea rows="2" class="ta" data-ui="${k}">${esc(C.ui(k))}</textarea></label>`).join("")}
      <button class="sheet-btn" id="ui-save">Сохранить</button>
    `, (wrap, close) => {
      wrap.querySelector("#ui-save").addEventListener("click", () => {
        C.batch(() => wrap.querySelectorAll("[data-ui]").forEach((el) => {
          const v = el.value.trim(); C.setUi(el.dataset.ui, v || null);
        }));
        close(); toastUndo("Тексты сохранены", onSaved); if (onSaved) onSaved();
      });
    });
  }

  /* ── Резервная копия ────────────────────────────────────────────────────── */
  function openHiddenEditor(onSaved) {
    const kind = { section: "раздел", technique: "техника", step: "экран" };
    const rows = () => C.hiddenList().map((h, i) =>
      `<div class="set-row"><div class="sr-main"><div class="sr-title">${esc(h.title)}</div><div class="sr-desc">${kind[h.kind]}</div></div>
        <button class="chip" data-unhide="${i}">Вернуть</button></div>`).join("");
    openModal(`
      <div class="sheet-grip"></div>
      <h2 class="sheet-h">Скрытое</h2>
      <div id="hid-list" class="set-group">${rows() || `<div class="empty-note">Ничего не скрыто.</div>`}</div>
      <button class="sheet-btn" id="hid-close">Готово</button>
    `, (wrap, close) => {
      const bind = () => wrap.querySelectorAll("[data-unhide]").forEach((b) => b.addEventListener("click", () => {
        C.unhide(C.hiddenList()[+b.dataset.unhide]);
        wrap.querySelector("#hid-list").innerHTML = rows() || `<div class="empty-note">Ничего не скрыто.</div>`;
        bind(); if (onSaved) onSaved();
      }));
      bind();
      wrap.querySelector("#hid-close").addEventListener("click", () => { close(); if (onSaved) onSaved(); });
    });
  }

  function doExport() {
    const blob = new Blob([JSON.stringify(C.exportAll(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `utro-backup-${todayKey()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Копия выгружена");
  }
  function doImport() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "application/json,.json";
    inp.addEventListener("change", () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(String(r.result));
          if (!confirm("Загрузить копию? Текущие правки, списки, журнал и цель будут заменены.")) return;
          C.importAll(obj);
          location.reload();
        } catch (e) { toast(e.message || "Файл не прочитался"); }
      };
      r.readAsText(f);
    });
    inp.click();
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
    showNotif(C.ui("pushTitle"), C.ui("pushBody")); toast("Отправлено"); renderSettings();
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
    reminderTimer = setTimeout(() => { if (doneCountFor(todayKey()) === 0) showNotif(C.ui("pushTitle"), C.ui("pushBody")); scheduleReminder(); }, Math.min(next - now, 2 ** 31 - 1));
  }
  function doReset() {
    if (!confirm("Удалить весь прогресс, журнал, стрик и цель? Это необратимо.")) return;
    history = {}; journal = []; goal = null; saveHistory(); saveJournal();
    localStorage.removeItem(K.goal); localStorage.removeItem("mr.resume");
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
