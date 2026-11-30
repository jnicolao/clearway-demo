// Runs Python off the main thread, so the page stays responsive while the
// runtime loads and while a bundle is being drawn.

import { RUNTIME } from "./config.js";
import { createEngine } from "./engine.js";

const started = performance.now();

async function fetched(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

async function boot() {
  const { loadPyodide } = await import(`${RUNTIME}pyodide.mjs`);
  const [pyodide, sources] = await Promise.all([
    loadPyodide({ indexURL: RUNTIME }),
    fetched("./clearway.json").then((response) => response.json()),
  ]);
  await pyodide.loadPackage("pillow", { messageCallback: () => {} });
  const generate = createEngine(pyodide, sources);
  postMessage({ type: "ready", seconds: (performance.now() - started) / 1000 });
  return generate;
}

const describe = (error) => String(error?.message ?? error);

const engine = boot();
engine.catch((error) => postMessage({ type: "failed", message: describe(error) }));

addEventListener("message", async ({ data }) => {
  if (data.type !== "generate") return;
  try {
    const generate = await engine;
    const bundle = generate(data.params);
    postMessage(
      { type: "bundle", id: data.id, bundle },
      bundle.documents.map((document) => document.png.buffer),
    );
  } catch (error) {
    postMessage({ type: "error", id: data.id, message: describe(error) });
  }
});
