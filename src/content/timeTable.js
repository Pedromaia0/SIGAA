// Extensão de códigio aberto feita por https://github.com/Pedromaia0/
// Sinta-se à vontade para contribuir

function extractClassesRows() {
  let turmas_portal = document.getElementById("turmas-portal");

  if (turmas_portal == null) {
    return null; // Se não estiver na pagina principal
  }

  let all_subjects = [...turmas_portal.getElementsByTagName("table")].at(-1);

  let subjects = [...all_subjects.getElementsByTagName("tr")].slice(2, -1);

  subjects = subjects.filter((e) => e.childElementCount > 2);

  return subjects;
}

// Remove acentos: "INTRODUÇÃO" -> "INTRODUCAO"
function stripAccents(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// Mesmas regras do campus-app (services/sigaa-parser.ts)
function getClassAcronym(subject_name) {
  if (!subject_name) return "";

  const roman_regex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X)$/i;

  const words = stripAccents(subject_name).trim().toUpperCase().split(/\s+/);

  let roman_suffix = "";
  let effective_words = words;

  // Checa se a última palavra é um numeral romano
  const last_word = words[words.length - 1];

  if (roman_regex.test(last_word)) {
    roman_suffix = "-" + last_word;
    effective_words = words.slice(0, -1);
  }

  const acronym = effective_words
    .filter((w) => !disallowd_words.includes(w.toLowerCase())) // Remove preposições e conjunções da sigla
    .map((w) => w[0])
    .join("");

  return acronym + roman_suffix;
}

function extractClassInfo(tr) {
  let class_name = tr.getElementsByClassName("descricao")[0].textContent.trim();
  let location = tr.getElementsByClassName("info")[0].textContent.trim();
  let calendar = tr.getElementsByClassName("info")[1].textContent.trim();
  let class_acronym = getClassAcronym(class_name);
  // Link do SIGAA para entrar na turma (usado nos cards do horário)
  let link = tr.getElementsByClassName("descricao")[0].querySelector("a");

  return { class_name, location, calendar, class_acronym, link };
}

function expandSchedule(subjectData) {
  const { class_name, location, calendar, class_acronym } = subjectData;

  const result = {};

  const blocks = calendar.split(",").map((el) => el.trim());

  blocks.forEach((block) => {
    /**
     * Exemplo de block input:
     * 246M12 (02/03/2026 - 06/03/2026)
     */
    const match = block.match(
      /^(\d+)([MTN])(\d+)\s*\((\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})\)$/,
    ); // Mágica

    if (!match) return;

    const weekdays = match[1].split("").map(Number);
    const shift = match[2];
    const slots = match[3].split("").map(Number);

    const start = parseBRDate(match[4]);
    let end = parseBRDate(match[5]);
    end.setDate(parseBRDate(match[5]).getDate() + 1); // Dia final + 1

    for (
      let current = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate(),
        12,
      );
      current <= end;
      current.setDate(current.getDate() + 1)
    ) {
      const jsDay = current.getDay();
      const weekdaySIGAA = jsDay + 1;

      if (!weekdays.includes(weekdaySIGAA)) continue;

      const dateKey = formatISODate(
        new Date(current.getFullYear(), current.getMonth(), current.getDate()),
      );

      if (!result[dateKey]) result[dateKey] = [];

      slots.forEach((slot) => {
        result[dateKey].push({
          class_name,
          class_acronym,
          location,
          shift,
          slot,
        });
      });
    }
  });

  return result;
}

/**
 * Mescla vários horários em um único calendário
 */
function buildGlobalSchedule(subjectsData) {
  const globalSchedule = {};

  subjectsData.forEach((subject) => {
    const expanded = expandSchedule(subject);

    Object.entries(expanded).forEach(([date, classes]) => {
      if (!globalSchedule[date]) {
        globalSchedule[date] = [];
      }

      globalSchedule[date].push(...classes);
    });
  });

  // Ordena os horários
  Object.values(globalSchedule).forEach((dayClasses) => {
    dayClasses.sort((a, b) => {
      if (a.shift !== b.shift) {
        return a.shift.localeCompare(b.shift);
      }
      return a.slot - b.slot;
    });
  });

  return globalSchedule;
}


// ================= Modelo da semana =================

const SHIFT_NAMES = { M: "Manhã", T: "Tarde", N: "Noite" };

// Um tom por matéria (HSL), bem separados entre si
const SUBJECT_HUES = [212, 152, 28, 268, 348, 188, 48, 300, 112, 0, 236, 76];

const scheduleState = {
  globalSchedule: {},
  subjects: [], // Matérias com aula: { class_name, class_acronym, location, codes, hue }
  hues: {}, // class_name -> tom
  links: {}, // class_name -> link do SIGAA para a turma
  slots: [], // Horários exibidos: { key, shift, slot, start, end }
  dayOffsets: [], // 0 = segunda ... 6 = domingo
  firstMonday: null,
  lastMonday: null,
  weekStart: null,
  dark: false,
  ui: null, // Elementos dentro do shadow DOM
};

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function getMonday(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function parseISODate(iso) {
  return new Date(iso + "T12:00:00");
}

function formatDayMonth(date) {
  return [
    String(date.getDate()).padStart(2, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
  ].join("/");
}

function formatWeekRange(weekStart) {
  const lastOffset = scheduleState.dayOffsets.at(-1) ?? 4;
  const end = addDays(weekStart, lastOffset);
  return `${formatDayMonth(weekStart)} – ${formatDayMonth(end)}/${end.getFullYear()}`;
}

/**
 * Prepara tudo que não muda entre semanas: cores, horários e dias exibidos.
 */
function prepareSchedule(allClasses) {
  const globalSchedule = buildGlobalSchedule(allClasses);
  const dates = Object.keys(globalSchedule).sort();
  const allEntries = Object.values(globalSchedule).flat();

  // Matérias com aula, em ordem alfabética da sigla, cada uma com sua cor
  const withClasses = new Set(allEntries.map((e) => e.class_name));
  const subjects = allClasses
    .filter((c) => withClasses.has(c.class_name))
    .filter(
      (c, i, arr) => arr.findIndex((o) => o.class_name === c.class_name) === i,
    )
    .sort((a, b) => a.class_acronym.localeCompare(b.class_acronym))
    .map((c, i) => ({
      ...c,
      // "246M12 (02/03/2026 - 06/03/2026), ..." -> "246M12 ..."
      codes: c.calendar
        .replace(/\s*\([^)]*\)/g, "")
        .split(",")
        .map((code) => code.trim())
        .filter((code, j, arr) => code && arr.indexOf(code) === j)
        .join(" "),
      hue: SUBJECT_HUES[i % SUBJECT_HUES.length],
    }));

  const hues = {};
  const links = {};
  subjects.forEach((s) => {
    hues[s.class_name] = s.hue;
    if (s.link) links[s.class_name] = s.link;
  });

  // Horários exibidos: do primeiro ao último usado em cada turno
  const used = {};
  allEntries.forEach(({ shift, slot }) => {
    const [min, max] = used[shift] || [slot, slot];
    used[shift] = [Math.min(min, slot), Math.max(max, slot)];
  });

  const slots = Object.entries(class_schedules)
    .map(([key, time]) => ({
      key,
      shift: key[0],
      slot: Number(key.slice(1)),
      ...time,
    }))
    .filter(
      (s) => used[s.shift] && s.slot >= used[s.shift][0] && s.slot <= used[s.shift][1],
    );

  // Segunda a sexta sempre; sábado e domingo só se houver aula
  const jsDays = new Set(dates.map((d) => parseISODate(d).getDay()));
  const dayOffsets = [0, 1, 2, 3, 4];
  if (jsDays.has(6)) dayOffsets.push(5);
  if (jsDays.has(0)) dayOffsets.push(6);

  const today = getMonday(new Date());

  Object.assign(scheduleState, {
    globalSchedule,
    subjects,
    hues,
    links,
    slots,
    dayOffsets,
    firstMonday: dates.length ? getMonday(parseISODate(dates[0])) : today,
    lastMonday: dates.length ? getMonday(parseISODate(dates.at(-1))) : today,
  });
}

/**
 * Monta a grade de uma semana. cells[dia][horário] é { entries, span } ou
 * null quando a célula está coberta pela de cima (aula de vários horários).
 */
function buildWeekModel(weekStart) {
  const { globalSchedule, slots, dayOffsets } = scheduleState;
  const todayIso = formatISODate(new Date());
  let hasClasses = false;

  const days = dayOffsets.map((offset) => {
    const date = addDays(weekStart, offset);
    const iso = formatISODate(date);
    return {
      date,
      iso,
      name: weekdays[offset].slice(0, 3),
      label: formatDayMonth(date),
      isToday: iso === todayIso,
    };
  });

  const cells = days.map((day) => {
    const dayEntries = globalSchedule[day.iso] || [];

    const column = slots.map((slot) => {
      const entries = dayEntries
        .filter((e) => `${e.shift}${e.slot}` === slot.key)
        .filter(
          (e, i, arr) => arr.findIndex((o) => o.class_name === e.class_name) === i,
        )
        .sort((a, b) => a.class_name.localeCompare(b.class_name));

      if (entries.length) hasClasses = true;
      return { entries, span: 1 };
    });

    // Junta horários seguidos da mesma matéria no mesmo turno
    let anchor = 0;
    for (let s = 1; s < column.length; s++) {
      const a = column[anchor];
      const sameClasses =
        a.entries.length > 0 &&
        slots[s].shift === slots[anchor].shift &&
        a.entries.map((e) => e.class_name).join("|") ===
          column[s].entries.map((e) => e.class_name).join("|");

      if (sameClasses) {
        a.span++;
        column[s] = null;
      } else {
        anchor = s;
      }
    }

    return column;
  });

  return { days, slots, cells, hasClasses };
}

// ================= Tabela na página =================

const SCHEDULE_CSS = `
:host { display: block; margin: 16px 0; }

.sp {
  --bg: #ffffff;
  --surface: #f7f8fa;
  --border: #e4e7eb;
  --grid: #eef0f3;
  --text: #1f2937;
  --muted: #6b7280;
  --accent: #2563eb;
  --accent-text: #ffffff;
  --today: rgba(37, 99, 235, 0.06);
  --today-text: #2563eb;
  --chip-s: 75%;
  --chip-l: 93%;
  --chip-text-l: 26%;
  --chip-sub-l: 38%;
  --chip-bar-l: 48%;

  box-sizing: border-box;
  padding: 14px 14px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg);
  color: var(--text);
  font: 12px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  text-align: left;
}

.sp.sp-dark {
  --bg: #16181c;
  --surface: #1d2025;
  --border: #2b2f36;
  --grid: #23272d;
  --text: #e5e7eb;
  --muted: #9ca3af;
  --accent: #5b9cff;
  --accent-text: #0b1220;
  --today: rgba(91, 156, 255, 0.09);
  --today-text: #7fb2ff;
  --chip-s: 40%;
  --chip-l: 22%;
  --chip-text-l: 90%;
  --chip-sub-l: 75%;
  --chip-bar-l: 62%;
}

.sp *, .sp *::before, .sp *::after { box-sizing: inherit; }

/* Barra superior */
.sp-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 12px;
}
.sp-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.sp-title h3 { margin: 0; font-size: 15px; font-weight: 650; }
.sp-range { color: var(--muted); font-variant-numeric: tabular-nums; }
.sp-actions { display: flex; align-items: center; gap: 8px; }
.sp-nav {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}

.sp-btn {
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text);
  font: inherit;
  line-height: 1.2;
  cursor: pointer;
}
.sp-nav .sp-btn { border: 0; border-radius: 0; }
.sp-nav .sp-btn + .sp-btn { border-left: 1px solid var(--border); }
.sp-btn:hover:not(:disabled) { background: var(--surface); }
.sp-btn:disabled { opacity: 0.45; cursor: default; }
.sp-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sp-icon { padding: 3px 11px; font-size: 16px; }
.sp-primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-text);
  font-weight: 600;
}
.sp-primary:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }

/* Grade */
.sp-scroll {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.sp-table {
  width: 100%;
  min-width: 560px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}
.sp-table th, .sp-table td { padding: 0; border: 0; }

.sp-table thead th {
  padding: 8px 4px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  font-weight: 600;
  text-align: center;
}
.sp-table thead th + th { border-left: 1px solid var(--grid); }
.sp-corner { width: 92px; }
.sp-day-name { display: block; font-size: 12px; }
.sp-day-date {
  display: block;
  color: var(--muted);
  font-size: 11px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
th.sp-today .sp-day-name, th.sp-today .sp-day-date { color: var(--today-text); }
th.sp-today .sp-day-date { font-weight: 600; }

.sp-shift th {
  padding: 7px 10px 4px;
  border-bottom: 1px solid var(--grid);
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-align: left;
  text-transform: uppercase;
}
.sp-shift:not(:first-child) th { border-top: 1px solid var(--border); }

.sp-row > * { height: 46px; border-bottom: 1px solid var(--grid); }
.sp-table tbody tr:last-child > * { border-bottom: 0; }
.sp-time { padding: 0 10px; text-align: left; font-weight: 400; white-space: nowrap; }
.sp-slot { display: block; font-size: 11px; font-weight: 700; }
.sp-hours { display: block; color: var(--muted); font-size: 10.5px; font-variant-numeric: tabular-nums; }

.sp-cell { position: relative; border-left: 1px solid var(--grid); }
.sp-cell.sp-today { background: var(--today); }
.sp-stack {
  position: absolute;
  inset: 3px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sp-chip {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 3px 7px;
  overflow: hidden;
  border-left: 3px solid hsl(var(--h) 65% var(--chip-bar-l));
  border-radius: 7px;
  background: hsl(var(--h) var(--chip-s) var(--chip-l));
  color: hsl(var(--h) 50% var(--chip-text-l));
  cursor: default;
}
a.sp-chip {
  text-decoration: none;
  cursor: pointer;
  transition: filter 0.12s, box-shadow 0.12s;
}
a.sp-chip:hover {
  filter: brightness(0.97) saturate(1.15);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
}
.sp-dark a.sp-chip:hover { filter: brightness(1.18); box-shadow: none; }
a.sp-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

.sp-chip strong, .sp-chip span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.sp-chip strong { font-size: 12px; font-weight: 700; }
.sp-chip span { color: hsl(var(--h) 30% var(--chip-sub-l)); font-size: 10.5px; }

.sp-empty { margin: 10px 0 0; color: var(--muted); text-align: center; }

/* Legenda */
.sp-legend {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px 16px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
.sp-legend li { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.sp-dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: hsl(var(--h) 65% var(--chip-bar-l));
}
.sp-legend-text { min-width: 0; }
.sp-legend-name b { margin-right: 4px; }
.sp-legend-name a { color: inherit; text-decoration: none; cursor: pointer; }
.sp-legend-name a:hover { text-decoration: underline; }
.sp-legend-name a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
.sp-legend-meta {
  display: block;
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
`;

const SCHEDULE_HTML = `
<section class="sp">
  <header class="sp-toolbar">
    <div class="sp-title">
      <h3>Horário semanal</h3>
      <span class="sp-range"></span>
    </div>
    <div class="sp-actions">
      <div class="sp-nav">
        <button type="button" class="sp-btn sp-icon" data-action="prev" title="Semana anterior" aria-label="Semana anterior">‹</button>
        <button type="button" class="sp-btn" data-action="today" title="Semana atual">Hoje</button>
        <button type="button" class="sp-btn sp-icon" data-action="next" title="Próxima semana" aria-label="Próxima semana">›</button>
      </div>
      <button type="button" class="sp-btn sp-primary" data-action="save">Salvar imagem</button>
    </div>
  </header>
  <div class="sp-scroll">
    <table class="sp-table">
      <thead></thead>
      <tbody></tbody>
    </table>
  </div>
  <p class="sp-empty" hidden>Nenhuma aula nesta semana.</p>
  <ul class="sp-legend"></ul>
</section>
`;

/**
 * Faz um elemento do horário abrir a turma usando o link original do SIGAA.
 * Clique normal aciona o link (mesma guia); clique do meio, Ctrl+clique e
 * "Abrir em nova guia" usam o href, que o patchJsfLinks.js preenche depois.
 */
function linkToClass(anchor, link) {
  const syncHref = () => {
    const href = link.getAttribute("href");
    if (href && !href.startsWith("#") && !href.startsWith("javascript:")) {
      anchor.href = href;
    } else {
      anchor.removeAttribute("href");
    }
  };

  syncHref();
  anchor.tabIndex = 0;
  ["pointerenter", "mousedown", "focus"].forEach((type) =>
    anchor.addEventListener(type, syncHref),
  );

  anchor.addEventListener("click", (event) => {
    const isNewTabIntent =
      event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0;
    if (isNewTabIntent && anchor.hasAttribute("href")) return; // Navegador abre o href

    event.preventDefault();
    link.click();
  });

  // Sem href o Enter não vira clique sozinho
  anchor.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !anchor.hasAttribute("href")) link.click();
  });
}

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/**
 * Cria o horário semanal dentro de um shadow DOM, para que nem o CSS do SIGAA
 * nem o modo escuro da extensão mexam no visual.
 */
function createTimeTable() {
  const host = document.createElement("div");
  host.id = "schedule-wrapper";
  // O modo escuro pinta todas as divs da página; o host fica transparente
  host.style.setProperty("background", "transparent", "important");
  host.style.setProperty("box-shadow", "none", "important");

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${SCHEDULE_CSS}</style>${SCHEDULE_HTML}`;

  const ui = {
    root: shadow.querySelector(".sp"),
    range: shadow.querySelector(".sp-range"),
    thead: shadow.querySelector("thead"),
    tbody: shadow.querySelector("tbody"),
    empty: shadow.querySelector(".sp-empty"),
    legend: shadow.querySelector(".sp-legend"),
    prev: shadow.querySelector('[data-action="prev"]'),
    next: shadow.querySelector('[data-action="next"]'),
  };
  scheduleState.ui = ui;

  shadow.querySelector(".sp-toolbar").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;

    const action = button.dataset.action;
    if (action === "prev") showWeek(addDays(scheduleState.weekStart, -7));
    if (action === "next") showWeek(addDays(scheduleState.weekStart, 7));
    if (action === "today") showWeek(getMonday(new Date()));
    if (action === "save") renderScheduleImage();
  });

  setScheduleDarkMode(scheduleState.dark);
  renderLegend();

  document.getElementById("turmas-portal").appendChild(host);
}

function setScheduleDarkMode(enabled) {
  scheduleState.dark = !!enabled;
  scheduleState.ui?.root.classList.toggle("sp-dark", scheduleState.dark);
}

function renderLegend() {
  const { legend } = scheduleState.ui;
  legend.replaceChildren();

  scheduleState.subjects.forEach((subject) => {
    const item = el("li");
    item.style.setProperty("--h", subject.hue);

    const text = el("div", "sp-legend-text");
    const name = el("div", "sp-legend-name");
    const link = scheduleState.links[subject.class_name];
    const label = el(link ? "a" : "span");
    label.append(el("b", "", subject.class_acronym), subject.class_name);
    if (link) {
      label.title = "Abrir turma";
      linkToClass(label, link);
    }
    name.appendChild(label);

    const meta = [subject.location, subject.codes].filter(Boolean).join(" · ");
    const metaEl = el("span", "sp-legend-meta", meta);
    metaEl.title = meta;

    text.append(name, metaEl);
    item.append(el("span", "sp-dot"), text);
    legend.appendChild(item);
  });
}

/**
 * Mostra a semana que começa na segunda-feira weekStart
 */
function showWeek(weekStart) {
  const ui = scheduleState.ui;
  if (!ui) return;

  scheduleState.weekStart = weekStart;
  const { days, slots, cells, hasClasses } = buildWeekModel(weekStart);

  ui.range.textContent = formatWeekRange(weekStart);
  ui.prev.disabled = weekStart <= scheduleState.firstMonday;
  ui.next.disabled = weekStart >= scheduleState.lastMonday;
  ui.empty.hidden = hasClasses;

  // Cabeçalho com os dias
  const headRow = el("tr");
  headRow.appendChild(el("th", "sp-corner"));
  days.forEach((day) => {
    const th = el("th", day.isToday ? "sp-today" : "");
    th.scope = "col";
    th.append(el("span", "sp-day-name", day.name), el("span", "sp-day-date", day.label));
    headRow.appendChild(th);
  });
  ui.thead.replaceChildren(headRow);

  // Corpo: um bloco por turno, uma linha por horário
  const rows = [];
  slots.forEach((slot, s) => {
    if (s === 0 || slots[s - 1].shift !== slot.shift) {
      const shiftRow = el("tr", "sp-shift");
      const th = el("th", "", SHIFT_NAMES[slot.shift] || slot.shift);
      th.colSpan = days.length + 1;
      th.scope = "colgroup";
      shiftRow.appendChild(th);
      rows.push(shiftRow);
    }

    const row = el("tr", "sp-row");
    const time = el("th", "sp-time");
    time.scope = "row";
    time.append(
      el("span", "sp-slot", slot.key),
      el("span", "sp-hours", `${slot.start} – ${slot.end}`),
    );
    row.appendChild(time);

    days.forEach((day, d) => {
      const cell = cells[d][s];
      if (cell === null) return; // Coberta pela aula de cima

      const td = el("td", day.isToday ? "sp-cell sp-today" : "sp-cell");
      td.rowSpan = cell.span;

      if (cell.entries.length) {
        const end = slots[s + cell.span - 1].end;
        const stack = el("div", "sp-stack");

        cell.entries.forEach((entry) => {
          const link = scheduleState.links[entry.class_name];
          const chip = el(link ? "a" : "div", "sp-chip");
          chip.style.setProperty("--h", scheduleState.hues[entry.class_name] ?? 212);
          chip.title = `${entry.class_name}\n${entry.location}\n${day.name} ${slot.start} – ${end}`;
          if (link) {
            chip.title += "\nClique para abrir a turma";
            linkToClass(chip, link);
          }
          chip.append(
            el("strong", "", entry.class_acronym || entry.class_name),
            el("span", "", entry.location),
          );
          stack.appendChild(chip);
        });

        td.appendChild(stack);
      }

      row.appendChild(td);
    });

    rows.push(row);
  });

  ui.tbody.replaceChildren(...rows);
}

// ================= Exportar como imagem =================

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// Corta o texto com "…" para caber na largura
function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && ctx.measureText(text.slice(0, end) + "…").width > maxWidth) {
    end--;
  }
  return text.slice(0, end) + "…";
}

/**
 * Exporta a semana exibida para PNG, com o mesmo visual (tema claro)
 */
function renderScheduleImage() {
  const weekStart = scheduleState.weekStart;
  const { days, slots, cells } = buildWeekModel(weekStart);
  const subjects = scheduleState.subjects;

  const C = {
    bg: "#ffffff",
    surface: "#f7f8fa",
    border: "#e4e7eb",
    grid: "#eef0f3",
    text: "#1f2937",
    muted: "#6b7280",
    today: "rgba(37, 99, 235, 0.06)",
    todayText: "#2563eb",
  };
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

  const scale = 2;
  const pad = 24;
  const titleH = 40;
  const headH = 44;
  const shiftH = 26;
  const rowH = 50;
  const timeW = 100;
  const dayW = 136;
  const legendGap = 18;
  const legendLineH = 34;

  // Posição vertical de cada horário
  const gridTop = pad + titleH;
  const shiftRows = [];
  const slotY = [];
  let y = gridTop + headH;
  slots.forEach((slot, s) => {
    if (s === 0 || slots[s - 1].shift !== slot.shift) {
      shiftRows.push({ y, shift: slot.shift, first: s === 0 });
      y += shiftH;
    }
    slotY[s] = y;
    y += rowH;
  });
  const gridBottom = y;

  const gridW = timeW + days.length * dayW;
  const width = pad * 2 + gridW;
  const legendTop = gridBottom + legendGap;
  const height = legendTop + subjects.length * legendLineH + pad - 8;
  const dayX = (d) => pad + timeW + d * dayW;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, width, height);

  // Título
  ctx.fillStyle = C.text;
  ctx.font = `600 18px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillText("Horário semanal", pad, pad + 18);
  const titleW = ctx.measureText("Horário semanal").width;
  ctx.fillStyle = C.muted;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(formatWeekRange(weekStart), pad + titleW + 12, pad + 18);

  // Fundo da grade (cantos arredondados)
  ctx.save();
  roundRectPath(ctx, pad, gridTop, gridW, gridBottom - gridTop, 10);
  ctx.clip();

  ctx.fillStyle = C.surface;
  ctx.fillRect(pad, gridTop, gridW, headH);

  // Coluna de hoje
  days.forEach((day, d) => {
    if (!day.isToday) return;
    ctx.fillStyle = C.today;
    slots.forEach((_, s) => ctx.fillRect(dayX(d), slotY[s], dayW, rowH));
  });

  // Linhas
  ctx.fillStyle = C.border;
  ctx.fillRect(pad, gridTop + headH - 1, gridW, 1);
  ctx.fillStyle = C.grid;
  days.forEach((_, d) => ctx.fillRect(dayX(d), gridTop, 1, headH - 1));
  slots.forEach((_, s) => {
    days.forEach((_, d) => ctx.fillRect(dayX(d), slotY[s], 1, rowH));
    ctx.fillRect(pad, slotY[s] + rowH - 1, gridW, 1);
  });

  // Turnos
  shiftRows.forEach((row) => {
    if (!row.first) {
      ctx.fillStyle = C.border;
      ctx.fillRect(pad, row.y, gridW, 1);
    }
    ctx.fillStyle = C.grid;
    ctx.fillRect(pad, row.y + shiftH - 1, gridW, 1);
    ctx.fillStyle = C.muted;
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = "left";
    ctx.fillText((SHIFT_NAMES[row.shift] || row.shift).toUpperCase(), pad + 10, row.y + 17);
  });

  ctx.restore();

  // Borda da grade
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1;
  roundRectPath(ctx, pad + 0.5, gridTop + 0.5, gridW - 1, gridBottom - gridTop - 1, 10);
  ctx.stroke();

  // Cabeçalho dos dias
  ctx.textAlign = "center";
  days.forEach((day, d) => {
    const cx = dayX(d) + dayW / 2;
    ctx.fillStyle = day.isToday ? C.todayText : C.text;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(day.name, cx, gridTop + 20);
    ctx.fillStyle = day.isToday ? C.todayText : C.muted;
    ctx.font = `${day.isToday ? 600 : 400} 11px ${FONT}`;
    ctx.fillText(day.label, cx, gridTop + 35);
  });

  // Coluna dos horários
  ctx.textAlign = "left";
  slots.forEach((slot, s) => {
    ctx.fillStyle = C.text;
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(slot.key, pad + 10, slotY[s] + 21);
    ctx.fillStyle = C.muted;
    ctx.font = `11px ${FONT}`;
    ctx.fillText(`${slot.start} – ${slot.end}`, pad + 10, slotY[s] + 36);
  });

  // Aulas
  days.forEach((_, d) => {
    slots.forEach((_, s) => {
      const cell = cells[d][s];
      if (!cell || !cell.entries.length) return;

      const x = dayX(d) + 4;
      const w = dayW - 7;
      const top = slotY[s] + 3;
      const totalH = slotY[s + cell.span - 1] + rowH - slotY[s] - 7;
      const gap = 3;
      const n = cell.entries.length;
      const h = (totalH - gap * (n - 1)) / n;

      cell.entries.forEach((entry, i) => {
        const hue = scheduleState.hues[entry.class_name] ?? 212;
        const cy = top + i * (h + gap);

        ctx.save();
        roundRectPath(ctx, x, cy, w, h, 7);
        ctx.fillStyle = `hsl(${hue}, 75%, 93%)`;
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = `hsl(${hue}, 65%, 48%)`;
        ctx.fillRect(x, cy, 3, h);
        ctx.restore();

        const textX = x + 10;
        const maxW = w - 15;
        const showLocation = h >= 34 && entry.location;
        const mid = cy + h / 2;

        ctx.textAlign = "left";
        ctx.fillStyle = `hsl(${hue}, 50%, 26%)`;
        ctx.font = `700 12px ${FONT}`;
        ctx.fillText(
          fitText(ctx, entry.class_acronym || entry.class_name, maxW),
          textX,
          showLocation ? mid - 2 : mid + 4,
        );

        if (showLocation) {
          ctx.fillStyle = `hsl(${hue}, 30%, 38%)`;
          ctx.font = `11px ${FONT}`;
          ctx.fillText(fitText(ctx, entry.location, maxW), textX, mid + 12);
        }
      });
    });
  });

  // Legenda
  subjects.forEach((subject, i) => {
    const ly = legendTop + i * legendLineH;
    roundRectPath(ctx, pad, ly + 3, 10, 10, 3);
    ctx.fillStyle = `hsl(${subject.hue}, 65%, 48%)`;
    ctx.fill();

    const textX = pad + 18;
    const maxW = width - pad - textX;
    ctx.textAlign = "left";
    ctx.fillStyle = C.text;
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(subject.class_acronym, textX, ly + 12);
    const acronymW = ctx.measureText(subject.class_acronym + " ").width;
    ctx.font = `12px ${FONT}`;
    ctx.fillText(fitText(ctx, subject.class_name, maxW - acronymW), textX + acronymW, ly + 12);

    ctx.fillStyle = C.muted;
    ctx.font = `11px ${FONT}`;
    const meta = [subject.location, subject.codes].filter(Boolean).join(" · ");
    ctx.fillText(fitText(ctx, meta, maxW), textX, ly + 27);
  });

  const link = document.createElement("a");
  link.download = `Horário ${formatDayMonth(weekStart).replace("/", "-")}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

// ================= Inicialização =================

function removeTimeTable() {
  document.getElementById("schedule-wrapper")?.remove();
  scheduleState.ui = null;
}

function init() {
  // Checa as preferências
  browserAPI.storage.local.get(["showTimeTable", "darkMode"], (result) => {
    if (!result.showTimeTable) return;
    if (document.getElementById("schedule-wrapper")) return; // Já criado

    const classesRows = extractClassesRows();

    if (classesRows == null) {
      return; // Caso o usúario não esteja no portal principal
    }

    const allClasses = classesRows.map((tr) => extractClassInfo(tr));

    prepareSchedule(allClasses);
    scheduleState.dark = !!result.darkMode;
    createTimeTable();

    // Semana atual, ou a primeira com aula se o semestre ainda não começou
    const thisWeek = getMonday(new Date());
    showWeek(thisWeek < scheduleState.firstMonday ? scheduleState.firstMonday : thisWeek);
  });
}

// Listener para modificações das preferências
browserAPI.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;

  if (changes.darkMode) {
    setScheduleDarkMode(changes.darkMode.newValue);
  }

  if (changes.showTimeTable) {
    changes.showTimeTable.newValue ? init() : removeTimeTable();
  }
});

init();
