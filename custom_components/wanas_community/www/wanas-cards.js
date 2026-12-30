/*
 * Wanas dashboard cards, served by the integration itself (see frontend.py).
 *
 *   type: custom:wanas-card            unit overview: airflow diagram, readouts, modules
 *   type: custom:wanas-schedule-card   weekly schedule: five periods per day, as on the panel
 *
 * Both find their entities through the entity registry (platform "wanas_community" plus the
 * entity's translation key), so renamed entity ids keep working. Optional config:
 *   device_id: <id>     pick one unit when more than one is set up
 *   compact: true       (wanas-card) a single-row tile instead of the full card
 *
 * The DOM is built once and only values are patched afterwards: Home Assistant hands
 * the card a new `hass` on every state change in the house, and rebuilding would
 * restart the airflow animation each time.
 */

const VERSION = "4.4.1";
// Escapes a value for an innerHTML template: config strings, entity states and error text
// must never be read as markup.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ROMAN = ["0", "I", "II", "III"];
const DAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const TEXT = {
  pl: {
    overview: "Przegląd", moduleFunctions: "Moduły i funkcje", efficiency: "Sprawność odzysku",
    outsideHeading: "Na zewnątrz", houseHeading: "W domu", scheduleWork: "Praca według harmonogramu",
    unit: "Rekuperator", schedule: "Harmonogram", outside: "na zewnątrz", house: "dom",
    homeSupply: "Nawiew do domu", before: "Przed nawilżaczem", after: "Za nawilżaczem", extraProbe: "temp. dodatkowa", intake: "czerpnia", exhaust: "wyrzutnia", supply: "nawiew", extract: "wywiew", core: "wymiennik",
    gear: "Bieg", flow: "Przepływ", filter: "Filtr", days: "dni", toReplace: "do wymiany",
    replaceNow: "wymień filtr", program: "program", input3: "wejście III", input1: "wejście I",
    forced: (g, p) => `Bieg ${g} wymusza wejście cyfrowe rekuperatora. Program na teraz: bieg ${p}.`,
    modules: "Moduły", timed: "Funkcje czasowe", now: "Teraz w harmonogramie", period: "przedział",
    clockOk: "zegar sterownika zgodny", clockOff: (m) => `zegar sterownika ${m > 0 ? "+" : ""}${m} min`,
    setClock: "ustaw zegar", recovery: "odzysk", bypass: "bypass", cooling: "chłód",
    today: (v) => `dziś ${v}kWh`, notRecovering: "nie liczy się", recoveryTile: "Odzysk",
    names: { bypass: "Bypass", gwc: "GWC", heater: "Nagrzewnica", cooler: "Chłodnica", humidifier: "Nawilżacz",
      fireplace_switch: "Kominek", party_switch: "Impreza", vacation_switch: "Urlop" },
    dayShort: ["pon", "wt", "śr", "czw", "pt", "sob", "nie"],
    dayLong: ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"],
    from: "od", to: "do", speed: "bieg", temp: "temp.", applyAlso: "Zastosuj też do:", tempColorHelp: "Kolor = temperatura (IMGW) · wysokość = bieg",
    undo: "Cofnij zmiany", save: (n, d) => (n > 1 ? `Zapisz ${n} dni` : `Zapisz ${d}`),
    saved: (d) => `Zapisano: ${d}`, week: "Tydzień", reading: "Odczyt harmonogramu…",
    readFromUnit: "odczytaj z urządzenia", readFailed: "Nie udało się odczytać harmonogramu",
    errGrid: (p, t) => `Przedział ${p}: ${t} jest poza 00:15–23:45.`,
    errBefore: (p, t, q, u) => `Przedział ${p} nie może kończyć się o ${t}: przedział ${q} kończy się o ${u}.`,
    errAfter: (p, t, q, u) => `Przedział ${p} nie może kończyć się o ${t}: przedział ${q} kończy się o ${u}.`,
    noDevice: "Nie znaleziono urządzenia Wanas.",
  },
  en: {
    overview: "Overview", moduleFunctions: "Modules & functions", efficiency: "Recovery efficiency",
    outsideHeading: "Outside", houseHeading: "At home", scheduleWork: "Scheduled operation",
    unit: "Ventilation", schedule: "Schedule", outside: "outside", house: "house",
    homeSupply: "Home supply", before: "Before humidifier", after: "After humidifier", extraProbe: "extra probe", intake: "intake", exhaust: "exhaust", supply: "supply", extract: "extract", core: "core",
    gear: "Speed", flow: "Airflow", filter: "Filter", days: "days", toReplace: "left",
    replaceNow: "replace filter", program: "schedule", input3: "input III", input1: "input I",
    forced: (g, p) => `Speed ${g} is forced by the unit's digital input. The schedule says speed ${p}.`,
    modules: "Modules", timed: "Timed functions", now: "Now in the schedule", period: "period",
    clockOk: "controller clock in sync", clockOff: (m) => `controller clock ${m > 0 ? "+" : ""}${m} min`,
    setClock: "set clock", recovery: "recovery", bypass: "bypass", cooling: "cooling",
    today: (v) => `today ${v}kWh`, notRecovering: "not counted", recoveryTile: "Recovery",
    names: { bypass: "Bypass", gwc: "Ground loop", heater: "Heater", cooler: "Cooler", humidifier: "Humidifier",
      fireplace_switch: "Fireplace", party_switch: "Party", vacation_switch: "Vacation" },
    dayShort: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    dayLong: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    from: "from", to: "until", speed: "speed", temp: "temp.", applyAlso: "Also apply to:", tempColorHelp: "Colour = temperature (IMGW) · height = speed",
    undo: "Undo", save: (n, d) => (n > 1 ? `Save ${n} days` : `Save ${d}`),
    saved: (d) => `Saved: ${d}`, week: "Week", reading: "Reading the schedule…",
    readFromUnit: "read from unit", readFailed: "Could not read the schedule",
    errGrid: (p, t) => `Period ${p}: ${t} is outside 00:15–23:45.`,
    errBefore: (p, t, q, u) => `Period ${p} cannot end at ${t}: period ${q} ends at ${u}.`,
    errAfter: (p, t, q, u) => `Period ${p} cannot end at ${t}: period ${q} ends at ${u}.`,
    noDevice: "No Wanas device found.",
  },
};

const TIMED = [
  ["fireplace_switch", "fireplace", "s", 180],
  ["party_switch", "party", "min", 720],
  ["vacation_switch", "vacation", "d", 30],
];
const MODULES = ["bypass", "gwc", "heater", "cooler", "humidifier"];
const READOUTS = ["speed", "airflow", "recovery", "filter"];
const ANIMATION_FPS = 10;

// Every option the editors offer, with its default. Only values that differ are saved.
const CARD_DEFAULTS = {
  title: "", hide_title: false, compact: false,
  show_diagram: true, show_readouts: true, show_modules: true, show_timed: true, show_now: true, show_clock: true,
  readouts: READOUTS, modules: MODULES, timed: TIMED.map((x) => x[0]),
  filter_warning_days: 7, animate: true,
};
const SCHEDULE_DEFAULTS = {
  title: "", hide_title: false, read_only: false,
  show_timeline: true, show_table: true, show_week: true, show_reload: true, start_day: "today",
};
const opt = (config, defaults, key) => (config && config[key] !== undefined ? config[key] : defaults[key]);
// Stand-in for elements a configuration left out, so updates need no null checks.
const NOWHERE = () => document.createElement("span");

// The same IMGW map palette as in PlumBox, sampled every 5 °C from −40 to 45 °C.
const IMGW_TEMPERATURE_COLORS = [
    [240, 240, 240], [98, 98, 98], [72, 34, 43],
    [112, 50, 70], [70, 20, 83], [57, 60, 145],
    [129, 112, 221], [231, 161, 234], [158, 162, 155],
    [56, 133, 66], [108, 174, 84], [181, 214, 120],
    [255, 241, 141], [255, 174, 56], [237, 74, 23],
    [157, 25, 38], [244, 175, 234], [250, 246, 250]
  ];
function temperatureColor(temperature) {
  if (!Number.isFinite(temperature)) return "var(--wc-soft)";
  const last = IMGW_TEMPERATURE_COLORS.length - 1;
  const position = Math.max(0, Math.min(last, (temperature + 40) / 5));
  const index = Math.floor(position);
  const low = IMGW_TEMPERATURE_COLORS[index];
  const high = IMGW_TEMPERATURE_COLORS[Math.min(index + 1, last)];
  const color = low.map((channel, i) => Math.round(channel + (high[i] - channel) * (position - index)));
  return `rgb(${color.join(",")})`;
}

const SHARED_CSS = `
  :host { --wc-font: Arial, Helvetica, sans-serif; font-family: var(--wc-font);
    --wc-accent: var(--primary-color, #5ca5ff); --wc-warn: var(--warning-color, #f0b429);
    --wc-ok: var(--success-color, #7fe1a8); --wc-soft: var(--secondary-text-color, #9aa);
    --wc-line: var(--divider-color, rgba(255,255,255,0.12)); --wc-track: rgba(127,127,127,0.12); }
  ha-card { padding: 16px 18px 18px; font-family: var(--wc-font); }
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .head h2 { margin: 0; font-size: 16px; font-weight: 600; font-variant: small-caps; letter-spacing: 0.06em; text-transform: lowercase; }
  .sub { font-family: var(--wc-font); font-size: 11px; color: var(--wc-soft); }
  .sub button { font: inherit; color: var(--wc-accent); background: none; border: 0; padding: 0 0 0 6px; cursor: pointer; }
  .mono { font-family: var(--wc-font); font-variant-numeric: tabular-nums; }
  .label { font-size: 12px; color: var(--wc-soft); margin: 14px 0 8px; }
  button:focus-visible { outline: 2px solid var(--wc-accent); outline-offset: 2px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { font: inherit; font-size: 13px; color: var(--wc-soft); background: transparent; border: 1px solid var(--wc-line);
    border-radius: 999px; padding: 5px 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
  .chip .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--wc-line); }
  .chip.on { color: var(--primary-text-color); border-color: color-mix(in srgb, var(--wc-accent) 60%, transparent);
    background: color-mix(in srgb, var(--wc-accent) 14%, transparent); }
  .chip.on .dot { background: var(--wc-accent); }
  .chip .cd { font-family: var(--wc-font); font-size: 11px; color: var(--wc-soft); }
  .chip.on .cd { color: var(--wc-accent); }
  .empty { color: var(--wc-soft); font-size: 13px; padding: 8px 0; }
  /* Class rules such as .ov { display: flex } would otherwise win over the hidden attribute. */
  [hidden] { display: none !important; }
  @media (prefers-reduced-motion: reduce) { .dash, .fan { animation: none !important; } }
`;

function lang(hass) {
  const l = (hass && (hass.locale?.language || hass.language)) || "en";
  return l.startsWith("pl") ? TEXT.pl : TEXT.en;
}

// Home Assistant hands every card a new hass on each state change in the house, but the
// entity registry object only changes when the registry does. Scanning 6000+ entries cost
// about 1 ms per update on a real install, so the map is kept per registry object.
const _entityMaps = new WeakMap();

/** Map "domain:translation_key" -> entity_id for one Wanas device. */
function wanasEntities(hass, deviceId) {
  const registry = hass.entities || {};
  let byDevice = _entityMaps.get(registry);
  if (!byDevice) { byDevice = new Map(); _entityMaps.set(registry, byDevice); }
  const key = deviceId || "";
  if (!byDevice.has(key)) byDevice.set(key, scanEntities(registry, deviceId));
  return byDevice.get(key);
}

function scanEntities(registry, deviceId) {
  const all = Object.values(registry).filter((e) => e.platform === "wanas_community");
  const device = deviceId || all.find((e) => e.device_id)?.device_id;
  const map = {};
  for (const e of all) {
    if (e.device_id !== device || !e.translation_key) continue;
    map[`${e.entity_id.split(".")[0]}:${e.translation_key}`] = e.entity_id;
  }
  return { device, map };
}

function num(hass, entityId) {
  const s = entityId && hass.states[entityId];
  if (!s) return null;
  const v = parseFloat(s.state);
  return Number.isFinite(v) ? v : null;
}

function fmtTemp(v) {
  return v == null ? "—" : `${(Math.round(v * 10) / 10).toFixed(1).replace(".", ",")}°`;
}

const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fmtKw = (w) => (w / 1000).toFixed(2).replace(".", ",");
const toMin = (t) => { const [h, m] = String(t).split(":"); return +h * 60 + +m; };

/* ======================================================================== card 1 */

class WanasCard extends HTMLElement {
  static getStubConfig() { return {}; }

  static getConfigElement() {
    const el = document.createElement("wanas-card-editor");
    el.kind = "card";
    return el;
  }

  setConfig(config) {
    this._config = config || {};
    this._built = false;
    this._activeTab = "overview";
    this._scheduleCard = null;
    if (this.shadowRoot) this.shadowRoot.innerHTML = "";
  }

  getCardSize() { return this._config?.compact ? 1 : 6; }

  // Animations run only while the card is on screen and the tab is visible.
  connectedCallback() {
    this._visible = true;
    this._io = new IntersectionObserver((entries) => {
      this._visible = entries.some((e) => e.isIntersecting); this._playState();
    });
    this._io.observe(this);
    this._onVis = () => this._playState();
    document.addEventListener("visibilitychange", this._onVis);
  }

  disconnectedCallback() {
    clearInterval(this._timer); this._timer = null;
    this._io?.disconnect(); this._io = null;
    document.removeEventListener("visibilitychange", this._onVis);
  }

  // SVG dash offsets and rotations are not composited: a CSS animation repaints the whole
  // diagram 60 times a second for as long as the card exists (measured: 0.73 s of browser
  // work per 10 s, against 0.10 s with it stopped). A timer at ANIMATION_FPS moves the same
  // elements, and nothing at all runs while the card is off screen or the tab is hidden.
  _playState() {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const run = !still && this._visible !== false && !document.hidden && this._dur > 0 && (!this._activeTab || this._activeTab === "overview") && this.shadowRoot?.getElementById("dS");
    if (run && !this._timer) {
      this._timer = setInterval(() => this._frame(), 1000 / ANIMATION_FPS);
    } else if (!run && this._timer) {
      clearInterval(this._timer); this._timer = null;
    }
  }

  _frame() {
    const root = this.shadowRoot, dur = this._dur;
    if (!root || !dur) return;
    const t = performance.now() / 1000;
    const offset = -28 * ((t / dur) % 1);
    root.getElementById("dS")?.setAttribute("stroke-dashoffset", offset.toFixed(1));
    root.getElementById("dE")?.setAttribute("stroke-dashoffset", offset.toFixed(1));
    const angle = (360 * ((t / (dur * 0.6)) % 1)).toFixed(0);
    root.getElementById("f1")?.setAttribute("transform", `rotate(${angle})`);
    root.getElementById("f2")?.setAttribute("transform", `rotate(${angle})`);
  }

  // Height follows the content: modules and timed functions vary per unit.
  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const { map } = wanasEntities(hass, this._config?.device_id);
    this._e = map;
    if (this._built && !this._config.compact && !!this._id("sensor","monitor_evap_mat") !== !!this.shadowRoot.getElementById("tab-evap")) {
      this._built = false;
      this._activeTab = "overview";
      this._scheduleCard = null;
    }
    if (!this._built) this._build();
    this._update();
    if (this._scheduleCard) this._scheduleCard.hass = hass;
  }

  _id(domain, key) { return this._e[`${domain}:${key}`]; }

  _build() {
    const t = lang(this._hass);
    this._t = t;
    const root = this.shadowRoot;
    if (!this._id("sensor", "supply_airflow")) {
      root.innerHTML = `<style>${SHARED_CSS}</style><ha-card><div class="empty">${t.noDevice}</div></ha-card>`;
      this._built = false;
      return;
    }
    if (this._config.compact) {
      root.innerHTML = `<style>${SHARED_CSS}
        .tile { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: 14px; align-items: center; cursor: pointer; }
        .g { font-family: var(--wc-font); font-size: 26px; width: 52px; height: 52px; display: grid; place-items: center;
          border-radius: 50%; border: 1px solid color-mix(in srgb, var(--wc-accent) 55%, transparent); }
        .l1 { font-size: 15px; } .l2 { font-family: var(--wc-font); font-size: 12px; color: var(--wc-soft);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .r { text-align: right; font-family: var(--wc-font); font-size: 12px; color: var(--wc-soft); }
        .r b { display: block; font-size: 17px; font-weight: 500; color: var(--primary-text-color); }
        .r.warn b { color: var(--wc-warn); }
      </style>
      <ha-card><div class="tile" id="tile"><div class="g" id="g">–</div>
        <div style="min-width:0; display:grid; gap:2px"><span class="l1">${esc(this._config.title || t.unit)}</span><span class="l2" id="l2"></span></div>
        <div class="r" id="r"><b id="rf">–</b>${t.filter.toLowerCase()}</div></div></ha-card>`;
      root.getElementById("tile").onclick = () => this._moreInfo(this._id("sensor", "supply_airflow"));
      this._built = true;
      return;
    }
    const c = this._config, o = (k) => opt(c, CARD_DEFAULTS, k);
    const shown = new Set(o("readouts"));
    const tiles = {
      speed: `<div class="r" data-k="supply_fan_speed"><span class="k">${t.gear}</span><span class="v" id="gear"></span><span class="n" id="gearN"></span></div>`,
      airflow: `<div class="r" data-k="supply_airflow"><span class="k">${t.flow}</span><span class="v" id="flow"></span><span class="n" id="flowN"></span></div>`,
      recovery: `<div class="r" data-k="heat_recovery_power" id="rbox"><span class="k">${t.recoveryTile}</span><span class="v" id="rec"></span><span class="n" id="recN"></span></div>`,
      filter: `<div class="r" data-k="filter_replacement" id="fbox"><span class="k">${t.filter}</span><span class="v" id="filt"></span><span class="n" id="filtN"></span></div>`,
    };
    const readouts = READOUTS.filter((k) => shown.has(k)).map((k) => tiles[k]).join("");
    const title = o("hide_title") ? "" : `<h2>${esc(c.title || t.unit)}</h2>`;
    const pl = t === TEXT.pl;
    const humidTab = !!this._id("sensor", "monitor_evap_mat");
    const display = [
      ["power","Chłodzenie","Cooling"], ["rate","Odparowanie","Evaporation"],
      ["day","Odparowało dziś","Water today"], ["energy_day","Chłodzenie dziś","Cooling today"],
      ["month","Odparowało w miesiącu","Water this month"], ["year","Odparowało w roku","Water this year"],
      ["demand_day","Zapotrzebowanie dziś ≈","Demand today ≈"], ["valve_day","Otwarcie zaworu dziś ≈","Valve today ≈"],
      ["dry_minutes","Wysychanie ≈","Drying ≈"], ["runtime_day","Funkcja ON dziś","Enabled today"], ["off_minutes","Od zatrzymania","Since stop"]
    ];
    const hasFunctions = o("show_modules") || o("show_timed");
    const hasSchedule = o("show_now");
    root.innerHTML = `<style>${SHARED_CSS}
      ha-card { container-type: inline-size; padding: 22px; border-radius: var(--ha-card-border-radius, 24px);
        background: var(--wanas-card-background, var(--ha-card-background, var(--card-background-color)));
        color: var(--primary-text-color); }
      .head { align-items: center; } .head h2 { font-size: 18px; font-variant: normal; text-transform: none; letter-spacing: .035em; }
      .head .sub { font-size: 12px; } .head:empty { display:none; }
      #panel-evap .pad {display:flex;gap:12px;align-items:center;color:#46c3cf;background:#32bec015;border-radius:16px;padding:14px;cursor:pointer}
      #panel-evap strong {display:block;font-size:18px}
      #panel-evap .r {border:0;font:inherit;text-align:left;color:inherit;padding:12px}
      #panel-evap .v {font-size:clamp(16px,5cqw,22px);overflow-wrap:anywhere}
      #panel-evap .r:nth-child(2) {color:#41c6ba}
      #panel-evap .r:first-child {color:var(--wc-accent)}
      #panel-evap p {font-size:12px;color:var(--wc-soft);line-height:1.55}
      #evapTemps {display:grid;grid-template-columns:1fr 64px 1fr;align-items:center;margin:15px 0;text-align:center;font-size:13px}
      #evapTemps b {display:block;font-size:clamp(16px,5cqw,22px);margin-top:5px}
      #evapTemps span:first-child {color:#ffb454}
      #evapTemps span:last-child {color:#54dcca}
      .mediaPad {height:72px;position:relative;background:repeating-linear-gradient(115deg,#41c6ba33 0 3px,transparent 3px 7px),repeating-linear-gradient(65deg,#41c6ba26 0 3px,transparent 3px 7px);border:1px solid #50bdbb99;border-radius:10px;overflow:hidden}
      .mediaPad i {display:none;position:absolute;top:8px;left:45%;background:#61d9ff;width:7px;height:7px;border-radius:0 50% 50% 50%;transform:rotate(45deg)}
      #padRH .line {display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
      #padRH .track {height:5px;border-radius:4px;margin:3px 0 9px;background:linear-gradient(to right,var(--rh) var(--level),#899bad30 var(--level));position:relative}
      #padRH .track:after {content:"";position:absolute;left:var(--target);top:-3px;height:11px;width:2px;background:var(--primary-text-color);border-radius:1px}
      .mediaPad.drying i {display:block;opacity:var(--fade);transition:opacity 3s}
      .mediaPad.drying i:first-child {top:36px}
      .mediaPad.drying i:last-child {top:48px}
      @media(prefers-reduced-motion:reduce){.mediaPad.drying i {transition:none}}
      .mediaPad.running i {display:block;animation:drip 1.9s linear infinite}
      .mediaPad i:first-child {left:16%;animation-delay:-.65s}
      .mediaPad i:last-child {left:74%;animation-delay:-1.3s}
      @keyframes drip {0%{opacity:0}20%,75%{opacity:1}100%{opacity:0;transform:translateY(53px) rotate(45deg)}}
      .static .mediaPad i {animation:none}
      @media(prefers-reduced-motion:reduce){.mediaPad.running i {animation:none}}
      #projection {text-align:center;margin-top:12px;font-size:14px;color:var(--wc-soft)}
      #panel-evap .ro button.full {grid-column:1/-1}
      #panel-evap .pad {color:var(--pad-color,#8ca4bc)}
      .tabs { display:flex; gap:4px; flex-wrap:wrap; border-bottom:1px solid var(--wc-line); padding-bottom:10px; margin:18px 0; }
      .tabs button { font:inherit; font-size:13px; border:0; border-radius:10px; background:transparent; color:var(--wc-soft); padding:10px 12px; cursor:pointer; min-height:40px; }
      .tabs button[aria-selected="true"] { color:var(--wc-accent); background:color-mix(in srgb,var(--wc-accent) 13%,transparent); }
      :host { --wc-outdoor:var(--wanas-outdoor-color,#49c9eb); --wc-home:var(--wanas-home-color,#efa872); }
      .sides { display:flex; justify-content:space-between; font-size:11px; text-transform:uppercase; letter-spacing:.1em; color:var(--wc-soft); }
      .sides .outdoor-side { color:var(--wc-outdoor); }
      .sides .home-side { color:var(--wc-home); }
      .diagram { width:100%; height:auto; display:block; margin:10px 0 0; }
      .diagram text { font-family:var(--wc-font); fill:var(--primary-text-color); }
      .diagram .lbl { fill:var(--wc-soft); font-size:21px; }
      .diagram .outdoor-side { fill:var(--wc-outdoor); }
      .diagram .home-side { fill:var(--wc-home); }
      .diagram .t { font-size:40px; font-weight:500; cursor:pointer; font-variant-numeric:tabular-nums; }
      .duct { fill:none; stroke-width:9; stroke-linecap:round; stroke-linejoin:round; }
      .dash { fill:none; stroke-width:3; stroke-linecap:round; stroke-dasharray:2 12; stroke:var(--primary-text-color); opacity:.8; }
      .house { fill:none; stroke:#ffb638; stroke-width:4; stroke-linecap:round; stroke-linejoin:round; }
      .fan { transform-box:fill-box; transform-origin:center; }
      .extra { display:flex; justify-content:space-evenly; align-items:center; gap:6px; margin:9px 0 16px; color:var(--wc-soft); text-align:center; }
      .extra > div { flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; font-size:clamp(12px,3.55cqw,15px); }
      .extra > div + div { border-left:1px solid var(--wc-line); }
      .extra strong { color:var(--primary-text-color); font-weight:500; font-size:clamp(17px,5cqw,22px); }
      #tExtra { cursor:pointer; }
      .ro { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
      .r { display:grid; gap:5px; padding:15px; border-radius:16px; background:var(--wc-track); cursor:pointer; min-width:0; }
      .r .k { font-size:12px; color:var(--wc-soft); }
      .r .v { font-size:26px; font-weight:500; font-variant-numeric:tabular-nums; }
      .r .v small { font-size:13px; color:var(--wc-soft); margin-left:4px; }
      .r .n { font-size:12px; color:var(--wc-soft); overflow-wrap:anywhere; }
      .r.warn { background:color-mix(in srgb,var(--wc-warn) 16%,transparent); } .r.warn .v { color:var(--wc-warn); }
      .ov { display:flex; gap:10px; align-items:center; margin-top:12px; padding:10px; border-radius:12px; background:color-mix(in srgb,var(--wc-accent) 10%,transparent); font-size:13px; }
      .ov .tag { color:var(--wc-accent); font-size:11px; }
      .label { margin:22px 0 12px; font-size:13px; } .chips { gap:8px; }
      .chip { border-radius:11px; padding:10px 12px; min-height:40px; }
      .now { margin-top:22px; padding-top:16px; border-top:1px solid var(--wc-line); font-size:13px; }
      .now b { display:block; margin-top:6px; font-weight:500; color:var(--wc-soft); }
      .now button { font:inherit; color:var(--wc-accent); background:transparent; border:0; padding:10px 0 0; cursor:pointer; }
      .schedule-card { display:block; }
      @container(max-width:360px) { .head h2 {font-size:16px} .tabs button {padding:10px 8px;font-size:12px} .r {padding:12px} .r .v {font-size:23px} }
      @container(max-width:230px) { .ro {grid-template-columns:1fr} }
    </style>
    <ha-card class="${o("animate") ? "" : "static"}">
      <div class="head">${title}${o("show_clock") ? '<span class="sub" id="clock"></span>' : ""}</div>
      ${hasFunctions || hasSchedule || humidTab ? `<nav class="tabs" role="tablist" aria-label="${t.unit}">
        <button type="button" id="tab-overview" role="tab" aria-controls="panel-overview" aria-selected="true" data-tab="overview">${t.overview}</button>
        ${humidTab ? `<button type="button" id="tab-evap" role="tab" aria-controls="panel-evap" aria-selected="false" data-tab="evap">${pl ? "Nawilżacz" : "Humidifier"}</button>` : ""}
        ${hasFunctions ? `<button type="button" id="tab-functions" role="tab" aria-controls="panel-functions" aria-selected="false" data-tab="functions">${t.moduleFunctions}</button>` : ""}
        ${hasSchedule ? `<button type="button" id="tab-schedule" role="tab" aria-controls="panel-schedule" aria-selected="false" data-tab="schedule">${t.schedule}</button>` : ""}
      </nav>` : ""}
      <div id="panel-overview" ${hasFunctions || hasSchedule || humidTab ? 'role="tabpanel" aria-labelledby="tab-overview"' : ""}>
      ${o("show_diagram") ? `<div class="sides"><span class="outdoor-side">${t.outsideHeading}</span><span class="home-side">${t.houseHeading}</span></div>
      <svg class="diagram" viewBox="0 -6 640 306" role="img" aria-label="${t.unit}">
        <defs>
          <linearGradient id="gS" x1="0" x2="1"><stop id="gS0" offset="0"/><stop id="gS1" offset="1"/></linearGradient>
          <linearGradient id="gE" x1="1" x2="0"><stop id="gE0" offset="0"/><stop id="gE1" offset="1"/></linearGradient>
        </defs>
        <g class="house" aria-hidden="true">
          <path d="M213 69 L320 3 L427 69 M361 28 V7 H386 V44 M235 56 V76 M405 56 V76 M235 106 V194 M405 106 V194 M235 218 V240 Q235 247 242 247 H398 Q405 247 405 240 V218"/>
          <path d="M302 247 V214 H338 V247"/>
        </g>
        <path id="pS" class="duct" stroke="url(#gS)" d="M30 94 H235 L405 206 H610"/>
        <path id="dS" class="dash" d="M30 94 H235 L405 206 H610"/>
        <path id="pE" class="duct" stroke="url(#gE)" d="M610 94 H405 L235 206 H30"/>
        <path id="dE" class="dash" d="M610 94 H405 L235 206 H30"/>
        <path id="pB" class="duct" d="M235 94 C285 45 365 45 405 94 L415 206" stroke="var(--wc-accent)" stroke-dasharray="1 9" opacity="0"/>
        ${[150,490].map((x,i) => `<g transform="translate(${x} 94)">
          <circle r="26" fill="var(--card-background-color)" stroke="var(--wc-soft)" stroke-width="2"/>
          <g class="fan" id="f${i+1}" fill="var(--primary-text-color)">
            ${[0,90,180,270].map(angle => `<path transform="rotate(${angle})" d="M-3 -5 Q-11 -19 1 -20 C14 -21 14 -14 9 -12 Q4 -10 3 -5 Z"/>`).join("")}
            <circle r="3.5"/>
          </g>
        </g>`).join("")}
        <text class="t outdoor-side" id="tO" x="30" y="40" data-k="outdoor_temperature"></text><text id="labelO" class="lbl outdoor-side" x="30" y="68">${t.intake}</text>
        <text class="t home-side" id="tI" x="610" y="40" text-anchor="end" data-k="indoor_temperature"></text><text id="labelI" class="lbl home-side" x="610" y="68" text-anchor="end">${t.extract}</text>
        <text class="t outdoor-side" id="tX" x="30" y="254" data-k="exhaust_temperature"></text><text id="labelX" class="lbl outdoor-side" x="30" y="283">${t.exhaust}</text>
        <text class="t home-side" id="tS" x="610" y="254" text-anchor="end" data-k="supply_temperature"></text><text id="labelS" class="lbl home-side" x="610" y="283" text-anchor="end">${t.supply}</text>
      </svg><div class="extra">
        <div><span id="labelExtra">${t.extraProbe}</span><strong id="tExtra" data-k="current_temperature"></strong></div>
        <div><span id="effP">${t.efficiency}</span><strong id="eff"></strong></div>
      </div>` : ""}
      ${o("show_readouts") && readouts ? `<div class="ro">${readouts}</div>` : ""}
      <div class="ov" id="ov" hidden><span class="tag" id="ovTag"></span><span id="ovText"></span></div>
      ${hasSchedule ? '<div class="now" id="now" hidden></div>' : ""}
      </div>
      ${humidTab ? `<div id="panel-evap" role="tabpanel" aria-labelledby="tab-evap" hidden>
        <div class="pad" data-k="monitor_evap_mat">
          <ha-icon icon="mdi:water-outline"></ha-icon>
          <div><small>${pl ? "Mata · szacunek" : "Pad · estimate"}</small><strong id="evapStatus"></strong></div>
        </div>
        <div id="padRH" style="white-space:pre-line;font-size:13px;line-height:1.7;margin-top:10px"></div>
        <div id="evapTemps">
          <span>${pl?"Przed":"Before"}<b id="padBefore"></b></span>
          <div class="mediaPad" id="padGraphic" aria-hidden="true"><i></i><i></i><i></i></div>
          <span>${pl?"Za":"After"}<b id="padAfter"></b></span>
        </div>
        <div class="ro">${display.map(([key,pol,en])=>`<button type="button" class="r" data-k="monitor_evap_${key}"><span class="k">${pl?pol:en}</span><span class="v" id="evap-${key}">—</span></button>`).join("")}</div>
        <div id="projection"></div><p id="coverage" hidden></p>
        <p>${pl ? "Woda i chłodzenie są szacowane na podstawie przepływu i różnicy temperatur. Liczniki obejmują tylko czas pomiarów." : "Water and cooling estimates use airflow and temperature drop. Totals cover measured intervals only."}</p>
      </div>` : ""}
      ${hasFunctions ? `<div id="panel-functions" role="tabpanel" aria-labelledby="tab-functions" hidden>
        ${o("show_modules") ? `<div id="modsBox"><div class="label">${t.modules}</div><div class="chips" id="mods"></div></div>` : ""}
        ${o("show_timed") ? `<div id="timedBox"><div class="label">${t.timed}</div><div class="chips" id="timed"></div></div>` : ""}
      </div>` : ""}
      ${hasSchedule ? '<div id="panel-schedule" role="tabpanel" aria-labelledby="tab-schedule" hidden></div>' : ""}
    </ha-card>`;
    const tabs = [...root.querySelectorAll("[data-tab]")];
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => this._selectTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs.at(-1)
          : tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
        this._selectTab(next.dataset.tab); next.focus();
      });
    });
    for (const el of root.querySelectorAll("[data-k]")) {
      el.addEventListener("click", () => this._moreInfo(this._id("sensor", el.dataset.k)));
    }
    this._built = true;
    this._sig = "";
    if (humidTab && c.initial_tab === "evap") this._selectTab("evap");
    this._playState();
  }

  _selectTab(name) {
    const root = this.shadowRoot;
    if (!root?.getElementById(`tab-${name}`)) return;
    this._activeTab = name;
    for (const tab of root.querySelectorAll("[data-tab]")) {
      const active = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(active));
      root.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
    }
    if (name === "schedule" && !this._scheduleCard) {
      const card = document.createElement("wanas-schedule-card");
      const { device } = wanasEntities(this._hass, this._config.device_id);
      card.className = "schedule-card";
      card.setConfig({ device_id: device, hide_title: true });
      root.getElementById("panel-schedule").append(card);
      this._scheduleCard = card;
      card.hass = this._hass;
    }
    this._playState();
  }

  // Today's recovered energy from recorder statistics, at most every five minutes.
  async _fetchToday() {
    const id = this._id("sensor", "heat_recovery_energy");
    if (!id || this._todayBusy || Date.now() - (this._todayAt || 0) < 300000) return;
    this._todayBusy = true;
    try {
      const r = await this._hass.callWS({
        type: "recorder/statistic_during_period", statistic_id: id,
        calendar: { period: "day" }, types: ["change"],
      });
      this._today = typeof r?.change === "number" ? r.change : null;
      this._todayAt = Date.now();
      this._sig = "";
      this._update();
    } catch (e) {
      this._todayAt = Date.now();
    } finally {
      this._todayBusy = false;
    }
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  _signature() {
    // Only the card's own entities decide whether anything needs patching.
    const a = this._hass.states[this._id("sensor", "supply_temperature")]?.attributes;
    return [a?.combo_supply, a?.recovery_source, JSON.stringify(this._hass.states[this._id("sensor","monitor_evap_mat")]?.attributes)].join(":") + "|" + Object.values(this._e).map((id) => this._hass.states[id]?.state).join("|") + "|" + Math.floor(Date.now() / 60000);
  }

  _update() {
    if (!this._built) return;
    const sig = this._signature();
    if (sig === this._sig) return;
    this._sig = sig;
    const h = this._hass, t = this._t, root = this.shadowRoot, $ = (id) => root.getElementById(id) || NOWHERE();
    const o = (k) => opt(this._config, CARD_DEFAULTS, k);
    const s = (k) => num(h, this._id("sensor", k));
    const on = (domain, k) => h.states[this._id(domain, k)]?.state === "on";
    const out = s("outdoor_temperature"), exh = s("exhaust_temperature"), sup = s("supply_temperature"), ind = s("indoor_temperature");
    const attrs = h.states[this._id("sensor", "supply_temperature")]?.attributes;
    const combo = attrs?.combo_supply === true;
    const extra = s("current_temperature");
    if (root.getElementById("evapStatus")) {
      const pl = t === TEXT.pl;
      const mat = h.states[this._id("sensor","monitor_evap_mat")];
      const labels = pl ? {dry:"Prawdopodobnie sucha",wetting:"Zwilżanie",stable:"Stabilne nawilżanie",drying:"Możliwe wysychanie"} :
        {dry:"Likely dry",wetting:"Wetting",stable:"Stable humidification",drying:"Possibly drying"};
      $("evapStatus").textContent = labels[mat?.state] || (pl?"Brak pewności":"Uncertain");
      $("padBefore").textContent = fmtTemp(sup);
      $("padAfter").textContent = fmtTemp(extra);
      const a = mat?.attributes || {}, p = a.settings;
      const valid = mat && !["unknown","unavailable"].includes(mat.state);
      const running = valid && (p ? a.mode === "demand" : a.humidifier_on === true);
      const modes = pl ? {disabled:"Wyłączony",standby:"Gotowość",blocked:"Blokada łazienki",demand:"Zapotrzebowanie",unknown:"Brak danych"} :
        {disabled:"Disabled",standby:"Standby",blocked:"Bathroom lockout",demand:"Demand",unknown:"Missing data"};
      $("padRH").textContent = "";
      if (valid && p) {
        const names = pl ? ["Pokój","Łazienka 1","Łazienka 2"] : ["Room","Bathroom 1","Bathroom 2"];
        const rhBox = $("padRH");
        for (let i=0;i<=Math.min(2,p.bath_count);i++) {
          const value = Number(a.rh?.[i]), target = Number(i ? p.bath : p.room);
          const ok = value>0 && value<=100;
          const line=document.createElement("div"), reading=document.createElement("b"), bar=document.createElement("div");
          line.className="line";
          line.textContent=names[i];
          reading.textContent=(ok ? value.toLocaleString(pl?"pl-PL":"en-US",{maximumFractionDigits:1})+"%" : "—")+" / "+target+"%";
          line.appendChild(reading);
          bar.className="track";
          bar.style.setProperty("--level",(ok?value:0)+"%");
          bar.style.setProperty("--target",target+"%");
          bar.style.setProperty("--rh",i && value>target ? "#ff8669" : ["#54dcca","#ffb454","#61b7ff"][i]);
          rhBox.appendChild(line);
          rhBox.appendChild(bar);
        }
        const cycle=document.createElement("small");
        cycle.textContent=(pl?"Cykl zaworu ":"Valve cycle ")+p.opened+" s / "+p.closed+" s"+
          (a.heater_possible ? (pl?" · Możliwe dogrzewanie":" · Heating possible") : "");
        rhBox.appendChild(cycle);
        $("evapStatus").textContent = modes[a.mode] + (mat.state==="drying" ? " · "+labels.drying : "");
      }
      $("padGraphic").classList.toggle("running",!!running);
      if (valid && p && a.mode==="demand" && mat.state==="stable") $("evapStatus").textContent = labels.stable;
      const tint = {dry:"#a7bacc",wetting:"#59caff",stable:"#4cdaba",drying:"#ffb454"};
      $("panel-evap").style.setProperty("--pad-color",tint[mat?.state] || "#a7bacc");
      const fmt = (v,n) => v.toLocaleString(pl?"pl-PL":"en-US",{maximumFractionDigits:n});
      const water = v => v < 1 ? fmt(v*1000,0)+" ml" : fmt(v,2)+" l";
      const rate = s("monitor_evap_rate");
      $("projection").textContent = rate == null ? "" :
        (pl?"Przy stałym tempie · ":"At a constant rate · ")+water(rate*24)+" / 24 h";
      const off = s("monitor_evap_off_minutes"), dry = s("monitor_evap_dry_minutes");
      const showOff = !running && off != null && off !== dry;
      $("padGraphic").classList.toggle("drying",!!valid && mat.state==="drying");
      $("padGraphic").style.setProperty("--fade",String(Math.max(.12,1-(dry??0)/90)));
      const duration = sec => [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(x=>String(x).padStart(2,"0")).join(":");
      $("coverage").hidden = !valid || !Number.isFinite(a.demand_coverage_seconds_today);
      if (!$("coverage").hidden) $("coverage").textContent =
        (pl?"Zapotrzebowanie · czas obserwacji ":"Demand · observed ")+duration(a.demand_coverage_seconds_today)+
        (pl?" · bez danych od północy ":" · unobserved since midnight ")+duration(a.demand_unobserved_seconds_today);

      for (const tile of root.querySelectorAll("#panel-evap .ro button")) {
        const key = tile.dataset.k, value = s(key);
        const unit = h.states[this._id("sensor",key)]?.attributes?.unit_of_measurement || "";
        tile.hidden = (key === "monitor_evap_off_minutes" && !showOff) ||
          (key === "monitor_evap_dry_minutes" && value == null) ||
          (["monitor_evap_demand_day","monitor_evap_valve_day"].includes(key) && !p);
        tile.classList.toggle("full",(key === "monitor_evap_runtime_day" && dry == null && !showOff) || (key === "monitor_evap_off_minutes" && dry != null && showOff));
        let label = "—";
        if (value != null) {
          if (["monitor_evap_runtime_day","monitor_evap_demand_day","monitor_evap_valve_day"].includes(key)) {
            const sec = Math.round(value*3600);
            label = duration(sec);
          } else if (key === "monitor_evap_rate") label = fmt(value*1000,0)+" ml/h";
          else if (unit === "L") label = water(value);
          else label = fmt(value,unit==="kWh"?3:0)+" "+unit;
        }
        tile.querySelector(".v").textContent = label;
      }
    }
    const delivered = combo ? extra : sup;
    const gear = s("supply_fan_speed") ?? 0, flowS = s("supply_airflow"), flowE = s("exhaust_airflow"), filter = s("filter_replacement");
    const bypass = on("binary_sensor", "bypass_state") || on("switch", "bypass");
    // Recovery sensors when enabled; with the efficiency sensor disabled the ratio is computed here.
    const recId = this._id("sensor", "heat_recovery_power");
    const recState = recId ? h.states[recId] : null;
    const recW = recId ? num(h, recId) : null;
    const cooling = recState?.attributes?.mode === "cooling";
    const effS = this._id("sensor", "heat_recovery_efficiency");
    const eff = effS ? (num(h, effS) == null ? null : num(h, effS) / 100)
      : out != null && ind != null && sup != null && ind !== out ? (sup - out) / (ind - out) : null;
    const effTxt = bypass ? t.bypass : eff == null ? "—" : `${Math.round(Math.max(0, Math.min(1, eff)) * 100)}%`;
    const powTxt = recW == null ? "" : `${cooling ? t.cooling + " " : ""}${fmtKw(recW)} kW`;
    const cur = h.states[this._id("sensor", "current_period")];
    const progSpeed = cur?.attributes?.speed;
    const input3 = on("binary_sensor", "input_speed_3"), input1 = on("binary_sensor", "input_speed_1");
    const filterWarn = filter != null && filter <= o("filter_warning_days");

    if (this._config.compact) {
      $("g").textContent = ROMAN[gear] ?? gear;
      $("l2").textContent = `${flowS ?? "—"} m³/h · ${combo ? t.homeSupply : t.supply} ${fmtTemp(delivered)} · ${bypass ? t.bypass : `${t.recovery} ${effTxt}${powTxt ? ` · ${powTxt}` : ""}`}`;
      $("rf").textContent = filter == null ? "—" : `${filter} ${t.days}`;
      $("r").classList.toggle("warn", filterWarn);
      return;
    }

    for (const [reading, stop, value] of [["tO", "gS0", out], ["tX", "gE1", exh], ["tS", "gS1", delivered], ["tI", "gE0", ind]]) {
      const color = temperatureColor(value);
      $(reading).textContent = fmtTemp(value);
      const textColor = `color-mix(in srgb, ${color} 65%, var(--primary-text-color))`;
      $(reading).style.fill = textColor;
      $(`label${reading.slice(1)}`).style.fill = textColor;
      $(stop).setAttribute("stop-color", color);
    }
    $("tS").dataset.k = combo ? "current_temperature" : "supply_temperature";
    $("labelS").textContent = combo ? t.homeSupply : t.supply;
    $("labelS").style.fontSize = combo ? "18px" : "";
    $("tExtra").dataset.k = combo ? "supply_temperature" : "current_temperature";
    $("labelExtra").textContent = combo ? t.before : t.extraProbe;
    const secondary = combo ? sup : extra;
    $("tExtra").textContent = fmtTemp(secondary);
    const extraColor = `color-mix(in srgb, ${temperatureColor(secondary)} 65%, var(--primary-text-color))`;
    $("tExtra").style.color = extraColor;
    $("labelExtra").style.color = extraColor;
    $("eff").textContent = effTxt;
    const source = {factory: t.before, extra: t.after, external: "HA"}[attrs?.recovery_source];
    $("effP").textContent = combo && source ? t.efficiency + " · " + source : t.efficiency;
    const gain = recState?.attributes?.temperature_gain;
    $("rec").innerHTML = recW == null ? "—" : `${fmtKw(recW)}<small>kW</small>`;
    $("recN").textContent = recW == null ? (recId ? t.notRecovering : "")
      : (this._today != null ? t.today(this._today.toFixed(1).replace(".", ",")) : gain != null ? `${cooling ? "−" : "+"}${String(gain).replace(".", ",")} K` : "");
    if (!recId) $("rbox").hidden = true;
    this._fetchToday();
    let dur = [0, 3.2, 1.8, 0.9][gear] || 0;
    if (!o("animate")) dur = 0;
    for (const id of ["dS", "dE"]) $(id).style.opacity = gear ? 1 : 0;
    this._dur = dur;
    this._playState();
    $("pB").setAttribute("opacity", bypass ? 0.9 : 0);
    $("pS").style.opacity = bypass ? 0.45 : 1;

    $("gear").textContent = ROMAN[gear] ?? gear;
    const forced = (input3 && gear === 3) || (input1 && gear === 1);
    $("gearN").textContent = (forced ? `${input3 ? t.input3 : t.input1} · ` : "") + (progSpeed != null ? `${t.program}: ${ROMAN[progSpeed]}` : "");
    $("flow").innerHTML = `${esc(flowS ?? "—")}<small>m³/h</small>`;
    $("flowN").textContent = flowE != null ? `${t.extract} ${flowE}` : "";
    $("filt").innerHTML = `${esc(filter ?? "—")}<small>${t.days}</small>`;
    $("filtN").textContent = filterWarn ? t.replaceNow : t.toReplace;
    $("fbox").classList.toggle("warn", filterWarn);
    $("ov").hidden = !(forced && progSpeed != null && progSpeed !== gear);
    $("ovTag").textContent = input3 ? t.input3 : t.input1;
    $("ovText").textContent = t.forced(ROMAN[gear], ROMAN[progSpeed] ?? "–");

    // modules: only the ones this unit has (absent modules have no entity)
    const mods = $("mods"); mods.textContent = "";
    const wantMods = new Set(o("modules"));
    for (const k of MODULES) {
      const id = this._id("switch", k); if (!id || !wantMods.has(k)) continue;
      const b = document.createElement("button");
      b.className = "chip" + (h.states[id]?.state === "on" ? " on" : "");
      b.innerHTML = `<span class="dot"></span>${t.names[k]}`;
      const available = h.states[id] && !["unknown", "unavailable"].includes(h.states[id].state);
      b.disabled = !available;
      b.setAttribute("aria-pressed", String(h.states[id]?.state === "on"));
      b.onclick = () => h.callService("switch", "toggle", { entity_id: id });
      mods.append(b);
    }
    $("modsBox").hidden = !mods.childElementCount;
    const timed = $("timed"); timed.textContent = "";
    const wantTimed = new Set(o("timed"));
    for (const [k, counter, unit, max] of TIMED) {
      const id = this._id("switch", k); if (!id || !wantTimed.has(k)) continue;
      const active = h.states[id]?.state === "on";
      const left = num(h, this._id("number", counter));
      const shown = active && left != null ? (unit === "s" ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : `${left} ${unit === "d" ? t.days : unit}`)
        : `${max} ${unit === "d" ? t.days : unit}`;
      const b = document.createElement("button");
      b.className = "chip" + (active ? " on" : "");
      b.innerHTML = `<span class="dot"></span>${t.names[k]} <span class="cd">${esc(shown)}</span>`;
      b.disabled = !h.states[id] || ["unknown", "unavailable"].includes(h.states[id].state);
      b.setAttribute("aria-pressed", String(active));
      b.onclick = () => h.callService("switch", active ? "turn_off" : "turn_on", { entity_id: id });
      timed.append(b);
    }

    $("timedBox").hidden = !timed.childElementCount;
    const nowEl = $("now");
    if (cur && cur.state && !["unknown", "unavailable"].includes(cur.state)) {
      const a = cur.attributes;
      nowEl.hidden = false;
      nowEl.innerHTML = `${t.scheduleWork}<b>${t.period} ${esc(cur.state)} · ${esc(a.from)}–${esc(a.until)} · ${esc(ROMAN[a.speed] ?? a.speed)} · ${esc(a.temperature)}°</b>`;
      const open = document.createElement("button"); open.type = "button"; open.textContent = t.schedule;
      open.onclick = () => this._selectTab("schedule"); nowEl.append(open);
    } else nowEl.hidden = true;

    // controller clock: only worth a line when it drifts
    const clk = h.states[this._id("sensor", "controller_clock")];
    const clockEl = $("clock"); clockEl.textContent = "";
    if (clk && !["unknown", "unavailable"].includes(clk.state)) {
      const drift = Math.round((new Date(clk.state).getTime() - Date.now()) / 60000);
      if (Math.abs(drift) > 2) {
        clockEl.append(t.clockOff(drift));
        const btn = this._id("button", "sync_clock");
        if (btn) {
          const b = document.createElement("button"); b.textContent = t.setClock;
          b.onclick = () => h.callService("button", "press", { entity_id: btn });
          clockEl.append(b);
        }
      } else clockEl.textContent = t.clockOk;
    }
  }
}

/* ======================================================================== card 2 */

class WanasScheduleCard extends HTMLElement {
  static getStubConfig() { return {}; }

  static getConfigElement() {
    const el = document.createElement("wanas-card-editor");
    el.kind = "schedule";
    return el;
  }

  setConfig(config) {
    this._config = config || {};
    const start = opt(this._config, SCHEDULE_DEFAULTS, "start_day");
    const fixed = DAY_KEYS.indexOf(start);
    this._week = null; this._saved = null; this._day = fixed >= 0 ? fixed : (new Date().getDay() + 6) % 7;
    this._sel = 0; this._also = new Set(); this._msg = ""; this._toast = ""; this._loading = false;
    if (this.shadowRoot) this.shadowRoot.innerHTML = "";
  }

  getCardSize() { return 8; }

  getGridOptions() { return { columns: 12, rows: "auto", min_columns: 6 }; }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    this._t = lang(hass);
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const { device, map } = wanasEntities(hass, this._config?.device_id);
    this._device = device; this._e = map;
    if (first) this._load(false);
    // Only the "now" marker depends on time and the current-period sensor.
    const cur = hass.states[map["sensor:current_period"]]?.state;
    const minute = Math.floor(Date.now() / 60000);
    if (cur !== this._lastCur || minute !== this._lastMin) { this._lastCur = cur; this._lastMin = minute; this._render(); }
  }

  async _load(refresh) {
    if (!this._hass || this._loading) return;
    this._loading = true; this._render();
    try {
      const data = {};
      if (refresh) data.refresh = true;
      const entryId = this._entryId();
      if (entryId) data.config_entry_id = entryId;
      const res = await this._hass.callService("wanas_community", "get_schedule", data, undefined, false, true);
      const week = res?.response || {};
      this._saved = DAY_KEYS.map((k) => this._fromPeriods(week[k]?.periods));
      this._week = this._saved.map((d) => JSON.parse(JSON.stringify(d)));
      this._msg = "";
    } catch (err) {
      this._msg = `${this._t.readFailed}: ${err?.message || err}`;
    }
    this._loading = false; this._render();
  }

  _entryId() {
    const dev = this._device && this._hass.devices?.[this._device];
    return dev?.config_entries?.[0];
  }

  _fromPeriods(periods) {
    if (!periods || periods.length !== 5) return null;
    return {
      until: periods.slice(0, 4).map((p) => toMin(p.until)),
      speed: periods.map((p) => p.speed),
      temp: periods.map((p) => p.temperature),
    };
  }

  _bounds(d, i) { return [i === 0 ? 0 : d.until[i - 1], i === 4 ? 1440 : d.until[i]]; }
  _dirty(i) { return JSON.stringify(this._week?.[i]) !== JSON.stringify(this._saved?.[i]); }

  _render() {
    const t = this._t, root = this.shadowRoot;
    if (!root) return;
    const o = (k) => opt(this._config, SCHEDULE_DEFAULTS, k);
    const ro = o("read_only");
    if (!this._e["sensor:supply_airflow"] && !this._device) {
      root.innerHTML = `<style>${SHARED_CSS}</style><ha-card><div class="empty">${t.noDevice}</div></ha-card>`;
      return;
    }
    const today = (new Date().getDay() + 6) % 7;
    const d = this._week?.[this._day];
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

    let body;
    if (!this._week) {
      body = `<div class="empty">${this._loading ? t.reading : esc(this._msg || t.reading)}</div>`;
    } else if (!d) {
      body = `<div class="empty">${t.readFailed}</div>`;
    } else {
      const segs = [0, 1, 2, 3, 4].map((i) => {
        const [a, b] = this._bounds(d, i);
        const hgt = [8, 34, 64, 100][d.speed[i]] ?? 8;
        return `<div class="seg ${i === this._sel ? "sel" : ""}" data-sel="${i}" style="width:${(b - a) / 14.4}%"
          title="${t.period} ${i + 1}: ${hm(a)}–${hm(b)}, ${ROMAN[d.speed[i]]}, ${esc(d.temp[i])}°">
          <span class="tp" style="bottom:calc(${hgt}% + 3px)">${esc(d.temp[i])}°</span>
          <div class="bar" style="height:${hgt}%; background:${temperatureColor(d.temp[i])}"></div></div>`;
      }).join("");
      const rows = [0, 1, 2, 3, 4].map((i) => {
        const [a, b] = this._bounds(d, i);
        const until = i === 4 ? `<span class="tm fx">00:00</span>`
          : ro ? `<span class="tm">${hm(b)}</span>`
          : `<span class="step"><button data-a="u-" data-i="${i}">−</button><span class="tm">${hm(b)}</span><button data-a="u+" data-i="${i}">+</button></span>`;
        const speed = ro ? `<span class="tm">${ROMAN[d.speed[i]]}</span>`
          : `<span class="sg">${[0, 1, 2, 3].map((s) => `<button data-a="s" data-i="${i}" data-v="${s}" class="${d.speed[i] === s ? "on" : ""}">${ROMAN[s]}</button>`).join("")}</span>`;
        const temp = ro ? `<span class="tm">${esc(d.temp[i])}°</span>`
          : `<span class="step"><button data-a="t-" data-i="${i}" ${d.temp[i] <= 10 ? "disabled" : ""}>−</button><span class="tm">${esc(d.temp[i])}°</span><button data-a="t+" data-i="${i}" ${d.temp[i] >= 30 ? "disabled" : ""}>+</button></span>`;
        return `<tr class="${i === this._sel ? "sel" : ""}"><td class="n">${i + 1}</td><td class="c-from"><span class="tm ${i === 0 ? "fx" : ""}">${hm(a)}</span></td><td>${until}</td><td>${speed}</td><td>${temp}</td></tr>`;
      }).join("");
      const also = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== this._day)
        .map((i) => `<button class="mini ${this._also.has(i) ? "on" : ""}" data-also="${i}" title="${t.dayLong[i]}">${t.dayShort[i]}</button>`).join("");
      const week = this._week.map((wd, i) => {
        const parts = wd ? [0, 1, 2, 3, 4].map((p) => { const [a, b] = this._bounds(wd, p); return `<i title="${hm(a)}–${hm(b)} · ${ROMAN[wd.speed[p]]} · ${wd.temp[p]}°" style="width:${(b - a) / 14.4}%; background:${temperatureColor(wd.temp[p])}"></i>`; }).join("") : "";
        return `<div class="wk ${i === this._day ? "on" : ""}" data-day="${i}"><span>${t.dayShort[i]}</span><span class="ws">${parts}</span></div>`;
      }).join("");
      const changed = this._dirty(this._day) || this._also.size > 0;
      body = `
        ${o("show_timeline") ? `<div class="tl">
          <div class="bars">${segs}</div>
          ${this._day === today ? `<div class="nowm" style="left:${nowMin / 14.4}%"></div>` : ""}
          <div class="ax"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="left:100%">24</span></div>
        </div>` : ""}
        ${o("show_timeline") || o("show_week") ? `<div class="temp-key">${t.tempColorHelp}</div>` : ""}
        ${o("show_table") ? `<table><thead><tr><th></th><th class="c-from">${t.from}</th><th>${t.to}</th><th>${t.speed}</th><th>${t.temp}</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
        <div class="msg" role="status">${esc(this._msg)}</div>
        ${ro || !o("show_table") ? "" : `<div class="apply"><span>${t.applyAlso}</span>${also}</div>
        <div class="act"><button class="btn" id="undo" ${this._dirty(this._day) ? "" : "disabled"}>${t.undo}</button>
          <button class="btn pri" id="save" ${changed ? "" : "disabled"}>${t.save(this._also.size + 1, t.dayLong[this._day])}</button></div>
        <div class="toast">${esc(this._toast)}</div>`}
        ${o("show_week") ? `<div class="label">${t.week}</div><div class="week">${week}</div>` : ""}`;
    }

    const days = [0, 1, 2, 3, 4, 5, 6].map((i) =>
      `<button class="day ${i === this._day ? "on" : ""} ${this._week && this._dirty(i) ? "dirty" : ""}" data-day="${i}" title="${t.dayLong[i]}">${t.dayShort[i]}${i === today ? '<span class="td"></span>' : ""}</button>`).join("");

    root.innerHTML = `<style>${SHARED_CSS}
      .days { display: flex; gap: 4px; flex-wrap: wrap; margin: 10px 0 12px; }
      .day { font: inherit; font-size: 13px; color: var(--wc-soft); background: transparent; border: 1px solid transparent; border-radius: 10px;
        padding: 4px 9px; cursor: pointer; font-variant: small-caps; letter-spacing: 0.05em; }
      .day.on { color: var(--primary-text-color); border-color: var(--wc-line); background: var(--wc-track); }
      .day .td { display: inline-block; width: 5px; height: 5px; border-radius: 50%; background: var(--wc-ok); margin-left: 5px; vertical-align: middle; }
      .day.dirty::after { content: "•"; color: var(--wc-accent); margin-left: 3px; }
      .tl { position: relative; height: 108px; }
      .bars { position: absolute; inset: 20px 0 20px 0; display: flex; align-items: flex-end; border-bottom: 1px solid var(--wc-line); }
      .seg { position: relative; height: 100%; display: flex; align-items: flex-end; cursor: pointer; }
      .seg .bar { width: 100%; margin-inline: 1px; border-radius: 6px 6px 0 0; transition: height .25s; }
      .seg.sel .bar { box-shadow: 0 0 0 1px var(--primary-text-color) inset; }
      .seg .tp { position: absolute; left: 0; right: 0; text-align: center; font-family: var(--wc-font); font-size: 11px; color: var(--wc-soft); }
      .nowm { position: absolute; top: 12px; bottom: 18px; border-left: 1px dashed var(--wc-ok); pointer-events: none; }
      .ax { position: absolute; left: 0; right: 0; bottom: 0; height: 16px; font-family: var(--wc-font); font-size: 10px; color: var(--wc-soft); }
      .ax span { position: absolute; transform: translateX(-50%); } .ax span:first-child { transform: none; } .ax span:last-child { transform: translateX(-100%); }
      .temp-key { color: var(--wc-soft); font-size: 11px; margin: 2px 0 7px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th { text-align: left; font-weight: 400; font-size: 12px; color: var(--wc-soft); padding: 5px 3px; border-bottom: 1px solid var(--wc-line);
        font-variant: small-caps; letter-spacing: 0.05em; }
      td { padding: 6px 3px; border-bottom: 1px solid var(--wc-line); }
      tr.sel td { background: color-mix(in srgb, var(--wc-accent) 6%, transparent); }
      td.n { font-family: var(--wc-font); font-size: 12px; color: var(--wc-soft); width: 18px; }
      .tm { font-family: var(--wc-font); font-size: 14px; font-variant-numeric: tabular-nums; min-width: 46px; display: inline-block; text-align: center; }
      .tm.fx { color: var(--wc-soft); text-align: left; }
      .step { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
      .step button { font: inherit; font-family: var(--wc-font); width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--wc-line);
        background: transparent; color: var(--wc-soft); cursor: pointer; }
      .step button:disabled { opacity: .3; cursor: default; }
      .sg { display: inline-flex; border: 1px solid var(--wc-line); border-radius: 9px; overflow: hidden; }
      .sg button { font: inherit; font-family: var(--wc-font); font-size: 12px; color: var(--wc-soft); background: transparent; border: 0;
        padding: 4px 8px; min-width: 30px; cursor: pointer; }
      .sg button + button { border-left: 1px solid var(--wc-line); }
      .sg button.on { background: color-mix(in srgb, var(--wc-accent) 20%, transparent); color: var(--primary-text-color); }
      .msg { min-height: 18px; font-size: 12.5px; margin-top: 6px; color: var(--wc-warn); }
      .apply { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px; font-size: 12px; color: var(--wc-soft); }
      .mini { font: inherit; font-size: 12px; font-variant: small-caps; color: var(--wc-soft); background: transparent; border: 1px solid var(--wc-line);
        border-radius: 8px; padding: 2px 7px; cursor: pointer; }
      .mini.on { color: var(--primary-text-color); border-color: var(--wc-accent); background: color-mix(in srgb, var(--wc-accent) 14%, transparent); }
      .act { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; flex-wrap: wrap; }
      .btn { font: inherit; font-size: 13px; border-radius: 10px; padding: 6px 13px; cursor: pointer; border: 1px solid var(--wc-line);
        background: transparent; color: var(--wc-soft); }
      .btn.pri { background: var(--wc-accent); border-color: var(--wc-accent); color: var(--text-primary-color, #fff); font-weight: 600; }
      .btn:disabled { opacity: .4; cursor: default; }
      .toast { font-family: var(--wc-font); font-size: 12px; color: var(--wc-ok); min-height: 16px; text-align: right; margin-top: 4px; }
      .week { display: grid; gap: 4px; }
      .wk { display: grid; grid-template-columns: 30px minmax(0,1fr); gap: 8px; align-items: center; cursor: pointer; font-size: 11px;
        color: var(--wc-soft); font-variant: small-caps; }
      .wk.on { color: var(--primary-text-color); }
      .ws { display: flex; height: 10px; border-radius: 3px; overflow: hidden; background: var(--wc-track); }
      .ws i { display: block; height: 100%; border-right: 1px solid var(--ha-card-background, var(--card-background-color, #000)); }
      .scroll { overflow-x: auto; }
      ha-card { container-type: inline-size; }
      .head:empty { display: none; }
      @container (max-width: 520px) {
        .step button { width: 22px; height: 24px; } .tm { min-width: 40px; font-size: 13px; }
        .sg button { padding: 3px 5px; min-width: 22px; font-size: 11px; } td { padding: 5px 1px; }
        .day { padding: 3px 6px; }
      }
      /* "From" is always the previous row's "until", so it is the first thing to go. */
      @container (max-width: 400px) { .c-from { display: none; } }
    </style>
    <ha-card>
      <div class="head">${o("hide_title") ? "" : `<h2>${esc(this._config.title || t.schedule)}</h2>`}${o("show_reload") ? `<span class="sub"><button id="reload">${t.readFromUnit}</button></span>` : ""}</div>
      <div class="days">${days}</div>
      <div class="scroll">${body}</div>
    </ha-card>`;
    this._wire();
  }

  _wire() {
    const root = this.shadowRoot;
    root.getElementById("reload")?.addEventListener("click", () => this._load(true));
    for (const el of root.querySelectorAll("[data-day]")) {
      el.addEventListener("click", () => { this._day = +el.dataset.day; this._sel = 0; this._also.clear(); this._msg = ""; this._render(); });
    }
    for (const el of root.querySelectorAll("[data-sel]")) el.addEventListener("click", () => { this._sel = +el.dataset.sel; this._render(); });
    for (const el of root.querySelectorAll("[data-also]")) {
      el.addEventListener("click", () => { const i = +el.dataset.also; this._also.has(i) ? this._also.delete(i) : this._also.add(i); this._render(); });
    }
    for (const el of root.querySelectorAll("button[data-a]")) el.addEventListener("click", () => this._edit(el.dataset.a, +el.dataset.i, +el.dataset.v));
    root.getElementById("undo")?.addEventListener("click", () => {
      this._week[this._day] = JSON.parse(JSON.stringify(this._saved[this._day])); this._msg = ""; this._render();
    });
    root.getElementById("save")?.addEventListener("click", () => this._save());
  }

  _edit(action, i, v) {
    const d = this._week[this._day], t = this._t;
    this._sel = i; this._msg = "";
    if (action === "u-" || action === "u+") {
      const next = d.until[i] + (action === "u+" ? 15 : -15);
      const lo = i === 0 ? 0 : d.until[i - 1], hi = i === 3 ? 1440 : d.until[i + 1];
      if (next < 15 || next > 1425) this._msg = t.errGrid(i + 1, hm(next));
      else if (next <= lo) this._msg = t.errBefore(i + 1, hm(next), i, hm(lo));
      else if (next >= hi) this._msg = t.errAfter(i + 1, hm(next), i + 2, hm(hi));
      else d.until[i] = next;
    } else if (action === "s") d.speed[i] = v;
    else if (action === "t-") d.temp[i] = Math.max(10, d.temp[i] - 1);
    else if (action === "t+") d.temp[i] = Math.min(30, d.temp[i] + 1);
    this._render();
  }

  async _save() {
    const t = this._t, d = this._week[this._day];
    const targets = [this._day, ...[...this._also].sort((a, b) => a - b)];
    const data = {
      days: targets.map((i) => DAY_KEYS[i]),
      periods: [0, 1, 2, 3, 4].map((i) => (i < 4
        ? { until: hm(d.until[i]), speed: d.speed[i], temperature: d.temp[i] }
        : { speed: d.speed[i], temperature: d.temp[i] })),
    };
    const entryId = this._entryId();
    if (entryId) data.config_entry_id = entryId;
    try {
      await this._hass.callService("wanas_community", "set_schedule", data);
      for (const i of targets) { this._week[i] = JSON.parse(JSON.stringify(d)); this._saved[i] = JSON.parse(JSON.stringify(d)); }
      this._also.clear();
      this._toast = t.saved(targets.map((i) => t.dayLong[i]).join(", "));
      setTimeout(() => { this._toast = ""; this._render(); }, 4000);
    } catch (err) {
      this._msg = err?.message || String(err);
    }
    this._render();
  }
}

/* ======================================================================== editor */

const EDITOR_TEXT = {
  pl: {
    device_id: "Urządzenie", title: "Tytuł", hide_title: "Ukryj tytuł", compact: "Kompaktowy kafelek (jeden wiersz)",
    sections: "Sekcje", content: "Zawartość", behaviour: "Zachowanie",
    show_diagram: "Schemat przepływu", show_readouts: "Odczyty", show_modules: "Moduły", show_timed: "Funkcje czasowe",
    show_now: "Bieżący przedział harmonogramu", show_clock: "Zegar sterownika (gdy się rozjedzie)",
    readouts: "Pokazywane odczyty", modules: "Pokazywane moduły", timed: "Pokazywane funkcje czasowe",
    filter_warning_days: "Ostrzeżenie o filtrze od (dni)", animate: "Animacja przepływu",
    read_only: "Tylko podgląd (bez edycji)", show_timeline: "Oś doby", show_table: "Tabela przedziałów",
    show_week: "Przegląd tygodnia", show_reload: "Przycisk „odczytaj z urządzenia”", start_day: "Dzień pokazywany na start",
    today: "Dzisiaj", speed: "Bieg", airflow: "Przepływ", recovery: "Odzysk", filter: "Filtr",
    h_device: "Puste = pierwsze znalezione urządzenie Wanas.", h_title: "Puste = domyślny tytuł.",
    h_read_only: "Ukrywa przyciski zmiany godzin, biegów i temperatur oraz zapis.",
  },
  en: {
    device_id: "Device", title: "Title", hide_title: "Hide title", compact: "Compact tile (one row)",
    sections: "Sections", content: "Content", behaviour: "Behaviour",
    show_diagram: "Airflow diagram", show_readouts: "Readouts", show_modules: "Modules", show_timed: "Timed functions",
    show_now: "Current schedule period", show_clock: "Controller clock (when it drifts)",
    readouts: "Readouts to show", modules: "Modules to show", timed: "Timed functions to show",
    filter_warning_days: "Filter warning from (days)", animate: "Airflow animation",
    read_only: "View only (no editing)", show_timeline: "Day timeline", show_table: "Period table",
    show_week: "Week overview", show_reload: "\"Read from unit\" button", start_day: "Day shown first",
    today: "Today", speed: "Speed", airflow: "Airflow", recovery: "Recovery", filter: "Filter",
    h_device: "Empty = the first Wanas device found.", h_title: "Empty = default title.",
    h_read_only: "Hides the time, speed and temperature buttons and saving.",
  },
};

/** Visual editor for both cards; `kind` picks the option set. */
class WanasCardEditor extends HTMLElement {
  connectedCallback() { this.style.fontFamily = "Arial, Helvetica, sans-serif"; }

  setConfig(config) {
    this._config = { ...(config || {}) };
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._render();
    else if (this._form) this._form.hass = hass;
  }

  get _defaults() { return this.kind === "schedule" ? SCHEDULE_DEFAULTS : CARD_DEFAULTS; }

  _schema() {
    const e = (this._hass?.locale?.language || this._hass?.language || "en").startsWith("pl") ? EDITOR_TEXT.pl : EDITOR_TEXT.en;
    const t = lang(this._hass);
    const bool = (name) => ({ name, selector: { boolean: {} } });
    const head = [
      { name: "device_id", selector: { device: { integration: "wanas_community" } } },
      { type: "grid", name: "", flatten: true, schema: [{ name: "title", selector: { text: {} } }, bool("hide_title")] },
    ];
    if (this.kind === "schedule") {
      return [
        ...head,
        { type: "expandable", name: "", flatten: true, title: e.sections, icon: "mdi:view-dashboard-outline", expanded: true,
          schema: [bool("show_timeline"), bool("show_table"), bool("show_week"), bool("show_reload")] },
        { type: "expandable", name: "", flatten: true, title: e.behaviour, icon: "mdi:tune-variant", expanded: true,
          schema: [
            bool("read_only"),
            { name: "start_day", selector: { select: { mode: "dropdown", options: [
              { value: "today", label: e.today },
              ...DAY_KEYS.map((k, i) => ({ value: k, label: t.dayLong[i] })),
            ] } } },
          ] },
      ];
    }
    if (this._config.compact) return [...head, bool("compact")];
    const { map } = wanasEntities(this._hass, this._config.device_id);
    const present = (keys) => keys.filter((k) => map[`switch:${k}`]);
    return [
      ...head,
      bool("compact"),
      { type: "expandable", name: "", flatten: true, title: e.sections, icon: "mdi:view-dashboard-outline", expanded: true,
        schema: ["show_diagram", "show_readouts", "show_modules", "show_timed", "show_now", "show_clock"].map(bool) },
      { type: "expandable", name: "", flatten: true, title: e.content, icon: "mdi:format-list-checks",
        schema: [
          { name: "readouts", selector: { select: { multiple: true, mode: "list",
            options: READOUTS.map((k) => ({ value: k, label: e[k] })) } } },
          { name: "modules", selector: { select: { multiple: true, mode: "list",
            options: present(MODULES).map((k) => ({ value: k, label: t.names[k] })) } } },
          { name: "timed", selector: { select: { multiple: true, mode: "list",
            options: present(TIMED.map((x) => x[0])).map((k) => ({ value: k, label: t.names[k] })) } } },
        ] },
      { type: "expandable", name: "", flatten: true, title: e.behaviour, icon: "mdi:tune-variant",
        schema: [
          { name: "filter_warning_days", selector: { number: { min: 0, max: 90, mode: "box" } } },
          bool("animate"),
        ] },
    ];
  }

  _render() {
    if (!this._hass || !this._config) return;
    const e = (this._hass.locale?.language || this._hass.language || "en").startsWith("pl") ? EDITOR_TEXT.pl : EDITOR_TEXT.en;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => e[s.name] ?? s.name;
      this._form.computeHelper = (s) => e[`h_${s.name}`];
      this._form.addEventListener("value-changed", (ev) => this._changed(ev.detail.value));
      this.append(this._form);
    }
    this._form.hass = this._hass;
    this._form.data = { ...this._defaults, ...this._config };
    this._form.schema = this._schema();
  }

  _changed(value) {
    const defaults = this._defaults;
    const config = { type: this._config.type, ...value };
    for (const [key, def] of Object.entries(defaults)) {
      if (JSON.stringify(config[key]) === JSON.stringify(def)) delete config[key];
    }
    for (const key of ["device_id", "title"]) if (!config[key]) delete config[key];
    // Lists keep the order the card uses, whatever order they were ticked in.
    for (const [key, order] of [["readouts", READOUTS], ["modules", MODULES], ["timed", TIMED.map((x) => x[0])]]) {
      if (Array.isArray(config[key])) config[key] = order.filter((k) => config[key].includes(k));
    }
    const compactToggled = !!config.compact !== !!this._config.compact;
    this._config = config;
    if (compactToggled) this._render();
    else this._form.data = { ...defaults, ...config };
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }
}

// Home Assistant's app bundle replaces window.customElements with a scoped-registry
// polyfill, and this module (add_extra_js_url) loads in parallel with it. Defined before
// the swap, the cards land in the native registry the polyfill does not consult, and
// Lovelace shows "Configuration error" on some page loads. <home-assistant> is defined
// after the polyfill is in place, so wait for it and define on whatever registry is
// current then.
// Resolve the room sensors by device and translation key, including renamed entities.
class WanasHumidity extends HTMLElement {
  setConfig(config) { this.config = config; this.signature = null; }
  getGridOptions() { return {columns:12,rows:"auto"}; }
  set hass(h) {
    this.latest = h;
    const {map} = wanasEntities(h,this.config?.device_id);
    const pl = lang(h) === TEXT.pl;
    const series = [
      ["room_humidity",pl?"Pokój":"Room","#54dcca"],
      ["bathroom_1_humidity",pl?"Łazienka 1":"Bath 1","#ffb454"],
      ["bathroom_2_humidity",pl?"Łazienka 2":"Bath 2","#61b7ff"]
    ].map(([k,name,color])=>({entity:map["sensor:"+k],name,color})).filter(x=>x.entity);
    const sig = JSON.stringify(series);
    if (sig !== this.signature) {
      this.signature = sig;
      this.graph = null;
      this.replaceChildren();
      if (!series.length) {
        this.textContent = pl?"Brak czujników wilgotności WANAS":"No WANAS humidity sensors";
        return;
      }
      const registry = window.customElements;
      if (!registry.get("mini-graph-card")) {
        this.textContent = pl?"Wymagana karta mini-graph-card":"Requires mini-graph-card";
        if (!this.waiting) this.waiting = registry.whenDefined("mini-graph-card").then(()=>{
          this.signature = null;
          this.hass = this.latest;
        });
        return;
      }
      this.graph = document.createElement("mini-graph-card");
      this.graph.setConfig({type:"custom:mini-graph-card",name:pl?"Wilgotność · 24 h":"Humidity · 24 h",
        entities:series,hours_to_show:24,points_per_hour:6,decimals:1,height:135,line_width:3,
        show:{legend:true,labels:true,fill:false,state:false,points:false}});
      this.append(this.graph);
    }
    if (this.graph) this.graph.hass = h;
  }
}
function defineCards() {
  const registry = window.customElements;
  if (!registry.get("wanas-humidity")) registry.define("wanas-humidity", WanasHumidity);
  if (!registry.get("wanas-card")) registry.define("wanas-card", WanasCard);
  if (!registry.get("wanas-schedule-card")) registry.define("wanas-schedule-card", WanasScheduleCard);
  if (!registry.get("wanas-card-editor")) registry.define("wanas-card-editor", WanasCardEditor);
}
window.customElements.whenDefined("home-assistant").then(defineCards);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "wanas-card")) {
  window.customCards.push(
    { type: "wanas-card", name: "Wanas", description: "Heat recovery unit: airflow, temperatures, modules.", preview: true },
    { type: "wanas-schedule-card", name: "Wanas schedule", description: "Weekly schedule as five periods per day.", preview: true },
  );
}
console.info(`%c WANAS-CARDS %c ${VERSION} `, "background:#5ca5ff;color:#061224;font-weight:600", "background:#222;color:#ddd");


