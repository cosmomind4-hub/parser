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
    vision:     typeof window.MY_VISION === "string" ? window.MY_VISION : "",
  };
  // Текст, с которого записана озвучка: по нему видно, что список разошёлся с голосом.
  const VOICE_BASE = window.VOICE_BASE || { affirmations: [], vision: "" };

  const K = { overlay: "mr.overlay", affirm: "mr.affirmations", ifthen: "mr.ifthen", daylines: "mr.daylines", vision: "mr.vision",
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

  const PREF_DEFAULTS = { defaultProgram: "morning-audio", weeklyDay: 0, editMode: false, trackUrl: "", trackMode: "builtin",
                          voiceLead: true };

  /* ── Слой правок ───────────────────────────────────────────────────────────
     Слой держит три разные вещи:
       • patch-узлы (sections/techniques/programs) — правки поверх исходника;
       • own — то, чего в исходнике нет вовсе: свои разделы, техники, программы
         и свои экраны внутри чужих техник;
       • order — порядок, если владелец его менял. Чего в списке порядка нет,
         встаёт в хвост в порядке исходника, поэтому новый экран из релиза не
         теряется, а просто оказывается последним. ────────────────────────── */
  function blank() {
    return { v: 2, ui: {}, prefs: {}, sections: {}, techniques: {}, programs: {},
             own: { sections: [], techniques: [], programs: [] },
             order: { sections: null, techniques: {}, steps: {} }, seq: 0 };
  }
  let ov = Object.assign(blank(), read(K.overlay, {}));
  for (const k of ["ui", "prefs", "sections", "techniques", "programs"]) if (!ov[k] || typeof ov[k] !== "object") ov[k] = {};
  if (!ov.own || typeof ov.own !== "object") ov.own = { sections: [], techniques: [], programs: [] };
  for (const k of ["sections", "techniques", "programs"]) if (!Array.isArray(ov.own[k])) ov.own[k] = [];
  if (!ov.order || typeof ov.order !== "object") ov.order = { sections: null, techniques: {}, steps: {} };
  if (!Array.isArray(ov.order.sections)) ov.order.sections = null;
  for (const k of ["techniques", "steps"]) if (!ov.order[k] || typeof ov.order[k] !== "object") ov.order[k] = {};
  if (typeof ov.seq !== "number") ov.seq = 0;

  // Миграция v3.1 → v3.2: id программ больше не привязаны к минутам.
  const PROG_RENAMES = { "morning-5": "morning-charge" };
  // Миграция v3.3 → v3.4: появился встроенный трек. У кого уже стояла своя
  // ссылка — тот и остаётся на ней, иначе обновление молча подменит ему трек.
  function seedTrackMode(o) {
    if (!o || !o.prefs) return false;
    if (o.prefs.trackMode === undefined && typeof o.prefs.trackUrl === "string" && o.prefs.trackUrl) {
      o.prefs.trackMode = "link"; return true;
    }
    return false;
  }
  (function migrate() {
    let changed = seedTrackMode(ov);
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
                 ifthen: read(K.ifthen, null), daylines: read(K.daylines, null),
                 vision: read(K.vision, null) };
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
    if (undoSnap.vision == null) localStorage.removeItem(K.vision); else write(K.vision, undoSnap.vision);
    undoSnap = null; persist(); return true;
  }

  /* ── Разрешение: исходник + слой → то, что видит приложение ──────────────── */
  const TECH_KEYS = ["title", "subtitle", "emoji", "accent", "when", "tagline", "section", "hidden"];
  const STEP_KEYS = ["title", "subtitle", "note", "body", "label", "hint", "meta", "source",
                     "seconds", "cycles", "cards", "pattern", "hidden", "inProgram",
                     "voice", "hold", "haptic"];
  const FIELD_KEYS = ["caption", "placeholder", "value", "prefill", "hidden"];
  const PROG_KEYS = ["title", "subtitle", "about", "techniqueIds", "hidden"];
  const SECT_KEYS = ["title", "emoji", "hint", "hidden"];

  function apply(base, patch, keys) {
    const out = Object.assign({}, base);
    if (patch) for (const k of keys) if (patch[k] !== undefined) out[k] = patch[k];
    return out;
  }

  let R = { sections: [], techniques: [], programs: [], byTech: {} };

  /* Исходник + созданное владельцем. Для всего остального слоя созданное им
     ничем не отличается от исходника: правки, скрытие и сброс работают так же. */
  const baseSections   = () => SRC.sections.concat(ov.own.sections);
  const baseTechniques = () => SRC.techniques.concat(ov.own.techniques);
  const basePrograms   = () => SRC.programs.concat(ov.own.programs);
  // Экраны техники: её собственные плюс добавленные владельцем.
  function baseSteps(tech) {
    const extra = ((ov.techniques[tech.id] || {}).ownSteps) || [];
    return (tech.steps || []).concat(extra);
  }
  function baseFields(techId, step) {
    const node = ((ov.techniques[techId] || {}).steps || {})[step.id] || {};
    const extra = node.ownFields || [];
    return (step.fields || []).concat(extra);
  }

  /* Порядок: сначала то, что в списке, затем всё остальное в порядке исходника. */
  function ordered(list, ids, keyOf) {
    if (!Array.isArray(ids) || !ids.length) return list;
    const pos = {}; ids.forEach((id, i) => (pos[id] = i));
    const known = [], rest = [];
    for (const x of list) (pos[keyOf(x)] !== undefined ? known : rest).push(x);
    known.sort((a, b) => pos[keyOf(a)] - pos[keyOf(b)]);
    return known.concat(rest);
  }
  const byIdKey = (x) => x.id;

  function resolveStep(techId, step) {
    const p = ((ov.techniques[techId] || {}).steps || {})[step.id];
    const s = apply(step, p, STEP_KEYS);
    const fields = baseFields(techId, step);
    if (fields.length) {
      const fp = (p && p.fields) || {};
      s.fields = ordered(fields.map((f) => apply(f, fp[f.id], FIELD_KEYS)), p && p.fieldOrder, byIdKey)
        .filter((f) => !f.hidden);
    }
    return s;
  }

  function rebuild() {
    R.sections = ordered(baseSections().map((s) => apply(s, ov.sections[s.id], SECT_KEYS)), ov.order.sections, byIdKey)
      .filter((s) => !s.hidden);
    R.techniques = baseTechniques().map((t) => {
      const o = ov.techniques[t.id];
      const nt = apply(t, o, TECH_KEYS);
      nt.steps = ordered(baseSteps(t).map((st) => resolveStep(t.id, st)), ov.order.steps[t.id], byIdKey);
      return nt;
    }).filter((t) => !t.hidden);
    // Порядок техник задаётся внутри раздела: сравниваем составным ключом,
    // иначе сортировка с нулём для разных разделов перемешала бы список.
    const srcPos = {}; baseTechniques().forEach((t, i) => (srcPos[t.id] = i));
    const rank = (t) => {
      const ids = ov.order.techniques[t.section];
      const i = Array.isArray(ids) ? ids.indexOf(t.id) : -1;
      return i < 0 ? 1e6 + srcPos[t.id] : i;
    };
    const secRank = {}; R.sections.forEach((s, i) => (secRank[s.id] = i));
    R.techniques.sort((a, b) => {
      const sa = secRank[a.section] === undefined ? 1e6 : secRank[a.section];
      const sb = secRank[b.section] === undefined ? 1e6 : secRank[b.section];
      if (sa !== sb) return sa - sb;
      return rank(a) - rank(b);
    });
    R.byTech = {};
    for (const t of R.techniques) R.byTech[t.id] = t;
    R.programs = basePrograms().map((p) => apply(p, ov.programs[p.id], PROG_KEYS)).filter((p) => !p.hidden);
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

  /* ── Образ цели: его картина лучшей жизни, по ней записана дорожка reward ── */
  function vision() { const v = read(K.vision, null); return typeof v === "string" ? v : SRC.vision; }
  function setVision(t) { snapshot(); write(K.vision, String(t == null ? "" : t)); }
  function resetVision() { snapshot(); try { localStorage.removeItem(K.vision); } catch {} }
  const visionCustom = () => typeof read(K.vision, null) === "string";

  /* Озвучка записана с конкретного текста. Если личный список с тех пор
     разошёлся — голос говорит одно, экран показывает другое: честнее сказать
     об этом прямо, чем делать вид, что всё совпадает. */
  const norm = (x) => String(x == null ? "" : x).replace(/\s+/g, " ").trim();
  function voiceStale(kind) {
    if (kind === "affirmations") {
      const base = (VOICE_BASE.affirmations || []).map(norm).filter(Boolean);
      const now = affirmations().map(norm).filter(Boolean);
      return base.length !== now.length || base.some((x, i) => x !== now[i]);
    }
    if (kind === "vision") return norm(VOICE_BASE.vision) !== norm(vision());
    return false;
  }
  function voiceBaseText(kind) {
    if (kind === "affirmations") return (VOICE_BASE.affirmations || []).slice();
    if (kind === "vision") return VOICE_BASE.vision || "";
    return null;
  }
  // «Взять текст озвучки»: список становится ровно тем, что говорит голос.
  function useVoiceText(kind) {
    if (kind === "affirmations") { snapshot(); write(K.affirm, voiceBaseText("affirmations")); return true; }
    if (kind === "vision") { setVision(voiceBaseText("vision")); return true; }
    return false;
  }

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
    if (seedTrackMode(ov)) write(K.overlay, ov);   // копия с версии до встроенного трека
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
          if (Array.isArray(s.ownFields) && !s.ownFields.length) delete s.ownFields;
          if (Array.isArray(s.fieldOrder) && !s.fieldOrder.length) delete s.fieldOrder;
          if (!Object.keys(s).length) delete t.steps[sid];
        }
        if (!Object.keys(t.steps).length) delete t.steps;
      }
      if (Array.isArray(t.ownSteps) && !t.ownSteps.length) delete t.ownSteps;
      if (!Object.keys(t).length) delete ov.techniques[tid];
    }
    for (const k of ["sections", "programs"]) for (const id in ov[k]) if (!Object.keys(ov[k][id]).length) delete ov[k][id];
  }

  const srcTech = (id) => baseTechniques().find((t) => t.id === id);
  const srcStep = (techId, stepId) => { const t = srcTech(techId); return t && baseSteps(t).find((s) => s.id === stepId); };
  const srcSection = (id) => baseSections().find((s) => s.id === id);
  const srcProgram = (id) => basePrograms().find((p) => p.id === id);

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
    snapshot(); const base = srcSection(id) || {};
    const node = ov.sections[id] || (ov.sections[id] = {});
    for (const k in patch) { if (!SECT_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k]; else node[k] = patch[k]; }
    prune(); persist();
  }
  function patchProgram(id, patch) {
    snapshot(); const base = srcProgram(id) || {};
    const node = ov.programs[id] || (ov.programs[id] = {});
    for (const k in patch) { if (!PROG_KEYS.includes(k)) continue;
      if (JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k]; else node[k] = patch[k]; }
    prune(); persist();
  }
  // Что скрыто — чтобы это можно было вернуть из настроек.
  function hiddenList() {
    const out = [];
    for (const id in ov.sections) if (ov.sections[id].hidden) {
      const s = srcSection(id); out.push({ kind: "section", id, title: (s && s.title) || id });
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
    // undefined, а не false: иначе в слое осталось бы hidden:false и шаг перестал
    // бы считаться нетронутым.
    if (item.kind === "section") patchSection(item.id, { hidden: undefined });
    else if (item.kind === "technique") patchTech(item.id, { hidden: undefined });
    else patchStep(item.id, item.stepId, { hidden: undefined });
  }

  /* ── Своё: разделы, техники, программы, экраны, поля ──────────────────────
     id выдаётся из счётчика и никогда не переиспользуется — даже после
     удаления. Иначе правки и записи журнала прилипли бы к новому элементу. */
  function nextId(kind) { ov.seq = (ov.seq || 0) + 1; return `my-${kind}-${ov.seq}`; }
  const ACCENTS = ["#e2574c", "#4c8be2", "#39a06a", "#c9873a", "#8a5ce2", "#2fa3a3"];

  function createSection(data) {
    snapshot();
    const id = nextId("sect");
    ov.own.sections.push({ id, title: (data && data.title) || "Новый раздел",
                           emoji: (data && data.emoji) || "📁", hint: (data && data.hint) || "" });
    persist(); return id;
  }
  function createTechnique(data) {
    snapshot();
    const id = nextId("tech");
    const sec = (data && data.section) || (R.sections[0] && R.sections[0].id) || (SRC.sections[0] && SRC.sections[0].id);
    ov.own.techniques.push({
      id, title: (data && data.title) || "Моя техника",
      subtitle: (data && data.subtitle) || "",
      emoji: (data && data.emoji) || "🥊",
      accent: (data && data.accent) || ACCENTS[ov.seq % ACCENTS.length],
      when: (data && data.when) || "когда захочу",
      tagline: (data && data.tagline) || "",
      section: sec,
      // Первый экран без заголовка: название техники и так видно в шапке плеера,
      // а зашитый сюда дубль остался бы старым после переименования.
      steps: [{ id: `${id}-s1`, type: "text", title: "", body: "" }],
    });
    persist(); return id;
  }
  function createProgram(data) {
    snapshot();
    const id = nextId("prog");
    ov.own.programs.push({
      id, title: (data && data.title) || "Моя программа",
      subtitle: (data && data.subtitle) || "",
      emoji: (data && data.emoji) || "🗂",
      accent: (data && data.accent) || ACCENTS[ov.seq % ACCENTS.length],
      about: (data && data.about) || "",
      techniqueIds: (data && data.techniqueIds) || [],
    });
    persist(); return id;
  }

  // Копия техники: своя, со своими id экранов. Нужна, чтобы перекроить длинную
  // технику под себя, не трогая исходную.
  function duplicateTechnique(id) {
    const src = R.byTech[id] || srcTech(id); if (!src) return null;
    snapshot();
    const nid = nextId("tech");
    const steps = (R.byTech[id] ? R.byTech[id].steps : baseSteps(src).map((st) => resolveStep(id, st)))
      .map((st, i) => {
        const copy = clone(st);
        copy.id = `${nid}-s${i + 1}`;
        return copy;
      });
    ov.own.techniques.push({
      id: nid, title: `${src.title} — моя версия`, subtitle: src.subtitle || "",
      emoji: src.emoji || "🥊", accent: src.accent, when: src.when || "", tagline: src.tagline || "",
      section: src.section, steps,
    });
    persist(); return nid;
  }

  const STEP_TEMPLATES = {
    text:   (id) => ({ id, type: "text", title: "Новый экран", body: "" }),
    timer:  (id) => ({ id, type: "timer", label: "Новый таймер", hint: "", seconds: 60 }),
    prompt: (id) => ({ id, type: "prompt", title: "Новый вопрос",
                       fields: [{ id: `${id}-f1`, caption: "", placeholder: "" }] }),
    breath: (id) => ({ id, type: "breath", title: "Дыхание", cycles: 3,
                       pattern: [{ label: "Вдох", seconds: 4 }, { label: "Пауза", seconds: 2 }, { label: "Выдох", seconds: 6 }] }),
    scheme: (id) => ({ id, type: "scheme", title: "Схема действия", note: "",
                       cards: [{ label: "Шаг 1", text: "" }] }),
  };
  const STEP_TYPE_LABELS = { text: "Текст", timer: "Таймер", prompt: "Вопросы", breath: "Дыхание", scheme: "Схема" };

  function addStep(techId, type) {
    const make = STEP_TEMPLATES[type] || STEP_TEMPLATES.text;
    snapshot();
    const node = techNode(techId);
    node.ownSteps = node.ownSteps || [];
    const id = nextId("step");
    node.ownSteps.push(make(id));
    // Новый экран встаёт в конец, но если владелец уже задавал порядок —
    // его надо дописать явно, иначе он потеряется среди «неизвестных».
    if (Array.isArray(ov.order.steps[techId])) ov.order.steps[techId].push(id);
    persist(); return id;
  }
  // Свой экран — и добавленный кнопкой, и тот, с которым техника создана:
  // у техники владельца исходника нет вовсе, значит удалять можно любой её экран.
  function ownTechObj(id) { return ov.own.techniques.find((x) => x.id === id); }
  function isOwnStep(techId, stepId) {
    const node = ov.techniques[techId] || {};
    if ((node.ownSteps || []).some((s) => s.id === stepId)) return true;
    const t = ownTechObj(techId);
    return !!(t && (t.steps || []).some((s) => s.id === stepId));
  }
  function deleteStep(techId, stepId) {
    if (!isOwnStep(techId, stepId)) return false;
    snapshot();
    const node = ov.techniques[techId] || {};
    if (node.ownSteps) node.ownSteps = node.ownSteps.filter((s) => s.id !== stepId);
    const t = ownTechObj(techId);
    if (t && Array.isArray(t.steps)) t.steps = t.steps.filter((s) => s.id !== stepId);
    if (node.steps) delete node.steps[stepId];
    if (Array.isArray(ov.order.steps[techId]))
      ov.order.steps[techId] = ov.order.steps[techId].filter((x) => x !== stepId);
    prune(); persist(); return true;
  }
  // Где лежит сам объект своего экрана — чтобы править его поля на месте.
  function ownStepObj(techId, stepId) {
    const node = ov.techniques[techId] || {};
    const inAdded = (node.ownSteps || []).find((s) => s.id === stepId);
    if (inAdded) return inAdded;
    const t = ownTechObj(techId);
    return t && (t.steps || []).find((s) => s.id === stepId);
  }

  function addField(techId, stepId) {
    snapshot();
    const node = stepNode(techId, stepId);
    node.ownFields = node.ownFields || [];
    const id = nextId("fld");
    node.ownFields.push({ id, caption: "", placeholder: "" });
    if (Array.isArray(node.fieldOrder)) node.fieldOrder.push(id);
    persist(); return id;
  }
  function isOwnField(techId, stepId, fieldId) {
    const node = ((ov.techniques[techId] || {}).steps || {})[stepId] || {};
    if ((node.ownFields || []).some((f) => f.id === fieldId)) return true;
    const st = ownStepObj(techId, stepId);          // поле внутри своего экрана — тоже своё
    return !!(st && (st.fields || []).some((f) => f.id === fieldId));
  }
  function deleteField(techId, stepId, fieldId) {
    if (!isOwnField(techId, stepId, fieldId)) return false;
    snapshot();
    const node = stepNode(techId, stepId);
    if (node.ownFields) node.ownFields = node.ownFields.filter((f) => f.id !== fieldId);
    const st = ownStepObj(techId, stepId);
    if (st && Array.isArray(st.fields)) st.fields = st.fields.filter((f) => f.id !== fieldId);
    if (node.fields) delete node.fields[fieldId];
    if (Array.isArray(node.fieldOrder)) node.fieldOrder = node.fieldOrder.filter((x) => x !== fieldId);
    prune(); persist(); return true;
  }

  const isOwnSection   = (id) => ov.own.sections.some((x) => x.id === id);
  const isOwnTechnique = (id) => ov.own.techniques.some((x) => x.id === id);
  const isOwnProgram   = (id) => ov.own.programs.some((x) => x.id === id);

  function deleteSection(id) {
    if (!isOwnSection(id)) return false;
    snapshot();
    ov.own.sections = ov.own.sections.filter((x) => x.id !== id);
    delete ov.sections[id];
    delete ov.order.techniques[id];
    if (Array.isArray(ov.order.sections)) ov.order.sections = ov.order.sections.filter((x) => x !== id);
    // Техники осиротевшего раздела переезжают в первый ВИДИМЫЙ раздел: в скрытом
    // они пропали бы и с главной, и из редактора состава.
    rebuild();
    const fallback = (R.sections[0] || baseSections().find((x) => !((ov.sections[x.id] || {}).hidden)) || baseSections()[0] || {}).id;
    for (const t of baseTechniques()) {
      const cur = (ov.techniques[t.id] || {}).section || t.section;
      if (cur === id && fallback) patchTechRaw(t.id, { section: fallback });
    }
    prune(); persist(); return true;
  }
  function deleteTechnique(id) {
    if (!isOwnTechnique(id)) return false;
    snapshot();
    ov.own.techniques = ov.own.techniques.filter((x) => x.id !== id);
    delete ov.techniques[id];
    delete ov.order.steps[id];
    for (const sid in ov.order.techniques)
      ov.order.techniques[sid] = ov.order.techniques[sid].filter((x) => x !== id);
    // Из состава программ тоже: иначе программа ссылалась бы в пустоту.
    for (const p of basePrograms()) {
      const ids = ((ov.programs[p.id] || {}).techniqueIds) || p.techniqueIds || [];
      if (ids.includes(id)) {
        const left = ids.filter((x) => x !== id);
        const own = ov.own.programs.find((x) => x.id === p.id);
        if (own) own.techniqueIds = left;
        // Через patchProgram, а не напрямую: состав, совпавший с исходником, в слое
        // оставаться не должен — иначе новый релиз состава до владельца не дойдёт.
        if (!own || (ov.programs[p.id] && ov.programs[p.id].techniqueIds)) {
          const base = srcProgram(p.id) || {};
          const node = ov.programs[p.id] || (ov.programs[p.id] = {});
          if (JSON.stringify(left) === JSON.stringify(base.techniqueIds)) delete node.techniqueIds;
          else node.techniqueIds = left;
        }
      }
    }
    prune(); persist(); return true;
  }
  function deleteProgram(id) {
    if (!isOwnProgram(id)) return false;
    snapshot();
    ov.own.programs = ov.own.programs.filter((x) => x.id !== id);
    delete ov.programs[id];
    if (ov.prefs.defaultProgram === id) delete ov.prefs.defaultProgram;
    prune(); persist(); return true;
  }
  // patchTech без снимка — для внутренних перестановок внутри одной операции.
  function patchTechRaw(id, patch) {
    const base = srcTech(id) || {}; const node = techNode(id);
    for (const k in patch) { if (!TECH_KEYS.includes(k)) continue;
      if (patch[k] === undefined || JSON.stringify(patch[k]) === JSON.stringify(base[k])) delete node[k];
      else node[k] = patch[k]; }
  }

  /* ── Порядок ──────────────────────────────────────────────────────────────
     Список материализуется из того, что видно сейчас, и только потом в нём
     двигается один элемент — так перестановка не зависит от прежних списков. */
  function moveIn(arr, id, dir) {
    const i = arr.indexOf(id); if (i < 0) return arr;
    const j = i + (dir < 0 ? -1 : 1); if (j < 0 || j >= arr.length) return arr;
    const out = arr.slice(); [out[i], out[j]] = [out[j], out[i]]; return out;
  }
  function moveSection(id, dir) {
    snapshot();
    ov.order.sections = moveIn(R.sections.map((s) => s.id), id, dir);
    persist();
  }
  function moveTechnique(id, dir) {
    const t = R.byTech[id]; if (!t) return;
    snapshot();
    const ids = R.techniques.filter((x) => x.section === t.section).map((x) => x.id);
    ov.order.techniques[t.section] = moveIn(ids, id, dir);
    persist();
  }
  function moveStep(techId, stepId, dir) {
    const t = R.byTech[techId] || srcTech(techId); if (!t) return;
    snapshot();
    const cur = (R.byTech[techId] ? R.byTech[techId].steps : baseSteps(t)).map((s) => s.id);
    ov.order.steps[techId] = moveIn(cur, stepId, dir);
    persist();
  }
  function moveField(techId, stepId, fieldId, dir) {
    // Считаем по полному списку, включая скрытые поля: иначе стрелка
    // перепрыгивает через скрытое, а само оно вылетает из порядка.
    const cur = fieldsAll(techId, stepId).map((f) => f.id);
    if (!cur.length) return;
    snapshot();
    stepNode(techId, stepId).fieldOrder = moveIn(cur, fieldId, dir);
    persist();
  }
  function orderEdited() {
    return !!(ov.order.sections || Object.keys(ov.order.techniques).length || Object.keys(ov.order.steps).length);
  }
  function resetOrder() {
    snapshot();
    ov.order = { sections: null, techniques: {}, steps: {} };
    persist();
  }
  // Все экраны техники, включая скрытые — для редактора состава.
  function stepsAll(techId) {
    const t = srcTech(techId); if (!t) return [];
    return ordered(baseSteps(t).map((st) => resolveStep(techId, st)), ov.order.steps[techId], byIdKey);
  }
  function fieldsAll(techId, stepId) {
    const st = srcStep(techId, stepId); if (!st) return [];
    const node = ((ov.techniques[techId] || {}).steps || {})[stepId] || {};
    const fp = node.fields || {};
    return ordered(baseFields(techId, st).map((f) => apply(f, fp[f.id], FIELD_KEYS)), node.fieldOrder, byIdKey);
  }

  function resetSection(id) { snapshot(); delete ov.sections[id]; prune(); persist(); }
  function resetTech(id) {
    snapshot();
    const t = ov.techniques[id];
    if (t) {                                   // правки шагов и свои экраны не трогаем
      const keep = {};
      if (t.steps) keep.steps = t.steps;
      if (t.ownSteps) keep.ownSteps = t.ownSteps;
      ov.techniques[id] = keep;
    }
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
  // Счётчик правок текста. Созданное владельцем и порядок — не правки текста.
  const TEXT_ONLY = (keys) => keys.filter((k) => k !== "steps" && k !== "ownSteps");
  function editCount() {
    let n = 0;
    for (const id in ov.techniques) { const t = ov.techniques[id];
      n += TEXT_ONLY(Object.keys(t)).length;
      if (t.steps) for (const sid in t.steps)
        if (Object.keys(t.steps[sid]).some((k) => k !== "ownFields" && k !== "fieldOrder")) n++; }
    n += Object.keys(ov.sections).length + Object.keys(ov.programs).length + Object.keys(ov.ui).length;
    return n;
  }
  function ownCount() { return ov.own.sections.length + ov.own.techniques.length + ov.own.programs.length; }
  /* Сброс обещан ТОЛЬКО текстам из исходника. Всё, что владелец создал сам —
     свои разделы, техники, программы, свои экраны и поля, — остаётся вместе с
     названиями: у своего элемента исходника нет, возвращать его не к чему, а
     имя, данное в редакторе, лежит как раз в patch-узле. */
  function resetAll() {
    snapshot();
    const keep = { prefs: clone(ov.prefs || {}), own: clone(ov.own), order: clone(ov.order), seq: ov.seq };
    const techs = {};
    for (const id in ov.techniques) {
      const t = ov.techniques[id];
      if (isOwnTechnique(id)) { techs[id] = clone(t); continue; }   // своя техника — целиком
      const node = {};
      if (t.ownSteps) node.ownSteps = clone(t.ownSteps);
      if (t.steps) {
        const steps = {};
        for (const sid in t.steps) {
          if (isOwnStep(id, sid)) { steps[sid] = clone(t.steps[sid]); continue; }  // свой экран — целиком
          const keepStep = {};
          if (t.steps[sid].ownFields) keepStep.ownFields = clone(t.steps[sid].ownFields);
          if (t.steps[sid].fieldOrder) keepStep.fieldOrder = clone(t.steps[sid].fieldOrder);
          // Правки своих полей внутри исходного экрана — тоже его работа.
          if (t.steps[sid].fields) {
            const flds = {};
            for (const fid in t.steps[sid].fields) if (isOwnField(id, sid, fid)) flds[fid] = clone(t.steps[sid].fields[fid]);
            if (Object.keys(flds).length) keepStep.fields = flds;
          }
          if (Object.keys(keepStep).length) steps[sid] = keepStep;
        }
        if (Object.keys(steps).length) node.steps = steps;
      }
      if (Object.keys(node).length) techs[id] = node;
    }
    const sections = {}, programs = {};
    for (const id in ov.sections) if (isOwnSection(id)) sections[id] = clone(ov.sections[id]);
    for (const id in ov.programs) if (isOwnProgram(id)) programs[id] = clone(ov.programs[id]);
    ov = blank();
    Object.assign(ov, keep);
    ov.techniques = techs; ov.sections = sections; ov.programs = programs;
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
    inProgram, srcStep, srcTech, srcSection, srcProgram,
    UI_DEFAULTS, UI_LABELS,
    ui, setUi, uiEdited: (k) => ov.ui[k] !== undefined,
    affirmations, affirmCustom,
    dayLines, dayLinesCustom, dayLineFor,
    setDayLines: (a) => { snapshot(); write(K.daylines, a); },
    resetDayLines: () => { snapshot(); localStorage.removeItem(K.daylines); },
    setAffirmations: (a) => { snapshot(); write(K.affirm, a); },
    resetAffirmations: () => { snapshot(); localStorage.removeItem(K.affirm); },
    ifthens, setIfthens, mainIfthen, pairText, useIfthen, parsePair,
    vision, setVision, resetVision, visionCustom,
    voiceStale, voiceBaseText, useVoiceText,
    patchStep, patchField, patchTech, patchSection, patchProgram,
    resetStep, resetSection, resetTech, resetProgram, resetAll,
    hiddenList, unhide,
    stepEdited, editCount, ownCount,
    createSection, createTechnique, createProgram, duplicateTechnique,
    deleteSection, deleteTechnique, deleteProgram,
    addStep, deleteStep, isOwnStep, isOwnSection, isOwnTechnique, isOwnProgram,
    addField, deleteField, isOwnField,
    moveSection, moveTechnique, moveStep, moveField, orderEdited, resetOrder,
    stepsAll, fieldsAll, STEP_TYPE_LABELS,
    pref, setPref, batch,
    exportAll, importAll,
    undo, canUndo: () => !!undoSnap,
  };
})();
