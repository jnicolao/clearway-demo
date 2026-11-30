// The part of the page that talks to Python. It has no DOM in it, so the
// worker, the build and the tests all drive the generator through this file.

/** Documents in a bundle, in the order the generator writes them. */
export const DOCUMENTS = [
  { slug: "invoice", title: "Commercial invoice" },
  { slug: "packing_list", title: "Packing list" },
  { slug: "bill_of_lading", title: "Bill of lading" },
];

export const DEFAULTS = { seed: 92, defects: true, damage: 2, severity: 0.5 };

export const LIMITS = { seed: 999_999, damage: 4 };

/** Settings that are safe to hand to the command line, whatever came in. */
export function normalise(params = {}) {
  const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  return {
    seed: clamp(Math.trunc(number(params.seed, DEFAULTS.seed)), 0, LIMITS.seed),
    defects: params.defects === undefined ? DEFAULTS.defects : Boolean(params.defects),
    damage: clamp(Math.trunc(number(params.damage, DEFAULTS.damage)), 0, LIMITS.damage),
    severity: Math.round(clamp(number(params.severity, DEFAULTS.severity), 0, 1) * 10) / 10,
  };
}

/** The arguments for one bundle, exactly as they would be typed. */
export function cliArgs(params) {
  const { seed, defects, damage, severity } = normalise(params);
  const args = ["--seed", String(seed), "--count", "1", "--discrepancy-rate", defects ? "1" : "0"];
  if (damage > 0) args.push("--degrade", String(damage), "--severity", String(severity));
  return args;
}

/** The same call written out for a terminal, from a checkout of the repository. */
export function commandLine(params) {
  return `uv run python -m clearway.corpus.generate ${cliArgs(params).join(" ")} --out bundles/`;
}

/** Width and height from a PNG's header, without decoding the image. */
export function pngSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** What a page image shows, for people who cannot see it. */
export function altText(slug, bundle) {
  const { title } = DOCUMENTS.find((document) => document.slug === slug);
  return `${title} for shipment ${bundle.shipment.reference}, bundle ${bundle.name}`;
}

/**
 * Put Clearway's source and the bridge into a started Pyodide and return a
 * function that generates one bundle.
 *
 * @param pyodide a loaded Pyodide with Pillow available
 * @param sources `{ files: { "clearway/...": text }, bridge: text }`, as written by the build
 */
export function createEngine(pyodide, sources) {
  const { FS } = pyodide;
  for (const [path, text] of Object.entries(sources.files)) {
    const target = `/app/${path}`;
    FS.mkdirTree(target.slice(0, target.lastIndexOf("/")));
    FS.writeFile(target, text);
  }
  FS.writeFile("/app/bridge.py", sources.bridge);
  pyodide.runPython('import sys\nif "/app" not in sys.path:\n    sys.path.insert(0, "/app")');
  const python = pyodide.pyimport("bridge");

  return function generate(params) {
    const settings = normalise(params);
    const run = JSON.parse(python.run(JSON.stringify(cliArgs(settings))));
    try {
      const [name] = FS.readdir(run.dir).filter((entry) => !entry.startsWith("."));
      const folder = `${run.dir}/${name}`;
      const text = (file) => FS.readFile(`${folder}/${file}`, { encoding: "utf8" });
      const present = new Set(FS.readdir(folder));
      const documents = DOCUMENTS.filter(({ slug }) => present.has(`${slug}.png`)).map(
        ({ slug }) => {
          const png = FS.readFile(`${folder}/${slug}.png`);
          return { slug, png, ...pngSize(png), ...JSON.parse(text(`${slug}.json`)) };
        },
      );
      return {
        name,
        settings,
        seconds: run.seconds,
        log: run.log.replaceAll(`${run.dir}/`, "").trim(),
        shipment: JSON.parse(text("shipment.json")),
        discrepancies: JSON.parse(text("discrepancies.json")).discrepancies,
        documents,
      };
    } finally {
      python.cleanup(run.dir);
    }
  };
}
