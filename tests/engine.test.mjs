import assert from "node:assert/strict";
import { before, test } from "node:test";

import { cliArgs, commandLine, DEFAULTS, LIMITS, normalise, pngSize } from "../src/engine.js";
import { startPython } from "./helpers.mjs";

let generate;
before(async () => {
  ({ generate } = await startPython());
});

test("settings are clamped to what the command line accepts", () => {
  assert.deepEqual(normalise(), DEFAULTS);
  assert.deepEqual(normalise({ seed: "12.9", defects: 0, damage: "9", severity: "3" }), {
    seed: 12,
    defects: false,
    damage: LIMITS.damage,
    severity: 1,
  });
  assert.deepEqual(normalise({ seed: -5, damage: -1, severity: "not a number" }), {
    seed: 0,
    defects: true,
    damage: 0,
    severity: DEFAULTS.severity,
  });
});

test("settings become the arguments a person would type", () => {
  assert.deepEqual(cliArgs({ seed: 7, defects: false, damage: 0, severity: 0.9 }), [
    "--seed",
    "7",
    "--count",
    "1",
    "--discrepancy-rate",
    "0",
  ]);
  assert.equal(
    commandLine({ seed: 7, defects: true, damage: 3, severity: 0.6 }),
    "uv run python -m clearway.corpus.generate --seed 7 --count 1 --discrepancy-rate 1 " +
      "--degrade 3 --severity 0.6 --out bundles/",
  );
});

test("a bundle has its truth, its labels and a page for each document present", () => {
  const bundle = generate(DEFAULTS);
  assert.equal(bundle.name, `${DEFAULTS.seed}-0000`);
  assert.deepEqual(bundle.settings, DEFAULTS);
  assert.ok(bundle.shipment.invoice_no);
  assert.deepEqual(
    bundle.documents.map((page) => page.slug),
    ["invoice", "packing_list", "bill_of_lading"],
  );

  for (const page of bundle.documents) {
    assert.deepEqual(pngSize(page.png), { width: page.width, height: page.height });
    assert.equal(page.degradation.length, DEFAULTS.damage);
    for (const field of page.fields) {
      assert.equal(field.quad.length, 4, `${page.slug}.${field.name} has four corners`);
      for (const [x, y] of field.quad) {
        assert.ok(x >= -1 && x <= page.width + 1 && y >= -1 && y <= page.height + 1);
      }
    }
  }
});

test("every planted discrepancy points at fields that exist on the page", () => {
  for (const seed of [7, 23, 45, 92, 142]) {
    const bundle = generate({ ...DEFAULTS, seed });
    assert.ok(bundle.discrepancies.length > 0, `seed ${seed} has something planted`);
    for (const discrepancy of bundle.discrepancies) {
      for (const [slug, names] of Object.entries(discrepancy.fields)) {
        const page = bundle.documents.find((candidate) => candidate.slug === slug);
        const onPage = new Set(page.fields.map((field) => field.name));
        for (const name of names) assert.ok(onPage.has(name), `${seed}: ${slug}.${name}`);
      }
    }
  }
});

test("a document the generator left out has no page", () => {
  const bundle = generate({ seed: 7, defects: true, damage: 0 });
  assert.ok(bundle.discrepancies.some((discrepancy) => discrepancy.type === "missing_document"));
  assert.deepEqual(
    bundle.documents.map((page) => page.slug),
    ["invoice", "packing_list"],
  );
});

test("clean bundles carry no discrepancies and undamaged pages no steps", () => {
  const bundle = generate({ seed: 3, defects: false, damage: 0 });
  assert.deepEqual(bundle.discrepancies, []);
  assert.ok(bundle.documents.every((page) => page.degradation.length === 0));
});

test("the same settings give the same bytes", () => {
  const settings = { seed: 2026, defects: true, damage: 3, severity: 0.7 };
  const first = generate(settings);
  const second = generate(settings);
  assert.deepEqual(first.shipment, second.shipment);
  assert.deepEqual(first.discrepancies, second.discrepancies);
  for (const [index, page] of first.documents.entries()) {
    assert.deepEqual(page.fields, second.documents[index].fields);
    assert.ok(Buffer.from(page.png).equals(Buffer.from(second.documents[index].png)));
  }
});
