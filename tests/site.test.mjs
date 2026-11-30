// The page ships with one bundle already drawn. It has to be the bundle the
// generator makes for the default settings, not a picture that drifted.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULTS, pngSize } from "../src/engine.js";
import { slots } from "../src/render.js";
import { distFile, startPython } from "./helpers.mjs";

const root = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));

test("the bundle built into the page is what the generator makes now", async () => {
  const html = await distFile("index.html");
  assert.ok(!html.includes("{{"), "every placeholder was filled in");

  const shipped = JSON.parse(
    html.match(/<script type="application\/json" id="initial">(.*?)<\/script>/s)[1],
  );
  const { generate } = await startPython();
  const fresh = generate(DEFAULTS);

  assert.equal(shipped.name, fresh.name);
  assert.deepEqual(shipped.shipment, fresh.shipment);
  assert.deepEqual(shipped.discrepancies, fresh.discrepancies);
  for (const [index, page] of fresh.documents.entries()) {
    const built = shipped.documents[index];
    assert.deepEqual(built.fields, page.fields);
    const png = readFileSync(root(`dist${built.url}`));
    assert.ok(png.equals(Buffer.from(page.png)), `${page.slug}.png matches`);
    assert.deepEqual(pngSize(png), { width: built.width, height: built.height });
  }

  // What the page shows before any script runs is what the script would draw.
  const [first] = shipped.documents;
  for (const [name, part] of Object.entries(slots(shipped, first.slug, "build"))) {
    assert.ok(html.includes(part), `the ${name} part of the page is drawn from the bundle`);
  }
});

test("the runtime the page asks for is in the build", async () => {
  const { RUNTIME } = await import(root("dist/config.js"));
  for (const file of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip"]) {
    assert.ok(existsSync(root(`dist${RUNTIME}${file}`)), file);
  }
});

test("the content security policy allows no inline or evaluated script", () => {
  const { headers } = JSON.parse(readFileSync(root("vercel.json"), "utf8"));
  const policy = headers
    .flatMap((rule) => rule.headers)
    .find((header) => header.key === "Content-Security-Policy").value;
  assert.match(policy, /default-src 'none'/);
  assert.ok(!policy.includes("'unsafe-inline'"));
  assert.ok(!policy.includes("'unsafe-eval'"));
});
