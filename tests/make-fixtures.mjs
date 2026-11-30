// Records what a native Python run writes for every case, so the test suite
// can hold the browser runtime to it.
//
//   PYTHON=/path/to/python node tests/make-fixtures.mjs
//
// The interpreter needs Pillow; Clearway's own environment has it
// (`uv sync` inside vendor/clearway, then use .venv/bin/python).

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { cliArgs } from "../src/engine.js";
import { CASES } from "./cases.mjs";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const output = execFileSync(process.env.PYTHON ?? "python3", [path("./hash_bundle.py")], {
  input: JSON.stringify(CASES.map(cliArgs)),
  env: { ...process.env, PYTHONPATH: path("../vendor/clearway/src") },
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

const { bundles, ...recordedWith } = JSON.parse(output);
const fixtures = {
  recordedWith,
  cases: CASES.map((settings, index) => ({ settings, ...bundles[index] })),
};
writeFileSync(path("./fixtures/native.json"), `${JSON.stringify(fixtures, null, 2)}\n`);
console.log(`${fixtures.cases.length} cases recorded with`, recordedWith);
