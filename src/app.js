// The page's behaviour: settings, the Python worker, and what happens when a
// field or a tab is touched. The HTML for a bundle comes from render.js, and
// the first bundle is already in the page when this runs.

import { DEFAULTS, DOCUMENTS, LIMITS, normalise } from "./engine.js";
import { flagsOf, slots, tip } from "./render.js";

const byId = (id) => document.getElementById(id);

const el = {
  controls: byId("controls"),
  seed: byId("seed"),
  severity: byId("severity"),
  severityValue: byId("severity-value"),
  engine: byId("engine"),
  workspace: byId("workspace"),
  boxes: byId("boxes"),
  copy: byId("copy"),
};

// The parts of the page that show the bundle, by the name render.js gives them.
const PART_IDS = [
  "status",
  "tabs",
  "sheet",
  "fields",
  "discrepancies",
  "damage-hint",
  "damage",
  "command",
  "truth",
];
const parts = Object.fromEntries(PART_IDS.map((id) => [id, byId(id)]));

const state = {
  bundle: null, // the bundle on screen
  origin: "build", // where it was generated: "build" or "browser"
  flags: new Map(), // document slug -> Map(field name -> discrepancy)
  active: DOCUMENTS[0].slug, // the document being shown
  pinned: null, // a field kept highlighted on the active document
  engine: "idle", // idle, loading, ready or failed
  requested: 0, // id of the newest request; older answers are dropped
  urls: [], // object URLs owned by the bundle on screen
};

let worker;
let debounce;

const pageFor = (slug) => state.bundle.documents.find((entry) => entry.slug === slug);
const sameSettings = (a, b) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

/* Settings: the form, and the address bar so a bundle can be linked to */

function settingsFromUrl() {
  const query = new URLSearchParams(location.search);
  const read = (key) => (query.has(key) ? query.get(key) : undefined);
  return normalise({
    seed: read("seed"),
    defects: query.has("defects") ? query.get("defects") !== "0" : undefined,
    damage: read("damage"),
    severity: read("severity"),
  });
}

function writeUrl(settings) {
  const query = new URLSearchParams();
  if (settings.seed !== DEFAULTS.seed) query.set("seed", settings.seed);
  if (settings.defects !== DEFAULTS.defects) query.set("defects", settings.defects ? "1" : "0");
  if (settings.damage !== DEFAULTS.damage) query.set("damage", settings.damage);
  if (settings.damage > 0 && settings.severity !== DEFAULTS.severity) {
    query.set("severity", settings.severity);
  }
  const search = query.toString();
  history.replaceState(null, "", search ? `?${search}` : location.pathname);
}

function readControls() {
  const form = el.controls.elements;
  return normalise({
    seed: el.seed.value === "" ? undefined : el.seed.value,
    defects: form.defects.value === "1",
    damage: form.damage.value,
    severity: el.severity.value,
  });
}

function writeControls(settings) {
  const form = el.controls.elements;
  el.seed.value = settings.seed;
  form.defects.value = settings.defects ? "1" : "0";
  form.damage.value = String(settings.damage);
  el.severity.value = settings.severity;
  syncSeverity();
}

function syncSeverity() {
  el.severityValue.textContent = Number(el.severity.value).toFixed(1);
  el.severity.disabled = el.controls.elements.damage.value === "0";
}

/* The Python worker */

function setEngine(next, seconds) {
  state.engine = next;
  el.engine.dataset.state = next;
  el.engine.textContent = {
    idle: "Python not loaded yet",
    loading: "Loading Python",
    ready: seconds === undefined ? "Python ready" : `Python ready in ${seconds.toFixed(1)} s`,
    failed: "Python could not start",
  }[next];
}

function engineFailed() {
  setEngine("failed");
  el.workspace.classList.remove("is-stale");
  parts.status.textContent =
    "Python could not start in this browser, so new bundles cannot be generated here. " +
    `Bundle ${state.bundle.name} below was generated when this site was built.`;
}

function startEngine() {
  if (worker) return;
  setEngine("loading");
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.addEventListener("error", engineFailed);
  worker.addEventListener("message", ({ data }) => {
    if (data.type === "ready") setEngine("ready", data.seconds);
    else if (data.type === "failed") engineFailed();
    else if (data.id !== state.requested) return;
    else if (data.type === "bundle") show(data.bundle);
    else if (data.type === "error") {
      el.workspace.classList.remove("is-stale");
      parts.status.textContent = `That bundle could not be generated: ${data.message}`;
    }
  });
}

function request(settings) {
  writeUrl(settings);
  startEngine();
  if (state.engine === "failed") return;
  state.requested += 1;
  el.workspace.classList.add("is-stale");
  parts.status.textContent =
    state.engine === "ready"
      ? `Generating bundle ${settings.seed}-0000`
      : "Starting Python in your browser (about 7 MB, once)";
  worker.postMessage({ type: "generate", id: state.requested, params: settings });
}

function requestFromControls(delay = 0) {
  clearTimeout(debounce);
  debounce = setTimeout(() => request(readControls()), delay);
}

/* Showing a bundle */

function adopt(bundle, origin) {
  state.bundle = bundle;
  state.origin = origin;
  state.flags = flagsOf(bundle);
  state.pinned = null;
}

/** Redraw the named parts of the page, or all of them. */
function paint(names = PART_IDS) {
  const html = slots(state.bundle, state.active, state.origin);
  const focusedTab =
    parts.tabs.contains(document.activeElement) && document.activeElement.dataset.slug;
  for (const name of names) parts[name].innerHTML = html[name];
  parts.sheet.setAttribute("aria-labelledby", `tab-${state.active}`);
  parts.fields.hidden = !pageFor(state.active);
  if (focusedTab) byId(`tab-${focusedTab}`).focus();
}

/** Put a bundle the worker just generated on screen. */
function show(bundle) {
  const previous = state.urls;
  state.urls = bundle.documents.map((page) => {
    page.url = URL.createObjectURL(new Blob([page.png], { type: "image/png" }));
    delete page.png;
    return page.url;
  });
  adopt(bundle, "browser");
  paint();
  el.workspace.classList.remove("is-stale");
  for (const url of previous) URL.revokeObjectURL(url);
}

function activate(slug) {
  if (slug === state.active) return;
  state.active = slug;
  state.pinned = null;
  paint(["tabs", "sheet", "fields"]);
}

/* Field boxes: hover to read one, click to keep it highlighted */

const boxFor = (name) =>
  name && parts.sheet.querySelector(`.field[data-name="${CSS.escape(name)}"]`);

function hideTip() {
  const bubble = parts.sheet.querySelector(".tip");
  if (bubble) bubble.hidden = true;
}

function showTip(name) {
  const page = pageFor(state.active);
  const field = page?.fields.find((candidate) => candidate.name === name);
  const bubble = parts.sheet.querySelector(".tip");
  if (!field || !bubble) return hideTip();

  bubble.innerHTML = tip(field, state.flags.get(page.slug)?.get(name));
  bubble.hidden = false;

  // Above the box when there is room, below it otherwise, and never off the page.
  const frame = bubble.parentElement;
  const scale = frame.clientWidth / page.width;
  const [left, top, , bottom] = field.bbox.map((value) => value * scale);
  const x = Math.max(0, Math.min(left, frame.clientWidth - bubble.offsetWidth));
  const above = top - bubble.offsetHeight - 8;
  bubble.style.left = `${x}px`;
  bubble.style.top = `${above >= 0 ? above : bottom + 8}px`;
}

function pin(name, { reveal = false } = {}) {
  boxFor(state.pinned)?.classList.remove("pinned");
  state.pinned = name;
  const box = boxFor(name);
  if (!box) return hideTip();
  box.classList.add("pinned");
  showTip(name);
  if (reveal) box.scrollIntoView({ block: "center" });
}

/* Events */

el.controls.addEventListener("submit", (event) => event.preventDefault());

el.controls.addEventListener("input", (event) => {
  syncSeverity();
  requestFromControls(event.target.type === "radio" ? 0 : 250);
});

el.seed.addEventListener("change", () => {
  el.seed.value = readControls().seed;
});

function stepSeed(change) {
  const { seed } = readControls();
  el.seed.value = Math.min(LIMITS.seed, Math.max(0, seed + change));
  requestFromControls();
}

byId("seed-down").addEventListener("click", () => stepSeed(-1));
byId("seed-up").addEventListener("click", () => stepSeed(1));
byId("shuffle").addEventListener("click", () => {
  el.seed.value = Math.floor(Math.random() * 10_000);
  requestFromControls();
});

el.boxes.addEventListener("change", () => {
  parts.sheet.classList.toggle("boxes-off", !el.boxes.checked);
});

parts.tabs.addEventListener("click", (event) => {
  const tab = event.target.closest("[role=tab]");
  if (tab) activate(tab.dataset.slug);
});

parts.tabs.addEventListener("keydown", (event) => {
  const slugs = DOCUMENTS.map((entry) => entry.slug);
  const current = slugs.indexOf(state.active);
  const next = {
    ArrowRight: (current + 1) % slugs.length,
    ArrowLeft: (current - 1 + slugs.length) % slugs.length,
    Home: 0,
    End: slugs.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  activate(slugs[next]);
  byId(`tab-${slugs[next]}`).focus();
});

parts.sheet.addEventListener("pointerover", (event) => {
  const { name } = event.target.dataset;
  if (event.pointerType === "mouse" && name) showTip(name);
});

parts.sheet.addEventListener("pointerout", (event) => {
  if (event.pointerType !== "mouse") return;
  if (state.pinned) showTip(state.pinned);
  else hideTip();
});

parts.sheet.addEventListener("click", (event) => {
  const { name } = event.target.dataset;
  pin(name && name !== state.pinned ? name : null);
});

parts.fields.addEventListener("click", (event) => {
  const field = event.target.closest("button")?.dataset.field;
  if (field) pin(field, { reveal: true });
});

parts.discrepancies.addEventListener("click", (event) => {
  const jump = event.target.closest("button");
  if (!jump) return;
  activate(jump.dataset.slug);
  pin(jump.dataset.field, { reveal: true });
});

el.copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(parts.command.textContent);
    el.copy.textContent = "Copied";
  } catch {
    el.copy.textContent = "Copy failed";
  }
  setTimeout(() => (el.copy.textContent = "Copy"), 1600);
});

addEventListener("resize", () => {
  if (state.pinned) showTip(state.pinned);
});

/* Start: the first bundle is already drawn, so only take note of it */

adopt(JSON.parse(byId("initial").textContent), "build");
const wanted = settingsFromUrl();
writeControls(wanted);

if (!sameSettings(wanted, state.bundle.settings)) {
  request(wanted);
} else if (!navigator.connection?.saveData) {
  // Nobody has asked for anything yet: load Python once the page is idle.
  const warmUp = () =>
    "requestIdleCallback" in window
      ? requestIdleCallback(startEngine, { timeout: 3000 })
      : setTimeout(startEngine, 1200);
  if (document.readyState === "complete") warmUp();
  else addEventListener("load", warmUp, { once: true });
}
