// the rest of the site in the sheet: company, texts, translations, guide, materials, quotes, rates, automatic publishing
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeWorld } from './fake-google.mjs';

const plain = (x) => JSON.parse(JSON.stringify(x));
const LANGS = ['en', 'fr', 'de', 'es', 'ko'];
const HEAD = { it: 'Italiano', en: 'Inglese', fr: 'Francese', de: 'Tedesco', es: 'Spagnolo', ko: 'Coreano' };
const SECTIONS = ['site', 'ui', 'translations', 'guide', 'materials', 'testimonials'];
const each = (fn) => Object.fromEntries(LANGS.map((l) => [l, fn(l)]));

const BASE = {
  ok: true, version: 1, at: '2027-01-01T00:00:00Z',
  settings: { testData: true, minimumEur: 60, fxMarkupPct: 2, shippingEnabled: true, shippingTest: true, packagingGrams: 200, defaultItemGrams: 100, maxKg: 30 },
  products: [{ slug: 'tappo-haurio', family: 'stoppers', order: 1, featured: true, name: 'Tappo Haurio', summary: 'Tappo per vuoto.', material: '', use: '', temperature: null, features: ['Riutilizzabile'], howto: [], related: [], todo: [] }],
  variants: [{ product: 'tappo-haurio', code: '010305', group: 'Tipo 60', label: '3/4', price_eur: 9.99, weight_g: null }],
  tiers: [], shipping: { services: [], eu: ['IT'], countries: [{ country: 'IT', zone: 'it' }], rates: [{ zone: 'it', service: 'standard', daysMin: 1, daysMax: 2, upToKg: 3, priceEur: 10 }] }, images: [],
};
const CATALOG = ['Tappo Haurio', 'Tappo per vuoto.', 'Riutilizzabile', 'Tipo 60', '3/4', 'Colore', 'Nero', 'Beige', 'Vapore'];
const SITE = {
  site: { name: 'Nome', shortName: 'N', legalName: 'Nome srl', founded: 1950, street: 'Via 1', zip: '00100', city: 'Roma', country: 'IT', phone: '06 123', phoneIntl: '+39 06 123', fax: '', email: 'a@example.com', website: 'www.example.com', vat: '01234567890', rea: 'RM-1',
    imagesDefault: 'illustration', currencies: ['EUR', 'GBP', 'KRW'] },
  ui: {
    it: { 'meta.tagline': 'Dal {year}', 'terms.note': '', 'terms.p2': 'Due', 'terms.p10': 'Dieci', 'home.h1': 'Tubi', 'home.years': '{years} anni, dal {year}' },
    ...each((l) => ({ 'meta.tagline': `${l} {year}`, 'terms.note': `${l} courtesy`, 'terms.p2': `${l} 2`, 'terms.p10': `${l} 10`, 'home.h1': `${l} h1`, 'home.years': `${l} {year} {years}` })),
  },
  translations: { catalog: each((l) => Object.fromEntries(CATALOG.map((t) => [t, `${l}: ${t}`]))), guide: each((l) => ({ Acqua: `${l} acqua`, 'Olio > 50 %': `${l} olio` })) },
  guide: [{ fluid: 'Acqua', anas: 'A', neoprene: 'A-B', grey: '-', silikone: 'C-X', viton: 'X' }, { fluid: 'Olio > 50 %', anas: 'X', neoprene: 'X', grey: '', silikone: 'B', viton: 'A' }],
  materials: { materials: ['Uno', 'Due'], mechanical: [{ label: 'Colore', values: ['Nero', 'Beige'], translate: true }, { label: 'Vapore', values: ['+180', '−60'], translate: false }], resistance: [{ label: 'Vapore', values: ['180:O', ''] }] },
  testimonials: [{ quote: { it: 'Ottimo.', en: 'Great.' }, author: 'Prova', role: { it: 'Tecnico', ...each((l) => `${l} tech`) } }, { quote: { it: 'Bene.' }, author: 'Altro' }],
};
const SEED = { ...BASE, ...SITE };
const FEED = "<Cube time='2027-01-08'><Cube currency='USD' rate='1.2'/><Cube currency='GBP' rate='0.8'/><Cube currency='KRW' rate='1500'/></Cube>";

const serve = (w, seed) => { w.respond = (url) => (url.endsWith('/data/seed.json') ? { code: 200, body: JSON.stringify(seed) } : url.includes('ecb.europa.eu') ? { code: 200, body: FEED } : { code: 204, body: '' }); };
function ready(seed = SEED) {
  const w = makeWorld();
  serve(w, seed);
  w.g.configura();
  w.g.importaDalSito();
  return w;
}
// the fixture leaves two quotes without some languages: translate them so that a test starts from a finished sheet
function done(seed) { const w = ready(seed); w.g.menuTraduci(); w.translated.length = 0; return w; }
const row = (w, key) => w.rowOf('Testi', 'Chiave', key);
const text = (w, key, l) => w.cell('Testi', row(w, key), HEAD[l]);
const tr = (w, it) => w.rowOf('Traduzioni', 'Testo italiano', it);
const state = (w, it) => w.cell('Traduzioni', tr(w, it), 'Stato');
const setting = (w, label, value) => w.set('Impostazioni', w.rowOf('Impostazioni', 'Voce', label), 'Valore', value);
const company = (w, label, value) => w.set('Azienda', w.rowOf('Azienda', 'Voce', label), 'Valore', value);
const problems = (w) => plain(w.g.controllaDati()).map((p) => `${p.tab} ${p.row} ${p.text}`).join('\n');
const daily = (w) => w.g.controlloGiornaliero({ triggerUid: w.triggers.find((t) => t.getHandlerFunction() === 'controlloGiornaliero').getUniqueId() });
const exported = (w) => { const out = w.get({ q: 'export' }); return Object.fromEntries(SECTIONS.map((k) => [k, out[k]])); };
const homeValue = (w, label) => w.sheet('Inizio').getRange(w.rowOf('Inizio', 'Ascenso: gestione del sito', label), 2).getValue();
const dispatches = (w) => w.fetches.filter((f) => f.url.endsWith('/dispatches')).length;

test('import then export gives every new section back, and the check is clean', () => {
  const w = ready();
  assert.deepEqual(exported(w), SITE);
  assert.equal(problems(w), '');
  assert.deepEqual(w.rows('Testi').map((r) => r[0]), ['home.h1', 'home.years', 'terms.note', 'terms.p2', 'terms.p10', 'meta.tagline']);
  assert.equal(w.cell('Testi', row(w, 'terms.p2'), 'Dove compare'), 'Condizioni di vendita');
  // same data again: same result
  w.g.importaDalSito();
  assert.deepEqual(exported(w), SITE);
  const before = w.dump();
  w.g.configura();
  assert.equal(w.dump(), before);
});

test('the real files of the site go through the sheet unchanged', () => {
  const read = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
  const json = (f) => JSON.parse(read(f));
  const flat = (o, p = '') => Object.assign({}, ...Object.entries(o).map(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : { [p + k]: v })));
  const [head, ...lines] = read('data/elastomer-guide.csv').trim().split(/\r?\n/).map((l) => l.split(';'));
  const s = json('data/site.json');
  const real = {
    site: { ...Object.fromEntries(Object.keys(SITE.site).filter((k) => k in s).map((k) => [k, s[k]])), imagesDefault: s.images.default, currencies: s.currency.available },
    ui: Object.fromEntries(['it', ...LANGS].map((l) => [l, flat(json(`i18n/ui/${l}.json`))])),
    translations: { catalog: each((l) => json(`i18n/catalog/${l}.json`)), guide: each((l) => json(`i18n/guide/${l}.json`)) },
    guide: lines.map((l) => Object.fromEntries(head.map((h, i) => [h, l[i]]))),
    materials: json('data/materials.json'), testimonials: json('data/testimonials.json'),
  };
  const w = ready({ ...BASE, ...real });
  // the products of this test are not the site's, so the sheet marks the site's product texts "Non usata" and keeps
  // them out of the export: those are checked in the tab itself, everything else in the export
  const out = exported(w);
  assert.deepEqual({ ...out, translations: { ...out.translations, catalog: real.translations.catalog } }, real);
  const kept = new Map(w.rows('Traduzioni').map((row, i) => [row[0], i + 2]));
  for (const l of LANGS) {
    for (const [it, text] of Object.entries(real.translations.catalog[l])) assert.equal(w.cell('Traduzioni', kept.get(it), HEAD[l]), text, `${l}: ${it}`);
  }
  const wrong = problems(w).split('\n').filter((p) => p && !/BCE|Banca centrale/.test(p)); // the test feed has few currencies
  assert.deepEqual(wrong, []);
});

test('a sheet from before the update: only the empty tabs are filled, whatever the answer about the others', () => {
  for (const how of ['menuConfigura', 'importaDalSito']) {
    const w = ready(BASE);
    for (const t of ['Azienda', 'Testi', 'Traduzioni', 'Guida elastomeri', 'Materiali', 'Testimonianze', 'Cambi']) w.sheets.splice(w.sheets.indexOf(w.sheet(t)), 1);
    // the earlier "Inizio" had neither the new lines nor the last two instructions
    const home = w.sheet('Inizio');
    for (const label of ['Modifiche da pubblicare', 'Testi da tradurre']) home.deleteRow(w.rowOf('Inizio', 'Ascenso: gestione del sito', label));
    home.deleteRow(home.getLastRow()); home.deleteRow(home.getLastRow());
    w.props = { TRIGGER_OWNER: w.props.TRIGGER_OWNER };
    w.set('Codici', 2, 'Prezzo (EUR)', 1);
    w.set('Sconti', 2, 'Prodotto', '');
    // the new script on the old sheet, before configura: the old sections are still served
    const out = w.get({ q: 'export' });
    assert.equal(out.ok, true);
    assert.ok(SECTIONS.every((k) => !(k in out)));
    serve(w, { ...SEED, tiers: [{ product: '*', code: '', minQty: 10, discountPct: 5, priceEur: null }] });
    if (how === 'menuConfigura') {
      w.g.menuConfigura();
      assert.match(w.alerts.at(-2).text, /Azienda, Testi, Traduzioni, Guida elastomeri, Materiali, Testimonianze\.\n\nRiempirle/);
    } else {
      assert.match(w.g.configura(), /Schede ancora vuote: Azienda, Testi/);
      w.answer = 'CLOSE';
      w.g.importaDalSito();
      assert.equal(w.rows('Testi').length, 0);
      w.answer = 'NO';
      w.g.importaDalSito();
    }
    assert.deepEqual(exported(w), SITE);
    assert.equal(w.cell('Codici', 2, 'Prezzo (EUR)'), 1);
    assert.deepEqual(w.rows('Sconti'), []); // no discounts may be on purpose
    assert.equal(homeValue(w, 'Modifiche da pubblicare'), 'sì');
    assert.equal(w.rows('Inizio').filter((r) => /^Per cambiare le frasi/.test(r[1])).length, 1);
  }
});

test('a text the site gained later is added without touching the others', () => {
  const w = ready();
  w.set('Testi', row(w, 'home.h1'), 'Italiano', 'Mio titolo');
  w.set('Azienda', w.rowOf('Azienda', 'Voce', 'Città'), 'Valore', 'Pavia');
  const seed = structuredClone(SEED);
  seed.ui.it['home.nuovo'] = 'Nuovo'; seed.ui.en['home.nuovo'] = 'New';
  serve(w, seed);
  w.answer = 'NO';
  w.g.importaDalSito();
  assert.match(w.alerts.at(-1).text, /aggiunti nella scheda Testi: 1\./);
  assert.deepEqual(w.rows('Testi').map((r) => r[0]).slice(0, 4), ['home.h1', 'home.years', 'home.nuovo', 'terms.note']);
  assert.deepEqual([text(w, 'home.h1', 'it'), text(w, 'home.nuovo', 'en'), text(w, 'terms.note', 'de')], ['Mio titolo', 'New', 'de courtesy']);
  assert.equal(w.get({ q: 'export' }).site.city, 'Pavia');
  w.g.importaDalSito();
  assert.match(w.alerts.at(-1).text, /Non è cambiato nulla/);
});

test('a section without its tab, or with an empty one, is left out; quotes all removed are an empty list', () => {
  const w = ready();
  w.sheets.splice(w.sheets.indexOf(w.sheet('Testi')), 1);
  for (let r = w.sheet('Guida elastomeri').getLastRow(); r > 1; r--) w.sheet('Guida elastomeri').deleteRow(r);
  w.sheet('Testimonianze').deleteRow(3); w.sheet('Testimonianze').deleteRow(2);
  const out = w.get({ q: 'export' });
  assert.ok(!('ui' in out) && !('guide' in out));
  assert.deepEqual(out.testimonials, []);
  assert.deepEqual(out.materials, SITE.materials);
  const fresh = ready(BASE).get({ q: 'export' });
  assert.ok(SECTIONS.every((k) => !(k in fresh)));
});

test('new Italian text gets a row, five translations and the state Automatica; texts gone are marked, not deleted', () => {
  const w = done();
  assert.equal(state(w, 'Bene.'), 'Automatica');
  assert.equal(w.get({ q: 'export' }).testimonials[1].quote.ko, '[ko] Bene.');
  w.set('Prodotti', 2, 'Descrizione breve', "Tappo l'originale, > 3 mm");
  assert.equal(plain(w.g.pannello('home')).waiting, 1);
  w.g.menuTraduci();
  const r = tr(w, "Tappo l'originale, > 3 mm");
  assert.deepEqual(LANGS.map((l) => w.cell('Traduzioni', r, HEAD[l])), LANGS.map((l) => `[${l}] Tappo l'originale, > 3 mm`));
  assert.equal(w.cell('Traduzioni', r, 'Stato'), 'Automatica');
  assert.equal(state(w, 'Tappo per vuoto.'), 'Non usata');
  // the unused row keeps its translations in the sheet but leaves the site's files
  assert.equal(w.cell('Traduzioni', tr(w, 'Tappo per vuoto.'), HEAD.en), 'en: Tappo per vuoto.');
  assert.equal('Tappo per vuoto.' in w.get({ q: 'export' }).translations.catalog.en, false);
  assert.equal(plain(w.g.pannello('home')).waiting, 0);
  w.set('Prodotti', 2, 'Descrizione breve', 'Tappo per vuoto.');
  w.g.menuTraduci();
  assert.equal(state(w, 'Tappo per vuoto.'), 'Automatica');
  // back in use: its translations come back without being made again
  assert.equal(w.get({ q: 'export' }).translations.catalog.en['Tappo per vuoto.'], 'en: Tappo per vuoto.');
});

test('a filled translation is never overwritten, a correction by hand counts as checked', () => {
  const w = done();
  w.type('Traduzioni', tr(w, 'Riutilizzabile'), 'Inglese', 'Reusable');
  assert.equal(state(w, 'Riutilizzabile'), 'Rivista');
  w.set('Traduzioni', tr(w, 'Riutilizzabile'), 'Francese', '');
  w.g.menuTraduci();
  const r = tr(w, 'Riutilizzabile');
  assert.deepEqual([w.cell('Traduzioni', r, 'Inglese'), w.cell('Traduzioni', r, 'Francese')], ['Reusable', '[fr] Riutilizzabile']);
  assert.equal(w.translated.length, 1);
});

test('Testi: changed Italian is translated again, legal pages too; the courtesy note is never touched', () => {
  const w = done();
  w.type('Testi', row(w, 'home.h1'), 'Italiano', 'Tubi nuovi');
  w.set('Testi', row(w, 'terms.p2'), 'Italiano', 'Due bis'); // without the trigger
  assert.equal(w.cell('Testi', row(w, 'home.h1'), 'Da aggiornare'), 'EN, FR, DE, ES, KO');
  // a translation typed after the change belongs to the new text
  w.type('Testi', row(w, 'home.h1'), 'Inglese', 'New tubes');
  assert.equal(plain(w.g.pannello('home')).waiting, 2);
  w.g.menuTraduci();
  assert.deepEqual(['en', 'fr', 'ko'].map((l) => text(w, 'home.h1', l)), ['New tubes', '[fr] Tubi nuovi', '[ko] Tubi nuovi']);
  assert.equal(text(w, 'terms.p2', 'de'), '[de] Due bis');
  assert.equal(text(w, 'terms.p10', 'de'), 'de 10');
  assert.equal(w.cell('Testi', row(w, 'home.h1'), 'Da aggiornare'), '');
  assert.equal(w.cell('Testi', row(w, 'home.h1'), 'Italiano tradotto'), 'Tubi nuovi');
  // undone before the next translation: nothing to do
  w.translated.length = 0;
  w.type('Testi', row(w, 'home.h1'), 'Italiano', 'Errore');
  w.type('Testi', row(w, 'home.h1'), 'Italiano', 'Tubi nuovi');
  w.g.menuTraduci();
  assert.equal(w.translated.length, 0);
  // the note has no italian text; even if someone writes one, only a person changes the others
  assert.equal(w.get({ q: 'export' }).ui.it['terms.note'], '');
  w.type('Testi', row(w, 'terms.note'), 'Italiano', 'Nota');
  w.set('Testi', row(w, 'terms.note'), 'Francese', '');
  w.g.menuTraduci();
  assert.equal(w.translated.length, 0);
  assert.deepEqual([text(w, 'terms.note', 'en'), text(w, 'terms.note', 'fr')], ['en courtesy', '']);
});

test('a translation that loses a placeholder or a brand name is not stored, and is reported', () => {
  const w = done();
  w.translate = 'lose';
  w.set('Prodotti', 2, 'Descrizione breve', 'Il tappo Haurio');
  w.type('Testi', row(w, 'home.years'), 'Italiano', 'Da {years} anni');
  const message = w.g.menuTraduci();
  assert.match(message, /Da tradurre a mano[\s\S]*home\.years \(EN\)/);
  assert.equal(w.cell('Traduzioni', tr(w, 'Il tappo Haurio'), 'Inglese'), '');
  assert.equal(text(w, 'home.years', 'en'), '');
  assert.equal(problems(w), '');
  w.translate = 'ok';
  w.g.menuTraduci();
  assert.equal(w.cell('Traduzioni', tr(w, 'Il tappo Haurio'), 'Coreano'), '[ko] Il tappo Haurio');
  assert.equal(text(w, 'home.years', 'en'), '[en] Da {years} anni');
  // names are marked for the translator, and the text comes back as it was
  const samples = ['ANAS/107® e Silikone HW/55®, Viton®, Haurio; Guko & Sil-Food < 3\n{n} pz'];
  for (const s of samples) {
    const html = w.g.protectText_(s);
    assert.equal(html.match(/translate="no"/g).length, 7);
    assert.equal(w.g.restoreText_(html, s), s);
    assert.equal(w.g.restoreText_(html.replace('Viton®', 'Viton'), s), null);
    assert.equal(w.g.restoreText_(html.replace('{n}', '{N}'), s), null);
  }
});

test('a batch that comes back damaged is asked again one text at a time; sizes are copied without asking', () => {
  const w = done();
  w.set('Codici', 2, 'Descrizione', '5/6');
  w.set('Codici', 2, 'Gruppo', 'Tipo 80');
  w.set('Prodotti', 2, 'Descrizione breve', 'Testo');
  w.translate = (html, to) => (html.includes('<p id') ? html.replace(/<p id="t\d+">/, '<p>') : `${to}! ${html}`);
  w.g.menuTraduci();
  assert.equal(w.cell('Traduzioni', tr(w, 'Testo'), 'Inglese'), 'en! Testo');
  assert.equal(w.cell('Traduzioni', tr(w, 'Tipo 80'), 'Inglese'), 'Tipo 80');
  assert.equal(w.cell('Traduzioni', tr(w, '5/6'), 'Inglese'), '5/6');
  assert.ok(w.translated.every((t) => !t.text.includes('5/6')));
});

test('translation stops before the time limit, says how much is left, and a second run goes on', () => {
  const w = done();
  w.set('Prodotti', 2, 'Caratteristiche', Array.from({ length: 30 }, (_, i) => `Frase numero ${i}`).join('\n'));
  w.translateMs = 100000;
  const first = w.g.menuTraduci();
  assert.match(first, /Il tempo è finito[\s\S]*da fare: \d+/);
  const left = Number(first.match(/da fare: (\d+)/)[1]);
  assert.ok(left > 0 && left < 150);
  assert.ok(w.translated.length * w.translateMs < 6 * 60000);
  assert.match(w.g.menuTraduci(), new RegExp(`${left > 75 ? 'Il tempo è finito' : `Scritte ${left}`}`));
  w.translateMs = 0;
  w.g.menuTraduci();
  assert.equal(w.g.menuTraduci(), 'Non ci sono testi nuovi da tradurre.');
  // the lock is free while google works: an order can come in
  w.set('Prodotti', 2, 'Descrizione breve', 'Altra');
  w.translate = (html, to) => { assert.equal(w.locked, false); return `${to} ${html}`; };
  w.g.menuTraduci();
  assert.equal(w.cell('Traduzioni', tr(w, 'Altra'), 'Coreano'), 'ko Altra');
});

test('a row moved or edited while google translates is respected', () => {
  const w = done();
  w.set('Prodotti', 2, 'Descrizione breve', 'Altra');
  w.translate = (html, to) => {
    if (to === 'en') { w.set('Traduzioni', tr(w, 'Altra'), 'Inglese', 'By hand'); w.sheet('Traduzioni').deleteRow(2); }
    return `${to} ${html}`;
  };
  w.g.menuTraduci();
  const r = tr(w, 'Altra');
  assert.deepEqual([w.cell('Traduzioni', r, 'Inglese'), w.cell('Traduzioni', r, 'Francese')], ['By hand', 'fr Altra']);
});

test('translation failing does not stop a publication, not even with a placeholder removed from the Italian', () => {
  const w = done();
  w.props.GITHUB_TOKEN = 'x';
  w.translate = 'throw';
  w.type('Testi', row(w, 'home.years'), 'Italiano', 'Da {years} anni');
  const reply = w.g.pubblica();
  assert.equal(reply.ok, true, reply.message);
  assert.match(reply.message, /non risponde[\s\S]*da fare: 5/);
  assert.ok(w.translated.length < 6);
  const ui = w.get({ q: 'export' }).ui;
  assert.ok(!('home.years' in ui.en)); // the old one would break the page
  assert.equal(text(w, 'home.years', 'en'), 'en {year} {years}');
});

test('nothing is translated before the first import', () => {
  const w = ready(BASE);
  assert.match(w.g.menuTraduci(), /Importa i dati dal sito/);
  daily(w);
  assert.equal(w.translated.length, 0);
  assert.equal(w.rows('Traduzioni').length, 0);
});

test('each new check fires', () => {
  const w = ready();
  const t = (key, header, value) => w.set('Testi', row(w, key), header, value);
  t('home.h1', 'Italiano', '');
  t('meta.tagline', 'Tedesco', 'Seit {jahr}');
  w.set('Traduzioni', tr(w, 'Nero'), 'Inglese', 'Black {x}');
  w.sheet('Testi').deleteRow(row(w, 'terms.p10'));
  w.set('Guida elastomeri', 2, 'Grey', 'D');
  w.set('Guida elastomeri', 3, 'Fluido', 'Acqua');
  w.set('Materiali', 5, 'Materiale 1', 'Z');
  w.set('Materiali', 3, 'Valori da tradurre', '');
  w.set('Materiali', 4, 'Materiale 3', '7');
  w.set('Testimonianze', 2, 'Autore', '');
  company(w, 'Email', 'info.example.com');
  company(w, 'Anno di fondazione', 45);
  company(w, 'Valute del sito', 'usd, GBP, XYZ');
  company(w, 'Nome', '');
  const found = problems(w);
  for (const re of [/Testi \d+ manca il testo italiano \(home\.h1\)/, /Testi \d+ Tedesco: .*\{year\}/, /Traduzioni \d+ Inglese: .*nessuna/, /Testi 0 manca 1 testo .*terms\.p10.*rispondere NO/, /Guida elastomeri 2 Grey: "D"/,
    /Guida elastomeri 3 il fluido "Acqua" è già/, /Materiali 5 Materiale 1: "Z"/, /Materiali 3 Valori da tradurre/, /Materiali 4 Materiale 3: .*manca il nome/, /Testimonianze 2 manca l’autore/, /Azienda \d+ "Email"/, /Azienda \d+ "Anno/,
    /"usd" non è una sigla/, /EUR deve esserci/, /non pubblica il cambio di XYZ/, /Azienda \d+ "Nome": manca/]) assert.match(found, re);
  assert.equal(found.split('\n').length, 16);
  // the missing text comes back with "no"
  w.answer = 'NO';
  w.g.importaDalSito();
  assert.doesNotMatch(problems(w), /terms\.p10/);
});

test('Cambi: rate of the bank, with the markup, for the currencies on offer; old rates stay when the bank is silent', () => {
  const w = ready();
  const rates = () => w.rows('Cambi').map((r) => r.slice(0, 4));
  assert.deepEqual(rates(), [['GBP', 0.8, 0.816, '08/01/2027'], ['KRW', 1500, 1530, '08/01/2027']]);
  assert.match(w.cell('Cambi', 2, 'Informazioni'), /A ogni pubblicazione il sito prende i cambi dalla stessa fonte/);
  w.type('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Maggiorazione cambio (%)'), 'Valore', 10);
  w.respond = () => ({ code: 500, body: '' });
  assert.match(w.g.menuCambi(), /Restano quelli di prima/);
  assert.deepEqual(rates()[0], ['GBP', 0.8, 0.88, '08/01/2027']);
  serve(w, SEED);
  w.respond = ((old) => (url) => (url.includes('ecb') ? { code: 200, body: FEED.replace('0.8', '0.5') } : old(url)))(w.respond);
  daily(w);
  assert.equal(rates()[0][1], 0.5);
});

test('unpublished changes: seen for edits by hand, by script and by the panel, not for stock', () => {
  const w = done();
  w.props.GITHUB_TOKEN = 'x';
  const changed = () => plain(w.g.pannello('home')).changed;
  const publish = () => assert.equal(w.g.pannello('publish').home.changed, false);
  publish();
  w.type('Codici', 2, 'Giacenza', 5);
  w.g.pannello('move', { code: '010305', qty: 1, kind: 'carico' });
  assert.equal(homeValue(w, 'Modifiche da pubblicare'), 'no');
  assert.equal(changed(), false);
  w.type('Codici', 2, 'Prezzo (EUR)', 5);
  assert.equal(homeValue(w, 'Modifiche da pubblicare'), 'sì');
  w.type('Codici', 2, 'Prezzo (EUR)', 9.99);
  assert.equal(changed(), false); // put back as it was
  assert.equal(homeValue(w, 'Modifiche da pubblicare'), 'no');
  for (const change of [() => company(w, 'Città', 'Lodi'), () => w.set('Materiali', 3, 'Materiale 1', 'Blu'), () => setting(w, 'Ordine minimo (EUR)', 70), () => w.set('Prodotti', 2, 'Foto', 'https://drive.google.com/file/d/file-aaaaaaaaaa/view')]) {
    w.file('file-aaaaaaaaaa', 'a.jpg');
    change();
    assert.equal(changed(), true);
    publish();
  }
});

test('automatic publishing: off by default, only when changed and clean, problems by email once a day', () => {
  const w = done();
  w.props.GITHUB_TOKEN = 'x';
  daily(w);
  assert.equal(dispatches(w), 0);
  setting(w, 'Pubblicazione automatica', 'Sì');
  daily(w);
  assert.equal(dispatches(w), 1);
  daily(w);
  assert.equal(dispatches(w), 1);
  // a new text is translated first, then published
  w.set('Prodotti', 2, 'Descrizione breve', 'Nuova frase');
  daily(w);
  assert.equal(dispatches(w), 2);
  assert.equal(w.cell('Traduzioni', tr(w, 'Nuova frase'), 'Inglese'), '[en] Nuova frase');
  assert.equal(w.mails.length, 0);
  w.set('Codici', 2, 'Prezzo (EUR)', 'boh');
  daily(w); daily(w);
  assert.equal(dispatches(w), 2);
  assert.equal(w.mails.length, 1);
  assert.match(w.mails[0].subject, /1 cosa da correggere/);
  assert.match(w.mails[0].body, /Codici, riga 2: .*"boh"/);
  w.now += 86400000;
  daily(w);
  assert.equal(w.mails.length, 2);
  w.set('Codici', 2, 'Prezzo (EUR)', 3);
  daily(w);
  assert.equal(dispatches(w), 3);
});

test('imagesManaged: only when pictures are named and every one of them opens', () => {
  const w = ready();
  const out = () => { const x = w.get({ q: 'export' }); return [x.imagesManaged, x.images.length]; };
  assert.deepEqual(out(), [false, 0]);
  w.file('file-aaaaaaaaaa', 'a.jpg');
  w.set('Prodotti', 2, 'Foto', 'a.jpg');
  assert.deepEqual(out(), [false, 0]); // no folder set
  assert.match(problems(w), /Cartella immagini/);
  setting(w, 'Cartella immagini', 'https://drive.google.com/drive/folders/folder12345');
  assert.deepEqual(out(), [false, 1]); // named, but the office has not said the sheet lists them all
  setting(w, 'Immagini solo dal foglio', 'Sì');
  assert.deepEqual(out(), [true, 1]);
  w.set('Prodotti', 2, 'Disegno', 'manca.png');
  assert.deepEqual(out(), [false, 1]);
  w.props.GITHUB_TOKEN = 'x';
  assert.match(w.g.pubblica().message, /manca\.png/);
  assert.equal(dispatches(w), 0);
});

test('panel: the four main actions come first, then the new one', () => {
  const w = ready();
  w.g.apriPannello();
  const home = w.sidebars[0].body.match(/<section id="home"[\s\S]*?<\/section>/)[0];
  assert.deepEqual([...home.matchAll(/data-(?:view|do)="(\w+)"/g)].map((m) => m[1]), ['requests', 'stock', 'check', 'publish', 'state', 'translate', 'help']);
  const reply = plain(w.g.pannello('translate'));
  assert.equal(reply.ok, true);
  assert.equal(reply.home.waiting, 0);
});
