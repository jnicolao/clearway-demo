# Clearway demo

Clearway's synthetic trade-document generator, running in the browser.

**Live: [clearway-demo-tau.vercel.app](https://clearway-demo-tau.vercel.app)**

[Clearway](https://github.com/JNicolao/clearway) generates bundles of commercial
invoices, packing lists and bills of lading that all describe one shipment, with a
measured box for every field, labelled disagreements between the documents, and scan
damage whose annotations follow the pixels. It is a Python command-line tool. This
site runs that tool, unmodified, in a browser tab.

## What the page does

- Pick a seed, whether discrepancies are planted, and how much scan damage to apply.
  A new bundle is generated in the tab, usually in well under a second.
- Each page is shown with every field's box drawn over it. Hover or tap a box to read
  the field. Planted discrepancies are marked in red and listed with what the document
  states and what is true.
- The command the page ran is shown, so the same bundle can be made from a checkout.
- Settings live in the address, so a bundle can be linked to: `?seed=7` is one with a
  missing bill of lading.

## How it works

- `vendor/clearway` is a git submodule pinned to commit `c07f122` of the archived
  repository. Nothing is copied or patched. The build reads the generator's source
  straight from it.
- The page loads [Pyodide](https://pyodide.org) (CPython compiled to WebAssembly) and
  Pillow in a web worker, writes the generator's source into Pyodide's in-memory file
  system, and calls `generate.main()` with the arguments a person would type
  ([src/bridge.py](src/bridge.py)). It then reads back the files that command wrote.
- One bundle is generated at build time by the same code and written into the HTML,
  so the page is complete before any script runs and nothing shifts as it loads. A
  test checks that it is still the bundle the generator makes.
- Everything is served from this site: no CDN, no analytics and no server-side code.
  The content security policy allows no inline or evaluated script, only WebAssembly.

## Is it really the same output?

Measured, not assumed. [tests/parity.test.mjs](tests/parity.test.mjs) generates 40
bundles in the browser runtime and compares them with a native run (Python 3.12 and
Pillow 12.3 on macOS):

- The label files (`shipment.json`, `discrepancies.json` and each page's fields) are
  byte-identical in all 40.
- The page images are pixel-identical in 38. The other two were stamped and then
  JPEG-compressed. Pillow's native wheels encode JPEG with libjpeg-turbo and the
  Pyodide build uses IJG libjpeg 9; the two differ slightly on colour, and the stamp
  is the only colour on a page. On a page I measured, the difference was at most 4
  levels out of 255 across 0.2% of the pixels, all around the stamp.
- Each of the nine damage steps on its own is pixel-identical, and so is every other
  combination I tested.

## Run it locally

```bash
git clone --recurse-submodules https://github.com/JNicolao/clearway-demo.git
cd clearway-demo
npm ci
npm run dev    # builds dist/ and serves it at http://localhost:4173 with the production headers
npm test       # builds, then runs the tests
```

Node 22 or newer. The build downloads one file, the Pillow wheel for Pyodide, and
checks it against the checksum in Pyodide's lock file.

To record the native fixtures again, point `PYTHON` at an interpreter that has Pillow:

```bash
PYTHON=/path/to/python node tests/make-fixtures.mjs
```

## Layout

```
src/              the page: index.html, styles.css, app.js, render.js, worker.js, engine.js, bridge.py
scripts/          build.mjs assembles dist/, serve.mjs serves it locally
tests/            engine, parity and site tests, with the native fixtures
vendor/clearway   the generator, as a submodule
```

## License

MIT. See [LICENSE](LICENSE).
