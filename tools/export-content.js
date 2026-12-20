#!/usr/bin/env node
/* Собирает CONTENT.md из самих файлов контента, чтобы выгрузка не расходилась
   с приложением. Запуск:  node tools/export-content.js > CONTENT.md
   Зависимостей нет. */
"use strict";
const path = require("path");
const root = path.join(__dirname, "..");

// techniques.js и content.js написаны под браузер: даём им окно и localStorage-заглушку.
const store = {};
global.window = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
require(path.join(root, "techniques.js"));
require(path.join(root, "content.js"));

const W = global.window, C = W.Content;
const out = [];
const w = (s = "") => out.push(s);
const esc = (s) => String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\n/g, " ");

const STEP_LABEL = {
  intro: "вступление", text: "текст", scheme: "схема из карточек", example: "разбор/факт",
  research: "исследование", try: "попробуй", timer: "таймер", breath: "дыхание",
  prompt: "поля ввода", affirm: "список аффирмаций", ifthen: "план «если-то»", raisebar: "новая планка",
};

w("# Выгрузка контента приложения «Утро»");
w("");
w("Весь текст, который видит владелец, без кода логики. Файл собирается скриптом");
w("`node tools/export-content.js > CONTENT.md`, поэтому не расходится с приложением.");
w("");
w(`Версия контента: ${W.SECTIONS.length} ${W.SECTIONS.length === 1 ? "раздел" : "разделов"}, ` +
  `${W.TECHNIQUES.length} техник, ${W.PROGRAMS.length} программы.`);
w("");
w("---");
w("");
w("## 0. Где что лежит");
w("");
w("| Что | Где | Как менять |");
w("|---|---|---|");
w("| Разделы, техники, программы | `techniques.js` — `window.SECTIONS`, `window.TECHNIQUES`, `window.PROGRAMS` | это **исходник**; приложение его никогда не переписывает |");
w("| Личные списки: аффирмации, «если-то», строки дня | `techniques.js` — `window.MY_AFFIRMATIONS`, `window.MY_IFTHEN`, `window.MY_DAYLINES` | стартовое наполнение; дальше владелец ведёт их в приложении |");
w("| Тексты интерфейса: девиз, пуш, «Гонг», служебные шаги | `content.js` — `UI_DEFAULTS` | правятся в приложении: Настройки → Тексты интерфейса |");
w("| Правки владельца | `localStorage`, ключ `mr.overlay` | отдельный слой поверх исходника, привязан к id шагов |");
w("| Свои разделы, техники, программы и экраны | тот же `mr.overlay`, ветка `own` | создаются в приложении: Настройки → Разделы и техники, Состав программ |");
w("| Свой порядок разделов, техник, экранов и полей | тот же `mr.overlay`, ветка `order` | стрелки ↑↓ в тех же редакторах; «Вернуть исходный порядок» сбрасывает |");
w("| Озвучка: 16 дорожек голоса тренера | файлы `audio/voice/v/*.m4a`, имена совпадают с полем `voice` у шага | заменяются файлом; текст для перезаписи выгружается из редактора |");
w("| Образ цели (для дорожки «ради чего») | `techniques.js` — `window.MY_VISION`, правки в `localStorage`, ключ `mr.vision` | Настройки → Образ цели |");
w("| Текст, с которого записана озвучка | `techniques.js` — `window.VOICE_BASE` | по нему приложение видит, что список разошёлся с голосом |");
w("| Трек выхода | файл `audio/walkout.m4a`, он же в офлайн-кеше воркера | Настройки → Трек выхода: встроенный, своя ссылка или без трека |");
w("| Название, описание, иконки | `index.html`, `manifest.webmanifest` | вручную |");
w("");
w("Обновление `techniques.js` не стирает его правки: слой накладывается поверх, а шаг, которого");
w("он не касался, получает новый текст релиза. Поэтому **id шагов менять нельзя** — на них");
w("держатся и правки, и записи журнала. Элементы, созданные владельцем, получают id вида");
w("`my-tech-7`, `my-step-12` из счётчика в слое и никогда не переиспользуются, даже после");
w("удаления. Элемент из исходника удалить нельзя — только скрыть, и скрытое возвращается.");
w("Новый экран из релиза, добавленный в середину техники, у владельца со своим порядком");
w("встанет в конец списка: в списке порядка его ещё нет.");
w("");
w("Типы шагов: " + Object.entries(STEP_LABEL).map(([k, v]) => `\`${k}\` — ${v}`).join(", ") + ".");
w("");
w("В режиме программы по умолчанию скрыты `example` и `research`; у любого шага это");
w("переключается флагом `inProgram`, в том числе из приложения.");
w("");
w("---");
w("");
w("## 1. Программы");
w("");
for (const p of W.PROGRAMS) {
  w(`### ${p.emoji} ${p.title} \`${p.id}\``);
  w("");
  if (p.subtitle) w(`*${p.subtitle}*`);
  w("");
  w(p.about || "");
  w("");
  const techs = (p.techniqueIds || []).map((id) => W.TECHNIQUES.find((t) => t.id === id)).filter(Boolean);
  const screens = techs.reduce((n, t) => n + C.stepsProgram(t).length, 0);
  w(`Состав: ${techs.map((t) => `${t.emoji} ${t.title}`).join(" → ")}.`);
  w("");
  // Служебный экран обязательства показывается, только если шаг дня не спрашивает
  // сама техника — тем же правилом, что и в приложении.
  const asks = techs.some((t) => C.stepsProgram(t).some((st) => (st.fields || []).some((f) => f.action)));
  w(`Экранов в программе: ${screens}${asks ? " (шаг дня берётся полем внутри техники, служебный экран обязательства не показывается)" : " + экран обязательства дня"}.`);
  if (p.weekly) w("");
  if (p.weekly) w("Показывается карточкой в выбранный день недели и в стрик не входит.");
  w("");
}
w("---");
w("");
w("## 2. Разделы и техники");
w("");
for (const sec of W.SECTIONS) {
  const items = W.TECHNIQUES.filter((t) => t.section === sec.id);
  if (!items.length) continue;
  w(`## ${sec.emoji} ${sec.title} \`${sec.id}\``);
  w("");
  w(`Подсказка раздела: «${sec.hint}»`);
  w("");
  for (const t of items) {
    w(`### ${t.emoji} ${t.title} \`${t.id}\``);
    w("");
    w(`- Подзаголовок: «${t.subtitle}»`);
    w(`- Когда: «${t.when}»`);
    w(`- Девиз: «${t.tagline}»`);
    w("");
    for (const st of t.steps) {
      const inProg = C.inProgram(st) ? "в программе" : "только в библиотеке";
      w(`**\`${st.id}\`** · ${STEP_LABEL[st.type] || st.type} · ${inProg}`);
      w("");
      if (st.title) w(`- Заголовок: «${st.title}»`);
      if (st.subtitle) w(`- Подзаголовок: «${st.subtitle}»`);
      if (st.meta) w(`- Метка: «${st.meta}»`);
      if (st.label) w(`- Подпись: «${st.label}»`);
      if (st.body) w(`- Текст: «${st.body}»`);
      if (st.note) w(`- Примечание: «${st.note}»`);
      if (st.hint) w(`- Подсказка: «${st.hint}»`);
      if (st.source) w(`- Источник: **${st.source}**`);
      if (st.seconds) w(`- Секунд: ${st.seconds}${st.hold ? ` · тишина после дорожки ${st.hold}` : ""}`);
      if (st.voice) w(`- Озвучка: \`audio/voice/${st.voice}\`${st.voiceOf ? ` · текст из списка «${st.voiceOf === "vision" ? "Образ цели" : "Мои аффирмации"}»` : ""}`);
      if (st.haptic === "breath") w("- Вибрация в такт фазам, без голоса");
      if (st.cycles) w(`- Циклов: ${st.cycles} · ритм ${(st.pattern || []).map((x) => `${x.label} ${x.seconds}с`).join(" → ")}`);
      if (st.cards) for (const [i, c] of st.cards.entries()) w(`- Карточка ${i + 1}: **${c.label}** — «${c.text}»`);
      if (st.fields) for (const f of st.fields) {
        const bits = [`подсказка «${f.placeholder || ""}»`];
        if (f.value) bits.push(`значение «${f.value}»`);
        if (f.prefill === "tomorrow") bits.push("подставляется из вечернего «Завтра первым делом я…»");
        else if (f.prefill === "none") bits.push("не помнит прошлый ответ");
        else bits.push("помнит прошлый ответ");
        if (f.action) bits.push("**это и есть шаг дня**");
        w(`- Поле \`${f.id}\`: ${bits.join(", ")}`);
      }
      if (st.chart) {
        w(`- График «${st.chart.title}»: ` + st.chart.items.map((x) => `${x.label} ${x.display ?? x.value}`).join(", "));
        if (st.chart.note) w(`  - примечание: «${st.chart.note}»`);
      }
      if (st.mode === "pick") w("- Выбор пары из списка «Мои если-то», внизу «＋ своё»");
      if (st.from === "affirmations") w("- Показывает весь список «Мои аффирмации»");
      if (st.action === "track") w("- Кнопка «Включить трек» по ссылке из Настроек; без ссылки кнопки нет");
      w("");
    }
  }
}
w("---");
w("");
w("## 3. Личные списки (стартовое наполнение)");
w("");
w("### Мои аффирмации");
w("");
for (const a of W.MY_AFFIRMATIONS) w(`- «${a}»`);
w("");
w("Показываются целиком на экране «В полный голос» в технике «Выход» и в технике «Аффирмации».");
w("");
w("### Мои «если-то»");
w("");
for (const p of W.MY_IFTHEN) w(`- ЕСЛИ ${p.if} → ТО ${p.then}${p.main ? " — **главная**" : ""}`);
w("");
w("Главная пара показывается на главном экране и в «Сдвиге планки»; из этого списка он выбирает");
w("помеху на экране «Что сегодня может сбить».");
w("");
w("### Строки дня");
w("");
const DOW = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
for (const [i, l] of (W.MY_DAYLINES || []).entries()) w(`- ${DOW[i]}: «${l}»`);
w("");
w("Показываются на «Гонге» — экране завершения утренней программы.");
w("");
w("---");
w("");
w("## 4. Тексты интерфейса");
w("");
w("Правятся в приложении: Настройки → Тексты интерфейса. `{сумма}` подставляет планку месяца,");
w("`{шаг}` — шаг дня.");
w("");
w("| Что это | Текст |");
w("|---|---|");
for (const k of Object.keys(C.UI_DEFAULTS)) w(`| ${esc(C.UI_LABELS[k] || k)} | «${esc(C.UI_DEFAULTS[k])}» |`);
w("");
console.log(out.join("\n"));
