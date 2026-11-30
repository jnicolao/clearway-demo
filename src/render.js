// Turns a bundle into the HTML for each part of the page that depends on it.
// There is no DOM in here: the build calls this to write the first bundle
// into index.html, so the page is complete before any script runs, and the
// page calls it again whenever a new bundle arrives.

import { altText, commandLine, DOCUMENTS } from "./engine.js";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const escape = (value) =>
  String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const titleOf = (slug) => DOCUMENTS.find((entry) => entry.slug === slug).title;

/** The fields that carry a planted discrepancy: slug -> Map(field name -> discrepancy). */
export function flagsOf(bundle) {
  const flags = new Map();
  for (const discrepancy of bundle.discrepancies) {
    for (const [slug, names] of Object.entries(discrepancy.fields)) {
      if (!flags.has(slug)) flags.set(slug, new Map());
      for (const name of names) flags.get(slug).set(name, discrepancy);
    }
  }
  return flags;
}

function status(bundle, origin) {
  return origin === "browser"
    ? `Bundle ${bundle.name}, generated in ${bundle.seconds.toFixed(2)} s in this tab.`
    : `Bundle ${bundle.name}, generated when this site was built. ` +
        "Change a setting to generate one in your browser.";
}

function tabs(bundle, flags, active) {
  return DOCUMENTS.map(({ slug, title }) => {
    const selected = slug === active;
    const flagged = flags.get(slug)?.size;
    let badge = "";
    if (!bundle.documents.some((page) => page.slug === slug)) {
      badge = ' <span class="absent">missing</span>';
    } else if (flagged) {
      badge = ` <span class="count">${flagged}<span class="sr-only"> planted</span></span>`;
    }
    return (
      `<button type="button" role="tab" id="tab-${slug}" data-slug="${slug}" ` +
      `aria-controls="sheet" aria-selected="${selected}" tabindex="${selected ? 0 : -1}">` +
      `${escape(title)}${badge}</button>`
    );
  }).join("");
}

function sheet(bundle, flags, page, active) {
  if (!page) {
    return (
      `<p class="missing"><strong>${escape(titleOf(active))} is missing from this bundle</strong>` +
      "The generator left it out on purpose and recorded that as a discrepancy.</p>"
    );
  }
  const marked = flags.get(page.slug);
  const boxes = page.fields
    .map((field) => {
      const points = field.quad.map(([x, y]) => `${x},${y}`).join(" ");
      const kind = marked?.has(field.name) ? "field flagged" : "field";
      return `<polygon class="${kind}" data-name="${escape(field.name)}" points="${points}"/>`;
    })
    .join("");
  return (
    '<div class="page">' +
    `<img src="${escape(page.url)}" width="${page.width}" height="${page.height}" ` +
    `alt="${escape(altText(page.slug, bundle))}" fetchpriority="high" />` +
    `<svg class="overlay" viewBox="0 0 ${page.width} ${page.height}" aria-hidden="true" ` +
    `focusable="false">${boxes}</svg>` +
    '<div class="tip" hidden></div>' +
    "</div>"
  );
}

function fields(flags, page) {
  if (!page) return "";
  const marked = flags.get(page.slug);
  const rows = page.fields
    .map((field) => {
      const name = escape(field.name);
      const planted = marked?.has(field.name) ? '<span class="planted">planted</span>' : "";
      return (
        `<tr><th scope="row"><button type="button" class="link" data-field="${name}">${name}` +
        `</button>${planted}</th><td>${escape(field.value)}</td></tr>`
      );
    })
    .join("");
  return (
    `<summary>All ${page.fields.length} fields on this page</summary>` +
    '<div class="table-scroll"><table><thead><tr><th scope="col">Field</th>' +
    `<th scope="col">Value on the page</th></tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

function discrepancies(bundle) {
  if (bundle.discrepancies.length === 0) {
    return (
      '<li class="empty">None. This bundle is clean, and clean bundles are what let a ' +
      "false-positive rate be measured.</li>"
    );
  }
  return bundle.discrepancies
    .map((discrepancy) => {
      const type = capitalise(discrepancy.type.replaceAll("_", " ")).replace(/^Hs /, "HS ");
      const scope =
        discrepancy.scope === "cross_document" ? "across documents" : "within one document";
      const jumps = Object.entries(discrepancy.fields)
        .map(
          ([slug, names]) =>
            `<button type="button" class="link" data-slug="${slug}" ` +
            `data-field="${escape(names[0])}">Show on the ${titleOf(slug).toLowerCase()}</button>`,
        )
        .join("");
      return (
        '<li class="discrepancy">' +
        `<p class="kind"><span class="badge">${escape(type)}</span> ` +
        `<span class="scope">${scope}</span></p>` +
        `<p class="note">${escape(capitalise(discrepancy.note))}.</p>` +
        '<dl class="pair">' +
        `<div><dt>Stated</dt><dd>${escape(discrepancy.stated)}</dd></div>` +
        `<div><dt>Truth</dt><dd>${escape(discrepancy.truth)}</dd></div>` +
        `</dl>${jumps}</li>`
      );
    })
    .join("");
}

/** What a field's tooltip says. */
export function tip(field, discrepancy) {
  return (
    `<span class="name">${escape(field.name)}</span>` +
    `<span class="value">${escape(field.value || "(empty)")}</span>` +
    (discrepancy ? `<span class="truth">Planted. Truth: ${escape(discrepancy.truth)}</span>` : "")
  );
}

/**
 * The HTML for every part of the page that shows `bundle`, keyed by the id of
 * the element it belongs in.
 */
export function slots(bundle, active, origin) {
  const flags = flagsOf(bundle);
  const page = bundle.documents.find((entry) => entry.slug === active);
  const steps = bundle.documents[0]?.degradation ?? [];
  return {
    status: escape(status(bundle, origin)),
    tabs: tabs(bundle, flags, active),
    sheet: sheet(bundle, flags, page, active),
    fields: fields(flags, page),
    discrepancies: discrepancies(bundle),
    "damage-hint": steps.length
      ? "The same steps on every page, with a separate random draw for each. " +
        "Boxes are mapped through the same transform as the pixels."
      : "None. The pages are as drawn.",
    damage: steps.map((step) => `<li>${escape(`${step.name} ${step.severity}`)}</li>`).join(""),
    command: escape(commandLine(bundle.settings)),
    truth: escape(JSON.stringify(bundle.shipment, null, 2)),
  };
}
