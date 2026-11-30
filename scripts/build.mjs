// Assembles dist/: the page, the Python runtime, Clearway's source, and one
// bundle generated here so the page has something real to show before the
// runtime has loaded in the visitor's browser.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { loadPyodide } from "pyodide";

import { createEngine, DEFAULTS } from "../src/engine.js";
import { slots } from "../src/render.js";

// The commit of github.com/JNicolao/clearway this site runs. The repository
// is archived, so this never moves; it is checked against the submodule below.
const CLEARWAY_COMMIT = "c07f1224d3c5888f14ee719e5f602880d6c6ac9b";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const cache = join(root, ".cache");
const clearway = join(root, "vendor/clearway");
const pyodidePackage = join(root, "node_modules/pyodide");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function checkSubmodule() {
  if (!existsSync(join(clearway, "src/clearway/corpus/generate.py"))) {
    throw new Error("vendor/clearway is empty. Run: git submodule update --init");
  }
  let head;
  try {
    head = execFileSync("git", ["-C", clearway, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return; // No git metadata here (an exported copy); the files are still what was checked in.
  }
  if (head !== CLEARWAY_COMMIT) {
    throw new Error(`vendor/clearway is at ${head}, expected ${CLEARWAY_COMMIT}`);
  }
}

/** Every text file the generator needs, keyed by its path inside the package. */
async function clearwaySources() {
  const base = join(clearway, "src");
  const files = {};
  const add = async (path) => {
    files[relative(base, path)] = await readFile(path, "utf8");
  };
  await add(join(base, "clearway/__init__.py"));
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__pycache__") await walk(path);
      } else if (/\.(py|json)$/.test(entry.name)) {
        await add(path);
      }
    }
  };
  await walk(join(base, "clearway/corpus"));
  const bridge = await readFile(join(root, "src/bridge.py"), "utf8");
  return { commit: CLEARWAY_COMMIT, files, bridge };
}

/** Copy the runtime and the Pillow wheel into a folder named for the version. */
async function copyRuntime() {
  const { version } = JSON.parse(await readFile(join(pyodidePackage, "package.json"), "utf8"));
  const target = join(dist, "pyodide", version);
  await mkdir(target, { recursive: true });
  for (const file of [
    "pyodide.mjs",
    "pyodide.asm.mjs",
    "pyodide.asm.wasm",
    "python_stdlib.zip",
    "pyodide-lock.json",
  ]) {
    await cp(join(pyodidePackage, file), join(target, file));
  }

  const lock = JSON.parse(await readFile(join(pyodidePackage, "pyodide-lock.json"), "utf8"));
  const { file_name: wheel, sha256: expected } = lock.packages.pillow;
  const cached = join(cache, wheel);
  if (!existsSync(cached) || sha256(await readFile(cached)) !== expected) {
    const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${wheel}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== expected) throw new Error(`${wheel} does not match its checksum`);
    await mkdir(cache, { recursive: true });
    await writeFile(cached, bytes);
  }
  await cp(cached, join(target, wheel));
  return { version, target };
}

/** Generate the default bundle with the runtime that was just copied. */
async function prebuild(runtime, sources) {
  const pyodide = await loadPyodide({ indexURL: `${runtime}/` });
  await pyodide.loadPackage("pillow", { messageCallback: () => {} });
  const bundle = createEngine(pyodide, sources)(DEFAULTS);

  const target = join(dist, "initial");
  await mkdir(target, { recursive: true });
  for (const document of bundle.documents) {
    await writeFile(join(target, `${document.slug}.png`), document.png);
    document.url = `/initial/${document.slug}.png`;
    delete document.png;
  }
  delete bundle.seconds; // How long the build machine took says nothing about the visitor's.
  return bundle;
}

/** Write the first bundle into the HTML, so the page is complete before any script runs. */
async function writePage(bundle) {
  const [first] = bundle.documents;
  const values = {
    ...slots(bundle, first.slug, "build"),
    active: first.slug,
    commit: CLEARWAY_COMMIT,
    "commit-short": CLEARWAY_COMMIT.slice(0, 7),
    data: JSON.stringify(bundle).replaceAll("<", "\\u003c"),
  };
  const template = await readFile(join(root, "src/index.html"), "utf8");
  const html = template.replace(/\{\{([a-z-]+)\}\}/g, (token, name) => {
    if (!(name in values))
      throw new Error(`index.html asks for ${token}, which the build does not have`);
    return values[name];
  });
  await writeFile(join(dist, "index.html"), html);
}

checkSubmodule();
await rm(dist, { recursive: true, force: true });
await mkdir(dist);
for (const file of ["app.js", "engine.js", "render.js", "worker.js", "styles.css", "favicon.svg"]) {
  await cp(join(root, "src", file), join(dist, file));
}

const { version, target: runtime } = await copyRuntime();
const sources = await clearwaySources();
await writeFile(join(dist, "clearway.json"), JSON.stringify(sources));
await writeFile(join(dist, "config.js"), `export const RUNTIME = "/pyodide/${version}/";\n`);
const bundle = await prebuild(runtime, sources);
await writePage(bundle);

console.log(
  `dist/ built: pyodide ${version}, clearway ${CLEARWAY_COMMIT.slice(0, 7)}, ` +
    `${Object.keys(sources.files).length} source files, first bundle ${bundle.name}`,
);
