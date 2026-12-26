// the optional sections of the export: company details, texts, translations, elastomer guide, materials,
// testimonials (docs/sheet-contract.md, "second part"). a section that is absent leaves its files alone.
// checks first, then the text of each file. no dependencies, like render.mjs.

export const LOCALES = ['it', 'en', 'fr', 'de', 'es', 'ko']; // as in src/i18n/config.ts
export const GUIDE_COLUMNS = ['fluid', 'anas', 'neoprene', 'grey', 'silikone', 'viton'];
export const SITE_TEXT = ['name', 'shortName', 'legalName', 'street', 'zip', 'city', 'country', 'phone', 'phoneIntl', 'fax', 'email', 'website', 'vat', 'rea'];
const SITE_NEEDED = ['name', 'shortName', 'legalName', 'email', 'phoneIntl'];
const OTHERS = LOCALES.filter((l) => l !== 'it');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const empty = (x) => x === undefined || x === null || x === '';
const show = (x) => JSON.stringify(x) ?? 'nothing';
const has = Object.hasOwn;
const reserved = (k) => ['__proto__', 'constructor', 'prototype'].includes(k);
const placeholders = (s) => [...new Set(String(s).match(/\{\w+\}/g) ?? [])].sort().join(' ');

/** nested interface text -> { "nav.products": "Prodotti" } */
export const flatten = (o, prefix = '') =>
  Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (isObj(v) ? Object.entries(flatten(v, `${prefix}${k}.`)) : [[`${prefix}${k}`, v]])));

function nest(flat) {
  const out = {};
  for (const [key, value] of Object.entries(flat)) {
    const path = key.split('.');
    const last = path.pop();
    let o = out;
    for (const k of path) o = has(o, k) ? o[k] : (o[k] = {});
    o[last] = value;
  }
  return out;
}

/** the new data in the order of the old file, new entries at the end of their group */
export function inOrderOf(old, next) {
  if (!isObj(old) || !isObj(next)) return next;
  const keys = [...Object.keys(old).filter((k) => has(next, k)), ...Object.keys(next).filter((k) => !has(old, k))];
  return Object.fromEntries(keys.map((k) => [k, has(old, k) ? inOrderOf(old[k], next[k]) : next[k]]));
}

/** problems in the optional sections; italianKeys are the keys of today's src/i18n/ui/it.json */
export function validateSections(x, italianKeys = []) {
  const errors = [];
  const need = (ok, where, msg) => { if (!ok) errors.push(`${where}: ${msg}`); return Boolean(ok); };
  const present = (k) => x[k] !== undefined && x[k] !== null;
  const byLocale = (v, where, allowed) => {
    if (!need(isObj(v), where, 'is not a set of languages')) return [];
    return Object.entries(v).filter(([l, texts]) =>
      need(allowed.includes(l), where, `unknown language ${show(l)} (use ${allowed.join(', ')})`) && need(isObj(texts), `${where}, ${l}`, 'is not a set of texts'));
  };
  const records = (v, where) => {
    if (!need(Array.isArray(v), where, 'is not a list')) return [];
    return v.map((row, i) => [row, `${where}, row ${i + 1}`]).filter(([row, at]) => need(isObj(row), at, 'is not a record'));
  };

  if (present('site') && need(isObj(x.site), 'company details', 'are not a record')) {
    const s = x.site;
    for (const k of SITE_TEXT) {
      if (s[k] === undefined) continue;
      need(typeof s[k] === 'string' && !/[\r\n]/.test(s[k]), 'company details', `"${k}" must be one line of text (got ${show(s[k])})`);
      if (SITE_NEEDED.includes(k)) need(isStr(s[k]), 'company details', `"${k}" must not be empty`);
    }
    if (s.country !== undefined) need(/^[A-Z]{2}$/.test(s.country), 'company details', `"country" must be a two-letter code such as IT (got ${show(s.country)})`);
    if (s.founded !== undefined) need(Number.isInteger(s.founded) && s.founded > 0, 'company details', `the founding year must be a whole number (got ${show(s.founded)})`);
    if (s.imagesDefault !== undefined) need(['photo', 'illustration'].includes(s.imagesDefault), 'company details', `the first picture shown must be photo or illustration (got ${show(s.imagesDefault)})`);
    if (s.currencies !== undefined && need(Array.isArray(s.currencies), 'company details', 'the currencies are not a list')) {
      for (const c of s.currencies) need(typeof c === 'string' && /^[A-Z]{3}$/.test(c), 'company details', `${show(c)} is not a currency code (three capital letters, such as GBP)`);
    }
  }

  if (present('ui')) {
    const sets = byLocale(x.ui, 'interface texts', LOCALES);
    const italian = isObj(x.ui?.it) ? x.ui.it : {};
    const missing = italianKeys.filter((k) => !has(italian, k));
    need(!missing.length, 'interface texts, Italian', `${missing.length} text(s) the site needs are missing: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}`);
    for (const [l, texts] of sets) {
      const keys = Object.keys(texts);
      const groups = new Set(keys.flatMap((k) => k.split('.').slice(0, -1).map((_, i, path) => path.slice(0, i + 1).join('.'))));
      for (const k of keys) {
        const where = `interface text ${show(k)} (${l})`;
        if (!need(k.split('.').every((p) => p !== '' && !reserved(p)) && !groups.has(k), where, 'this key cannot be used (empty part, reserved word, or also the name of a group)')) continue;
        const v = texts[k];
        if (!need(empty(v) || typeof v === 'string', where, 'must be text') || l === 'it' || empty(v) || !has(italian, k)) continue;
        const [want, got] = [placeholders(italian[k] ?? ''), placeholders(v)];
        need(want === got, where, `the words in {braces} must be the same as in Italian (Italian: ${want || 'none'}; here: ${got || 'none'})`);
      }
    }
  }

  if (present('translations') && need(isObj(x.translations), 'translations', 'are not a record')) {
    for (const [kind, label] of [['catalog', 'product translations'], ['guide', 'fluid name translations']]) {
      if (x.translations[kind] === undefined) continue;
      for (const [l, texts] of byLocale(x.translations[kind], label, OTHERS)) {
        for (const [italian, v] of Object.entries(texts)) {
          need(!reserved(italian) && (empty(v) || typeof v === 'string'), `${label} (${l}), ${show(italian)}`, 'must be text');
        }
      }
    }
  }

  if (present('guide')) {
    const fluids = new Set();
    for (const [r, where] of records(x.guide, 'elastomer guide')) {
      if (!need(isStr(r.fluid), where, 'the fluid name is missing')) continue;
      const at = `elastomer guide, ${show(r.fluid)}`;
      need(!/[;\r\n]/.test(r.fluid) && !r.fluid.startsWith('"'), at, 'the fluid name cannot contain a semicolon or a line break, or start with a quote');
      need(!fluids.has(r.fluid.trim()), at, 'appears twice');
      fluids.add(r.fluid.trim());
      for (const k of GUIDE_COLUMNS.slice(1)) {
        need(empty(r[k]) || /^([ABCX](-[ABCX])?|-)$/.test(r[k]), at, `${k}: ${show(r[k])} is not a rating (use A, B, C, X, a pair such as A-B, or -)`);
      }
    }
    need(!Array.isArray(x.guide) || x.guide.length > 0, 'elastomer guide', 'the list is empty');
  }

  if (present('materials') && need(isObj(x.materials), 'materials', 'are not a record')) {
    const names = x.materials.materials;
    const named = need(Array.isArray(names) && names.length > 0 && names.every(isStr), 'materials', 'the material names are missing');
    for (const table of ['mechanical', 'resistance']) {
      const rows = records(x.materials[table], `materials, ${table} table`);
      need(!Array.isArray(x.materials[table]) || rows.length > 0, `materials, ${table} table`, 'the list is empty');
      for (const [r, at] of rows) {
        const where = isStr(r.label) ? `materials, ${show(r.label)}` : at;
        need(isStr(r.label), where, 'the property name is missing');
        if (!need(Array.isArray(r.values) && r.values.every((v) => typeof v === 'string'), where, 'the values must be a list of texts')) continue;
        if (named) need(r.values.length === names.length, where, `has ${r.values.length} values for ${names.length} materials`);
        if (table === 'mechanical') need(typeof r.translate === 'boolean', where, '"translate" must be true or false');
        else for (const v of r.values) need(v === '' || /^(\d+:)?[OBSI]$/.test(v), where, `${show(v)} is not a rating (use O, B, S or I, with an optional temperature such as 180:O)`);
      }
    }
  }

  if (present('testimonials')) {
    for (const [t, where] of records(x.testimonials, 'testimonials')) {
      need(isStr(t.author), where, 'the author is missing');
      for (const [k, label] of [['quote', 'the quote'], ['role', 'the role']]) {
        if (k === 'role' && (empty(t.role) || (isObj(t.role) && Object.values(t.role).every(empty)))) continue;
        if (!need(isObj(t[k]) && isStr(t[k].it), where, `${label} needs at least the Italian text`)) continue;
        for (const [l, v] of Object.entries(t[k])) need(LOCALES.includes(l) && (empty(v) || typeof v === 'string'), where, `${label}: ${show(l)} must be a known language with a text`);
      }
    }
  }

  if (present('imagesManaged')) need(typeof x.imagesManaged === 'boolean', 'imagesManaged', 'must be true or false');
  return errors;
}

/** today's site.json with the sheet's company details in it; every other key is kept */
export function siteData(site, current = {}) {
  const out = structuredClone(current);
  for (const k of [...SITE_TEXT, 'founded']) if (site[k] !== undefined) out[k] = site[k];
  if (site.imagesDefault !== undefined) out.images = { ...out.images, default: site.imagesDefault };
  if (site.currencies !== undefined) {
    const available = [...new Set(['EUR', ...site.currencies])];
    out.currency = { ...out.currency, available };
    if (out.currency.default) {
      out.currency.default = Object.fromEntries(Object.entries(out.currency.default).map(([l, c]) => [l, available.includes(c) ? c : 'EUR']));
    }
  }
  return out;
}

// the layout of site.json: one line per language map and for "images"
const line = (v) => {
  if (Array.isArray(v)) return `[${v.map(line).join(', ')}]`;
  if (isObj(v)) return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${line(x)}`).join(', ')} }`;
  return JSON.stringify(v);
};
export function siteJson(site) {
  const rows = Object.entries(site).map(([k, v]) => {
    const inner = isObj(v) && k !== 'images'
      ? `{\n${Object.entries(v).map(([n, x]) => `    ${JSON.stringify(n)}: ${line(x)}`).join(',\n')}\n  }`
      : line(v);
    return `  ${JSON.stringify(k)}: ${inner}`;
  });
  return `{\n${rows.join(',\n')}\n}\n`;
}

const nonEmpty = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));

/** italian keeps empty texts (the key must exist), other languages leave them out */
export const uiData = (texts, locale) => nest(locale === 'it' ? Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, v ?? ''])) : nonEmpty(texts));
export const translationData = (texts) => nonEmpty(texts);

export function guideCsv(rows) {
  const cell = (v) => String(v ?? '').trim();
  return [GUIDE_COLUMNS.join(';'), ...rows.map((r) => GUIDE_COLUMNS.map((k) => cell(r[k])).join(';'))].join('\n') + '\n';
}

export function materialsData(m) {
  const row = (r) => ({ label: r.label, values: r.values });
  return { materials: m.materials, mechanical: m.mechanical.map((r) => ({ ...row(r), translate: r.translate })), resistance: m.resistance.map(row) };
}

export function testimonialsData(list) {
  const texts = (o) => Object.fromEntries(LOCALES.filter((l) => !empty(o?.[l])).map((l) => [l, o[l]]));
  return list.map((t) => {
    const role = texts(t.role);
    return { quote: texts(t.quote), author: t.author, ...(Object.keys(role).length ? { role } : {}) };
  });
}
