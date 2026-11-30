// Starts Python from the files the build wrote to dist/, so the tests exercise
// exactly what a visitor's browser downloads.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { loadPyodide } from "pyodide";

import { createEngine } from "../src/engine.js";

const dist = new URL("../dist/", import.meta.url);

export const distFile = (name) => readFile(new URL(name, dist), "utf8");

export async function startPython() {
  const { RUNTIME } = await import(new URL("config.js", dist));
  const pyodide = await loadPyodide({ indexURL: fileURLToPath(new URL(`.${RUNTIME}`, dist)) });
  await pyodide.loadPackage("pillow", { messageCallback: () => {} });
  const sources = JSON.parse(await distFile("clearway.json"));
  return { pyodide, sources, generate: createEngine(pyodide, sources) };
}
