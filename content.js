/* ═══════════════════════════════════════════════════════════════════════════
   Утро — слой контента.

   techniques.js — исходник, он НИКОГДА не переписывается.
   Правки владельца живут отдельным слоем в localStorage и накладываются
   поверх исходника при загрузке. Поэтому:
     • релиз с новыми текстами не затирает его правки;
     • «Сбросить к исходному» всегда возможен;
     • правки привязаны к стабильным id шагов, а не к позиции в массиве.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const SRC = {
    sections:   window.SECTIONS   || [],
    techniques: window.TECHNIQUES || [],
    programs:   window.PROGRAMS   || [],
    affirm:     window.MY_AFFIRMATIONS || [],
    ifthen:     window.MY_IFTHEN || [],
    daylines:   window.MY_DAYLINES || [],
  };

  const K = { overlay: "mr.overlay", affirm: "mr.affirmations", ifthen: "mr.ifthen", daylines: "mr.daylines",
              history: "mr.history", journal: "mr.journal", goal: "mr.goal", settings: "mr.settings" };

  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ── Тексты интерфейса (то, что он видит как содержание) ─────────────────── */
  const UI_DEFAULTS = {
    footMotto:      "Благодарен за взятое. Голоден до следующего.",
    pushTitle:      "Вставай. Уровень сам себя не удержит 🥊",
    pushBody:       "10 минут: трек, бой с тенью, полный голос, шаг дня.",
    gongTitle:      "Гонг. Иди забирай.",
    gongStep:       "Шаг дня: {шаг}",
    gongBtn:        "В бой",
    streakSuffix:   "чемпион не пропускает",
    commitTitle:    "Обязательство дня",
    commitNote:     "Один конкретный шаг сегодня к цели месяца ({сумма}). Не поле — обязательство.",
    commitHint:     "Вечером отметишь: сделал или нет. Стрик считается по закрытым шагам.",
    ifthenTitle:    "Твой план на этот случай",
    ifthenNote:     "Показываю его именно сейчас — в момент, когда тянет сбавить.",
    raisebarTitle:  "Новая планка",
    raisebarNote:   "Текущий уровень — твой новый пол: {сумма}. Поставь следующую планку выше.",
  };
  const UI_LABELS = {
    footMotto:     "Девиз в футере главной",
    pushTitle:     "Пуш — заголовок",
    pushBody:      "Пуш — текст",
    gongTitle:     "Гонг — заголовок",
    gongStep:      "Гонг — строка шага дня",
    gongBtn:       "Гонг — кнопка",
    streakSuffix:  "Плашка стрика — хвост",
    commitTitle:   "Обязательство дня — заголовок",
    commitNote:    "Обязательство дня — пояснение",
    commitHint:    "Обязательство дня — подсказка",
    ifthenTitle:   "Шаг «если-то» — заголовок",
    ifthenNote:    "Шаг «если-то» — пояснение",
    raisebarTitle: "Новая планка — заголовок",
    raisebarNote:  "Новая планка — пояснение",
  };

  const PREF_DEFAULTS = { defaultProgram: "morning-charge", weeklyDay: 0, editMode: false, trackUrl: "" };

  /* ── Слой правок ─────────────────────────────────────────────────────────── */
  function blank() { return { v: 1, ui: {}, prefs: {}, sections: {}, techniques: {}, programs: {} }; }
  let ov = Object.assign(blank(), read(K.overlay, {}));
  for (const k of ["ui", "prefs", "sections", "techniques", "programs"]) if (!ov[k] || typeof ov[k] !== "object") ov[k] = {};

  // Миграция v3.1 → v3.2: id программ больше не привязаны к минутам.
  const PROG_RENAMES = { "morning-5": "morning-charge" };
  (function migrate() {
    let changed = false;
    if (ov.prefs && PROG_RENAMES[ov.prefs.defaultProgram]) {
      ov.prefs.defaultProgram = PROG_RENAMES[ov.prefs.defaultProgram]; changed = true;
    }
    for (const from in PROG_RENAMES) {
      const to = PROG_RENAMES[from];
      if (ov.programs && ov.programs[from] && !ov.programs[to]) {
        const node = ov.programs[from];
        // Состав у новой программы свой (в ней появился «Выход»), его не переносим —
        // иначе его старый список техник молча отменит новое утро.
        delete node.techniqueIds;
        if (Object.keys(node).length) ov.programs[to] = node;
        delete ov.programs[from]; changed = true;
      }
    }
    if (changed) write(K.overlay, ov);
  })();

  let undoSnap = null;          // одна ступень отмены
  let batching = false;         // пока идёт одно сохранение, снимок не перезаписываем
  function snapshot() {
    if (batching) return;
    undoSnap = { ov: clone(ov), affirm: read(K.affirm, null),
                 ifthen: read(K.ifthen, null), daylines: read(K.daylines, null) };
  }
  // Сохранение экрана или текстов интерфейса — это десяток patch*; «Отменить»
  // должно возвращать к состоянию ДО всего сохранения, а не до последней правки.
  function batch(fn) {
    snapshot(); batching = true;
    try { return fn(); } finally { batching = false; }
  }
  function persist() { write(K.overlay, ov); rebuild(); }

  function undo() {
    if (!undoSnap) return false;
    ov = undoSnap.ov;
    if (undoSnap.affirm == null) localStorage.removeItem(K.affirm); else write(K.affirm, undoSnap.affirm);
    if (undoSnap.ifthen == null) localStorage.removeItem(K.ifthen); else write(K.ifthen, undoSnap.ifthen);
    if (undoSnap.daylines == null) localStorage.removeItem(K.daylines); else write(K.daylines, undoSnap.daylines);
    undoSnap = null; persist(); return true;
  }

  /* ── Разрешение: исходник + слой → то, что видит приложение ──────────────── */
  const TECH_KEYS = ["title", "subtitle", "emoji", "accent", "when", "tagline", "section", "hidden"];
  const STEP_KEYS = ["title", "subtitle", "note", "body", "label", "hint", "meta", "source",
                     "seconds", "cycles", "cards", "pattern", "hidden", "inProgram"];
  const FIELD_KEYS = ["caption", "placeholder", "value", "prefill", "hidden"];
  const PROG_KEYS = ["title", "subtitle", "about", "techniqueIds", "hidden"];
  const SECT_KEYS = ["title", "emoji", "hint", "hidden"];

  function apply(base, patch, keys) {
    const out = Object.assign({}, base);
    if (patch) for (const k of keys) if (patch[k] !== undefined) out[k] = patch[k];
    return out;
  }

  let R = { sections: [], techniques: [], programs: [], byTech: {} };

  function resolveStep(techId, step) {
    const p = ((ov.techniques[techId] || {}).steps || {})[step.id];
    const s = apply(step, p, STEP_KEYS);
    if (Array.isArray(step.fields)) {
      const fp = (p && p.fields) || {};
      s.fields = step.fields.map((f) => apply(f, fp[f.id], FIELD_KEYS)).filter((f) => !f.hidden);
    }
    return s;
  }

  function rebuild() {
    R.sections = SRC.sections.map((s) => apply(s, ov.sections[s.id], SECT_KEYS))
                             .filter((s) => !s.hidden);
    R.techniques = SRC.techniques.map((t) => {
      const o = ov.techniques[t.id];
      const nt = apply(t, o, TECH_KEYS);
      nt.steps = t.steps.map((st) => resolveStep(t.id, st));
      return nt;
    }).filter((t) => !t.hidden);
    R.byTech = {};
    for (const t of R.techniques) R.byTech[t.id] = t;
    R.programs = SRC.programs.map((p) => apply(p, ov.programs[p.id], PROG_KEYS)).filter((p) => !p.hidden);
  }

  /* Показывать ли шаг в режиме программы. Прежнее правило «скрывать example и
     research» стало значением по умолчанию для флага inProgram. */
  function inProgram(step) {
    if (step.inProgram !== undefined) return !!step.inProgram;
    return step.type !== "example" && step.type !== "research";
  }
  const visible = (steps) => steps.filter((s) => !s.hidden);

  /* ── Личные списки ───────────────────────────────────────────────────────── */
  function affirmations() {
    const a = read(K.affirm, null);
    return (Array.isArray(a) && a.length) ? a.slice() : SRC.affirm.slice();
  }
  const affirmCustom = () => { const a = read(K.affirm, null); return Array.isArray(a) && a.length > 0; };

  // «Строки дня» — семь строк, с понедельника по воскресенье, для «Гонга».
  function dayLines() {
    const a = read(K.daylines, null);
    const base = (Array.isArray(a) && a.length) ? a.slice() : SRC.daylines.slice();
    while (base.length < 7) base.push("");
    return base.slice(0, 7);
  }
  const dayLinesCustom = () => { const a = read(K.daylines, null); return Array.isArray(a) && a.length > 0; };
  // Понедельник первый: getDay() даёт 0 для воскресенья.
  const dayLineFor = (dow) => dayLines()[(dow + 6) % 7] || "";

  // Разбирает сохранённую строку «ЕСЛИ … → ТО …» в пару.
  function parsePair(str) {
    if (!str || typeof str !== "string") return null;
    const parts = str.split("→");
    if (parts.length < 2) return null;
    const a = parts[0].replace(/^\s*если\s*/i, "").trim().replace(/[,;]$/, "");
    const b = parts.slice(1).join("→").replace(/^\s*то\s*/i, "").trim();
    if (!a || !b) return null;
    return { if: a, then: b };
  }

  function seedIfthen() {
    const list = clone(SRC.ifthen);
    // Главная пара — его нынешний закреплённый план, а не образец из исходника.
    const saved = read(K.goal, null);
    const parsed = saved && parsePair(saved.ifThen);
    if (parsed) {
      const m = list.find((x) => x.main) || list[0];
      if (m) { m.if = parsed.if; m.then = parsed.then; }
    } else if (saved && saved.ifThen && String(saved.ifThen).trim()) {
      const m = list.find((x) => x.main) || list[0];
      if (m) { m.if = String(saved.ifThen).trim(); m.then = ""; }
    }
    return list;
  }

  function ifthens() {
    let a = read(K.ifthen, null);
    if (!Array.isArray(a) || !a.length) { a = seedIfthen(); write(K.ifthen, a); }
    return a.map((p) => Object.assign({ if: "", then: "", uses: 0, main: false }, p));
  }
  function setIfthens(arr) {
    snapshot();
    const clean = (arr || []).map((p) => ({ if: String(p.if || "").trim(), then: String(p.then || "").trim(),
                                            uses: p.uses || 0, main: !!p.main })).filter((p) => p.if || p.then);
    if (!clean.some((p) => p.main) && clean.length) clean[0].main = true;
    write(K.ifthen, clean); return clean;
  }
  function mainIfthen() { const l = ifthens(); return l.find((p) => p.main) || l[0] || { if: "", then: "" }; }
  const pairText = (p) => p && (p.if || p.then) ? `ЕСЛИ ${p.if} → ТО ${p.then}` : "";
  function useIfthen(pair) {           // запомнить выбор: чаще выбранные — выше
    const l = ifthens();
    const i = l.findIndex((p) => p.if === pair.if && p.then === pair.then);
    if (i >= 0) { l[i].uses = (l[i].uses || 0) + 1; write(K.ifthen, l); return l[i]; }
    l.push({ if: pair.if, then: pair.then, uses: 1, main: false }); write(K.ifthen, l); return l[l.length - 1];
  }

  /* ── Резервная копия ─────────────────────────────────────────────────────── */
  function exportAll() {
    const data = { app: "utro", v: 1, at: new Date().toISOString(), data: {} };
    for (const k of Object.values(K)) { const raw = localStorage.getItem(k); if (raw != null) data.data[k] = raw; }
    return data;
  }
  function importAll(obj) {
    if (!obj || obj.app !== "utro" || !obj.data) throw new Error("Не похоже на копию «Утра»");
    const known = new Set(Object.values(K));
    // Файл могли поправить руками. Записываем только то, что действительно строка
    // с разбираемым JSON: иначе в хранилище ляжет мусор, а журнал и цель молча пропадут.
    const good = {};
    let bad = 0;
    for (const k in obj.data) {
      if (!known.has(k)) continue;
      const raw = obj.data[k];
      if (typeof raw !== "string") { bad++; continue; }
      try { JSON.parse(raw); } catch { bad++; continue; }
      good[k] = raw;
    }
    const n = Object.keys(good).length;
    if (bad) throw new Error("Файл повреждён: " + bad + " " + (bad === 1 ? "запись" : "записи") + " не читаются. Ничего не меняли.");
    if (!n) throw new Error("В файле нет данных «Утра»");
    for (const k in good) localStorage.setItem(k, good[k]);
    // Недопройденное утро — состояние этого устройства, а не копии.
    try { localStorage.removeItem("mr.resume"); } catch {}
    ov = Object.assign(blank(), read(K.overlay, {}));
    for (const kk of ["ui", "prefs", "sections", "techniques", "programs"]) if (!ov[kk] || typeof ov[kk] !== "object") ov[kk] = {};
    rebuild();
    return n;
  }

  /* ── Правки ──────────────────────────────────────────────────────────────── */
  function techNode(id) { return ov.techniques[id] || (ov.techniques[id] = {}); }
  function stepNode(techId, stepId) {
    const t = techNode(techId); t.steps = t.steps || {};
    return t.steps[stepId] || (t.steps[stepId] = {});
  }
  function prune() {   // убрать пустые узлы, чтобы «не тронуто» оставалось не тронутым
    for (const tid in ov.techniques) {
      const t = ov.techniques[tid];
      if (t.steps) {
        for (const sid in t.steps) {
          const s = t.steps[sid];
          if (s.fields) { for (const fid in s.fields) if (!Object.keys(s.fields[fid]).length) delete s.fields[fid];
                          if (!Object.keys(s.fields).length) delete s.fields; }
          if (!Object.keys(s).length) delete t.steps[sid];
        }
        if (!Object.keys(t.steps).length) delete t.steps;
      }
      if (!Object.keys(t).length) delete ov.techniques[tid];
    }
    for (const k of ["sections", "programs"]) for (const id in ov[k]) if (!Object.keys(ov[k][id]).length) delete ov[k][id];
  }

  const srcTech = (id) => SRC.techniques.find((t) => t.id === id);
  const srcStep = (techId, stepId) => { const t = srcTech(techId); return t && t.steps.find((s) => s.id === stepId); };

  function patchStep(techId, stepId, patch) {
    snapshot();
    const base = srcStep(techId, stepId) || {};
    const node = stepNode(techId, stepId);
    for (const k in patch) {
      if (!STEP_KEYS.includes(k)) continue;
      const v = patch[k];
      // совпало с исходником — правку не храним
      if (JSON.stringify(v) === JSON.stringify(base[k])) delete node[k]; else node[k] = v;
    }
    prune(); persist();
  }
  function patchField(techId, stepId, fieldId, patch) {
    snapshot();
    const st = srcStep(techId, stepId) || {};
    const base = (st.fields || []).find((f) => f.id === fieldId) || {};
    const node = stepNode(techId, stepId);
    node.fields = node.fields || {};
    const fn = node.fields[fieldId] || (node.fields[fieldId] = {});
    for (const k in patch) {
      if (!FIELD_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete fn[k]; else fn[k] = patch[k];
    }
    prune(); persist();
  }
  function patchTech(id, patch) {
    snapshot(); const base = srcTech(id) || {}; const node = techNode(id);
    for (const k in patch) { if (!TECH_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k]; else node[k] = patch[k]; }
    prune(); persist();
  }
  function patchSection(id, patch) {
    snapshot(); const base = SRC.sections.find((s) => s.id === id) || {};
    const node = ov.sections[id] || (ov.sections[id] = {});
    for (const k in patch) { if (!SECT_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k]; else node[k] = patch[k]; }
    prune(); persist();
  }
  function patchProgram(id, patch) {
    snapshot(); const base = SRC.programs.find((p) => p.id === id) || {};
    const node = ov.programs[id] || (ov.programs[id] = {});
    for (const k in patch) { if (!PROG_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k]; else node[k] = patch[k]; }
    prune(); persist();
  }
  // Что скрыто — чтобы это можно было вернуть из настроек.
  function hiddenList() {
    const out = [];
    for (const id in ov.sections) if (ov.sections[id].hidden) {
      const s = SRC.sections.find((x) => x.id === id); out.push({ kind: "section", id, title: (s && s.title) || id });
    }
    for (const id in ov.techniques) {
      const node = ov.techniques[id], src = srcTech(id);
      if (node.hidden) out.push({ kind: "technique", id, title: (src && src.title) || id });
      if (node.steps) for (const sid in node.steps) if (node.steps[sid].hidden) {
        const st = srcStep(id, sid);
        out.push({ kind: "step", id, stepId: sid, title: `${(src && src.title) || id} · ${(st && (st.title || st.type)) || sid}` });
      }
    }
    return out;
  }
  function unhide(item) {
    if (item.kind === "section") patchSection(item.id, { hidden: false });
    else if (item.kind === "technique") patchTech(item.id, { hidden: false });
    else patchStep(item.id, item.stepId, { hidden: false });
  }

  function resetSection(id) { snapshot(); delete ov.sections[id]; prune(); persist(); }
  function resetTech(id) {
    snapshot();
    const t = ov.techniques[id];
    if (t) { const steps = t.steps; ov.techniques[id] = steps ? { steps } : {}; }  // правки шагов не трогаем
    prune(); persist();
  }
  function resetProgram(id) { snapshot(); delete ov.programs[id]; prune(); persist(); }

  function resetStep(techId, stepId) {
    snapshot();
    const t = ov.techniques[techId]; if (t && t.steps) delete t.steps[stepId];
    prune(); persist();
  }
  function stepEdited(techId, stepId) {
    const t = ov.techniques[techId];
    return !!(t && t.steps && t.steps[stepId] && Object.keys(t.steps[stepId]).length);
  }
  function editCount() {
    let n = 0;
    for (const id in ov.techniques) { const t = ov.techniques[id];
      n += Object.keys(t).filter((k) => k !== "steps").length;
      if (t.steps) for (const s in t.steps) n++; }
    n += Object.keys(ov.sections).length + Object.keys(ov.programs).length + Object.keys(ov.ui).length;
    return n;
  }
  function resetAll() {
    snapshot();
    const prefs = clone(ov.prefs || {});   // это не тексты, их сброс не обещан
    ov = blank(); ov.prefs = prefs;
    persist();
  }

  /* ── Тексты интерфейса ───────────────────────────────────────────────────── */
  function ui(key, vars) {
    let s = ov.ui[key] !== undefined ? ov.ui[key] : (UI_DEFAULTS[key] || "");
    if (vars) for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  function setUi(key, val) {
    snapshot();
    if (val == null || val === UI_DEFAULTS[key]) delete ov.ui[key]; else ov.ui[key] = val;
    persist();
  }

  /* ── Настройки слоя ──────────────────────────────────────────────────────── */
  function pref(k) { return ov.prefs[k] !== undefined ? ov.prefs[k] : PREF_DEFAULTS[k]; }
  function setPref(k, v) { ov.prefs[k] = v; persist(); }

  rebuild();

  window.Content = {
    sections: () => R.sections,
    techniques: () => R.techniques,
    programs: () => R.programs,
    tech: (id) => R.byTech[id],
    program: (id) => R.programs.find((p) => p.id === id),
    stepsFull: (t) => visible(t.steps),
    stepsProgram: (t) => visible(t.steps).filter(inProgram),
    inProgram, srcStep, srcTech,
    UI_DEFAULTS, UI_LABELS,
    ui, setUi, uiEdited: (k) => ov.ui[k] !== undefined,
    affirmations, affirmCustom,
    dayLines, dayLinesCustom, dayLineFor,
    setDayLines: (a) => { snapshot(); write(K.daylines, a); },
    resetDayLines: () => { snapshot(); localStorage.removeItem(K.daylines); },
    setAffirmations: (a) => { snapshot(); write(K.affirm, a); },
    resetAffirmations: () => { snapshot(); localStorage.removeItem(K.affirm); },
    ifthens, setIfthens, mainIfthen, pairText, useIfthen, parsePair,
    patchStep, patchField, patchTech, patchSection, patchProgram,
    resetStep, resetSection, resetTech, resetProgram, resetAll,
    hiddenList, unhide,
    stepEdited, editCount,
    pref, setPref, batch,
    exportAll, importAll,
    undo, canUndo: () => !!undoSnap,
  };
})();
