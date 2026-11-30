// The browser runtime must write what a native run writes: byte-identical
// label files in every case, and the same pixels on every page with one
// known exception, described below.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { cliArgs } from "../src/engine.js";
import { CASES } from "./cases.mjs";
import { startPython } from "./helpers.mjs";

const read = (name) => readFile(new URL(name, import.meta.url), "utf8");

// Pillow's native wheels encode JPEG with libjpeg-turbo; the Pyodide build
// uses IJG libjpeg 9. They agree on these pages until colour is involved, and
// the only colour is the stamp. A page that is stamped and then compressed
// therefore differs slightly around the stamp. Every step on its own, and
// every other order, is pixel-identical.
const stampedThenCompressed = (steps) =>
  steps.includes("stamp") && steps.indexOf("jpeg") > steps.indexOf("stamp");

test("Pyodide writes the same bundles as native Python", async () => {
  const fixtures = JSON.parse(await read("./fixtures/native.json"));
  assert.deepEqual(
    fixtures.cases.map((entry) => entry.settings),
    CASES,
    "fixtures are out of date: run tests/make-fixtures.mjs",
  );

  const { pyodide } = await startPython();
  pyodide.FS.writeFile("/app/hash_bundle.py", await read("./hash_bundle.py"));
  const hashAll = pyodide.pyimport("hash_bundle").hash_all;
  const actual = JSON.parse(hashAll(JSON.stringify(CASES.map(cliArgs))));

  let pixelChecked = 0;
  for (const [index, expected] of fixtures.cases.entries()) {
    const where = `bundle for ${JSON.stringify(expected.settings)}`;
    assert.deepEqual(actual[index].steps, expected.steps, where);
    assert.deepEqual(Object.keys(actual[index].files), Object.keys(expected.files), where);

    const comparePixels = !stampedThenCompressed(expected.steps);
    pixelChecked += comparePixels;
    for (const [file, hash] of Object.entries(expected.files)) {
      if (file.endsWith(".png") && !comparePixels) continue;
      assert.equal(actual[index].files[file], hash, `${file} in ${where}`);
    }
  }
  assert.ok(pixelChecked >= CASES.length * 0.8, "the exception stays an exception");
});
