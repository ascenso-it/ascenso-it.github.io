import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeWorld } from './fake-google.mjs';

const plain = (x) => JSON.parse(JSON.stringify(x));
const DIMS = ['inner_mm', 'outer_mm', 'top_mm', 'bottom_mm', 'height_mm', 'bore_mm', 'a_mm', 'b_mm', 'c_mm', 'd_mm', 'size_mm', 'length_mm', 'width_mm', 'thickness_mm', 'volume_ml'];
const variant = (product, code, extra = {}) => ({ product, code, group: '', label: '', ...Object.fromEntries(DIMS.map((d) => [d, null])), price_eur: 9.99, weight_g: null, ...extra });
const product = (slug, family, order, extra = {}) => ({ slug, family, order, featured: false, name: slug.toUpperCase(), summary: '', material: '', use: '', temperature: null, features: [], howto: [], related: [], todo: [], ...extra });
const SEED = {
  ok: true, version: 1, at: '2027-01-01T00:00:00Z',
  settings: { testData: true, minimumEur: 75, fxMarkupPct: 2.5, shippingEnabled: true, shippingTest: false, packagingGrams: 150, defaultItemGrams: 90, maxKg: 25 },
  products: [
    product('tubo-a', 'tubing', 10, { featured: true, summary: 'Testo, con "virgolette".', material: 'Gomma', use: 'Prova', temperature: { min: -40, max: 80 }, features: ['- uno', 'due'], howto: ['primo'], related: ['tappo-b'], todo: ['da fare'] }),
    product('tappo-b', 'stoppers', 20),
  ],
  variants: [
    variant('tubo-a', '010305', { inner_mm: 3, outer_mm: 5.5, group: '3/4' }), variant('tubo-a', '010306', { inner_mm: 3, outer_mm: 6, price_eur: null, weight_g: 12.5 }),
    variant('tappo-b', '4001B', { top_mm: 0.9 }), variant('tappo-b', '36', { label: '1-2' }),
  ],
  tiers: [
    { product: '*', code: '', minQty: 10, discountPct: 5, priceEur: null }, { product: 'tubo-a', code: '', minQty: 1, discountPct: 0, priceEur: null },
    { product: 'tubo-a', code: '010305', minQty: 50, discountPct: 0, priceEur: 7.25 },
  ],
  shipping: {
    services: ['economy', 'standard', 'express'], eu: ['IT', 'FR', 'AT'], countries: [{ country: 'IT', zone: 'it' }, { country: 'FR', zone: 'fr' }, { country: 'US', zone: 'fr' }],
    rates: [
      { zone: 'it', service: 'standard', daysMin: 5, daysMax: 5, upToKg: 3, priceEur: 10.3 }, { zone: 'it', service: 'standard', daysMin: 5, daysMax: 5, upToKg: 5, priceEur: 12.2 },
      { zone: 'fr', service: 'express', daysMin: 1, daysMax: 3, upToKg: 0.5, priceEur: 47.21 },
    ],
  },
  images: [],
};

function ready(options) {
  const w = makeWorld(options);
  w.respond = (url) => (url.endsWith('/data/seed.json') ? { code: 200, body: JSON.stringify(SEED) } : { code: 204, body: '' });
  w.g.configura();
  w.g.importaDalSito();
  return w;
}
const track = (w, code, stock, min = '', lead = '') => { const r = w.rowOf('Codici', 'Codice', code); w.set('Codici', r, 'Giacenza', stock); w.set('Codici', r, 'Scorta minima', min); w.set('Codici', r, 'Giorni di riordino', lead); return r; };
const stockOf = (w, code) => w.cell('Codici', w.rowOf('Codici', 'Codice', code), 'Giacenza');
let sender = 0;
const order = (items, extra = {}) => ({ type: 'order', locale: 'en', elapsed_ms: 9000, website: '', consent: true, customer: { company: 'Lab', name: 'Ann', email: `ann${sender++}@example.com`, phone: '+39 02 1', zip: '00100', vat: '05098440968' }, notes: 'Leave at the door', items: items.map(([code, qty]) => ({ code, name: 'Item', variant: 'v', qty, note: '', price_eur: 1 })), ...extra });
const daily = (w) => w.g.controlloGiornaliero({ triggerUid: w.triggers.find((t) => t.getHandlerFunction() === 'controlloGiornaliero').getUniqueId() });

test('configura twice changes nothing the second time', () => {
  const w = ready();
  w.set('Codici', 2, 'Giacenza', 7);
  w.g.configura();
  const before = w.dump(), protections = w.sheets.map((s) => s.protections.length), rules = w.sheets.map((s) => s.conditional.length);
  w.g.configura();
  assert.equal(w.dump(), before);
  assert.deepEqual(w.sheets.map((s) => s.protections.length), protections);
  assert.deepEqual(w.sheets.map((s) => s.conditional.length), rules);
  assert.equal(w.triggers.length, 2);
  assert.ok(w.sheets.every((s) => s.protections.every((p) => p.warningOnly)));
  assert.deepEqual(w.sheets.map((s) => s.name).sort(), ['Azienda', 'Cambi', 'Codici', 'Guida elastomeri', 'Impostazioni', 'Inizio', 'Materiali', 'Movimenti', 'Paesi', 'Prodotti', 'Richieste', 'Righe', 'Sconti', 'Spedizioni', 'Testi', 'Testimonianze', 'Traduzioni']);
});

test('every header cell has a note', () => {
  const w = ready();
  for (const name of ['Prodotti', 'Codici', 'Sconti', 'Spedizioni', 'Paesi', 'Impostazioni', 'Movimenti', 'Azienda', 'Testi', 'Traduzioni', 'Guida elastomeri', 'Materiali', 'Testimonianze', 'Cambi']) {
    const s = w.sheet(name);
    for (let c = 1; c <= s.getLastColumn(); c++) assert.ok(s.notes.get(`1,${c}`), `${name} column ${c}`);
  }
});

test('columns are added to a Richieste tab from before the update, data kept', () => {
  const w = makeWorld();
  const old = w.g.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Richieste');
  old.getRange(1, 1, 1, 3).setValues([['ID', 'Data', 'Tipo']]);
  old.getRange(2, 1, 1, 3).setValues([['A-1', 'x', 'order']]);
  w.g.configura();
  assert.equal(w.cell('Richieste', 2, 'ID'), 'A-1');
  assert.equal(w.col('Richieste', 'Scaricato'), old.getLastColumn());
});

test('import then export gives the same data back', () => {
  const w = ready();
  const out = w.get({ q: 'export' });
  assert.equal(out.ok, true);
  for (const k of ['settings', 'products', 'variants', 'tiers']) assert.deepEqual(out[k], SEED[k], k);
  assert.deepEqual(out.shipping.rates, SEED.shipping.rates);
  assert.deepEqual(out.shipping.countries, SEED.shipping.countries);
  assert.deepEqual(out.shipping.services, SEED.shipping.services);
  assert.deepEqual(out.shipping.eu.sort(), SEED.shipping.eu.slice().sort());
  assert.deepEqual(out.images, []);
  assert.deepEqual(plain(w.g.controllaDati()), []);
});

test('import, export and check work on every code of the real catalogue', () => {
  const [head, ...lines] = readFileSync(new URL('../../src/data/variants.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(';'));
  const text = ['product', 'code', 'group', 'label'];
  const variants = lines.map((l) => Object.fromEntries(head.map((h, i) => [h, text.includes(h) ? l[i] : l[i] ? Number(l[i]) : null])));
  const w = makeWorld();
  w.respond = () => ({ code: 200, body: JSON.stringify({ ...SEED, tiers: [SEED.tiers[0]], variants, products: [...new Set(variants.map((v) => v.product))].map((s, i) => product(s, 'tubing', i)) }) });
  w.g.importaDalSito();
  assert.deepEqual(w.get({ q: 'export' }).variants, variants);
  assert.deepEqual(plain(w.g.controllaDati()), []);
});

test('importing again asks first and keeps stock and picture names', () => {
  const w = ready();
  track(w, '010305', 12, 3, 9);
  w.set('Prodotti', w.rowOf('Prodotti', 'Identificativo', 'tubo-a'), 'Foto', 'a.jpg');
  w.set('Codici', w.rowOf('Codici', 'Codice', '010305'), 'Prezzo (EUR)', 1);
  w.answer = 'NO';
  w.g.importaDalSito();
  assert.equal(w.cell('Codici', w.rowOf('Codici', 'Codice', '010305'), 'Prezzo (EUR)'), 1);
  w.answer = 'YES';
  w.g.importaDalSito();
  const r = w.rowOf('Codici', 'Codice', '010305');
  assert.deepEqual(['Prezzo (EUR)', 'Giacenza', 'Scorta minima', 'Giorni di riordino'].map((h) => w.cell('Codici', r, h)), [9.99, 12, 3, 9]);
  assert.equal(w.cell('Prodotti', 2, 'Foto'), 'a.jpg');
});

test('a failed import leaves the sheet alone', () => {
  const w = ready();
  const cells = JSON.stringify([...w.sheet('Codici').cells]);
  w.respond = () => ({ code: 404, body: 'no' });
  w.g.importaDalSito();
  assert.equal(JSON.stringify([...w.sheet('Codici').cells]), cells);
  assert.match(w.alerts.at(-1).text, /non è cambiato/);
});

test('a column moved by hand is still read', () => {
  const w = ready();
  const s = w.sheet('Codici'), a = w.col('Codici', 'Giacenza'), b = w.col('Codici', 'Peso (g)');
  track(w, '010305', 4);
  const n = s.getLastRow(), left = s.getRange(1, a, n, 1).getValues(), right = s.getRange(1, b, n, 1).getValues();
  s.getRange(1, a, n, 1).setValues(right);
  s.getRange(1, b, n, 1).setValues(left);
  w.cache.clear();
  assert.deepEqual(w.get({ q: 'stock' }).stock, { '010305': [4, null] });
  assert.deepEqual(w.get({ q: 'export' }).variants, SEED.variants);
});

test('GET: default answer, not configured, stock', () => {
  const empty = makeWorld();
  assert.deepEqual(JSON.parse(empty.g.doGet().body), { ok: true, service: 'ascenso-requests' });
  assert.deepEqual(empty.get({}), { ok: true, service: 'ascenso-requests' });
  assert.deepEqual(empty.get({ q: 'export' }), { ok: false, error: 'not_configured' });
  empty.g.configura();
  assert.deepEqual(empty.get({ q: 'export' }), { ok: false, error: 'not_configured' });
  const w = ready();
  track(w, '010305', 12, '', 9);
  track(w, '36', -2);
  track(w, '4001B', 'boh');
  assert.deepEqual(w.get({ q: 'stock' }).stock, { '010305': [12, 9], 36: [0, null] });
  assert.ok(w.cache.has('stock'));
  w.type('Codici', w.rowOf('Codici', 'Codice', '010305'), 'Giacenza', 11);
  assert.deepEqual(w.get({ q: 'stock' }).stock['010305'], [11, 9]);
});

test('images: only files named in the sheet are served', () => {
  const w = ready();
  w.file('file-aaaaaaaaaa', 'a.draft.jpg');
  w.file('file-bbbbbbbbbb', 'B.png', 'image/png');
  w.file('file-secret0000', 'segreto.jpg');
  w.set('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Cartella immagini'), 'Valore', 'https://drive.google.com/drive/folders/folder12345?usp=sharing');
  w.set('Prodotti', 2, 'Foto', 'a.draft.jpg');
  w.set('Prodotti', 3, 'Disegno', 'https://drive.google.com/file/d/file-bbbbbbbbbb/view');
  assert.deepEqual(w.get({ q: 'image', id: 'file-secret0000' }), { ok: false, error: 'not_found' });
  assert.deepEqual(w.get({ q: 'export' }).images, [
    { slug: 'tubo-a', kind: 'photo', draft: true, id: 'file-aaaaaaaaaa', name: 'a.draft.jpg', mime: 'image/jpeg', size: 3, updated: 1000 },
    { slug: 'tappo-b', kind: 'illustration', draft: false, id: 'file-bbbbbbbbbb', name: 'B.png', mime: 'image/png', size: 3, updated: 1001 },
  ]);
  assert.deepEqual(w.get({ q: 'image', id: 'file-aaaaaaaaaa' }), { ok: true, name: 'a.draft.jpg', mime: 'image/jpeg', size: 3, base64: 'AQID' });
  assert.deepEqual(w.get({ q: 'image', id: 'file-secret0000' }), { ok: false, error: 'not_found' });
  assert.deepEqual(w.get({ q: 'image' }), { ok: false, error: 'not_found' });
  w.set('Prodotti', 2, 'Foto', 'manca.jpg');
  assert.match(w.g.controllaDati()[0].text, /manca\.jpg/);
});

test('the data check names tab and row of each problem', () => {
  const w = ready();
  const seen = () => plain(w.g.controllaDati()).map((p) => `${p.tab} ${p.row} ${p.text}`).join('\n');
  w.set('Codici', 3, 'Codice', '010305');
  w.set('Codici', 4, 'Prodotto', 'non-esiste');
  w.set('Codici', 5, 'Prezzo (EUR)', 'dodici');
  w.set('Prodotti', 2, 'Prodotti collegati', 'fantasma');
  w.set('Paesi', 3, 'Zona', 'marte');
  w.set('Spedizioni', 3, 'Fino a kg', 2);
  w.set('Sconti', 2, 'Sconto (%)', 0.05);
  w.set('Sconti', 3, 'Da quantità', 0);
  const text = seen();
  for (const re of [/Codici 3 .*010305 è già presente alla riga 2/, /Codici 4 .*"non-esiste" non esiste/, /Codici 5 Prezzo \(EUR\): "dodici" non è un numero/, /Prodotti 2 .*fantasma/,
    /Paesi 3 .*marte/, /Spedizioni 3 il peso deve/, /Sconti 2 .*scrivere 5/, /Sconti 3 Da quantità/]) assert.match(text, re);
  assert.equal(text.split('\n').length, 8);
});

test('order: saved, both emails sent, codes and postcode keep their zeros', () => {
  const w = ready();
  const reply = w.post(order([['010305', 2]], { shipping: { country: 'FR', country_name: 'France', service: 'express', estimate_eur: 47.21, days: [1, 3], weight_g: 400, test: true } }));
  assert.equal(reply.ok, true);
  assert.match(reply.id, /^A-20270110-0001$/);
  const cell = (h) => w.cell('Richieste', 2, h);
  assert.deepEqual([cell('Tipo'), cell('Stato'), cell('Scaricato'), cell('CAP'), cell('P.IVA'), cell('Telefono'), cell('Sped. tempi'), cell('Sped. giorni')], ['order', 'Nuova', '', '00100', '05098440968', '+39 02 1', 'Espresso', '1-3']);
  assert.equal(w.cell('Righe', 2, 'Codice'), '010305');
  assert.equal(w.mails.length, 2);
  assert.equal(w.mails[0].to, 'commerciale@ascenso.it');
  assert.match(w.mails[1].body, /prices, availability[\s\S]*2 × 010305 Item[\s\S]*Your notes:\nLeave at the door/);
  assert.equal(w.cell('Inizio', w.rowOf('Inizio', 'Ascenso: gestione del sito', 'Richieste da confermare'), ''), '1');
});

test('request numbers are not reused after a row is deleted', () => {
  const w = makeWorld();
  const a = w.post(order([['1', 1]])), b = w.post(order([['1', 1]]));
  const s = w.sheet('Richieste');
  s.getRange(2, 1, 1, s.getLastColumn()).setValues(s.getRange(3, 1, 1, s.getLastColumn()).getValues());
  s.getRange(3, 1, 1, s.getLastColumn()).clearContent();
  const c = w.post(order([['1', 1]]));
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
});

test('contact: own wording and a copy of the message, in every language', () => {
  for (const [locale, heading] of Object.entries({ it: 'Il vostro messaggio', en: 'Your message', fr: 'Votre message', de: 'Ihre Nachricht', es: 'Su mensaje', ko: '보내신 메시지' })) {
    const w = makeWorld();
    const reply = w.post({ type: 'contact', locale, elapsed_ms: 9000, consent: true, customer: { name: 'Ann', email: 'ann@example.com' }, reason: 'Motivo X', notes: 'Riga uno\nriga due', items: [] });
    assert.match(reply.id, /^C-/);
    const { body, to } = w.mails[1];
    assert.equal(to, 'ann@example.com');
    assert.ok(body.includes(`${heading}:\nRiga uno\nriga due`), locale);
    assert.ok(body.includes('Motivo X') && body.includes(reply.id));
    assert.doesNotMatch(body, /disponibil|availab|disponibilité|Verfügbar|재고/);
  }
});

test('spam checks still refuse', () => {
  const w = makeWorld();
  assert.equal(w.post(order([['1', 1]], { elapsed_ms: 10 })).error, 'too_fast');
  assert.deepEqual(w.post(order([['1', 1]], { website: 'x' })), { ok: true, id: '' });
  assert.equal(w.post(order([])).error, 'empty');
  const same = order([['1', 1]]);
  assert.equal(w.post(same).ok, true);
  assert.equal(w.post(same).error, 'too_many');
  assert.equal(w.rows('Richieste').length, 1);
});

test('confirm unloads once, cancel puts back, both logged; an incoming order changes nothing', () => {
  const w = ready();
  track(w, '010305', 10);
  w.post(order([['010305', 4], ['010305', 1], ['36', 2]]));
  assert.equal(stockOf(w, '010305'), 10);
  w.type('Richieste', 2, 'Stato', 'Confermata');
  w.type('Richieste', 2, 'Stato', 'Confermata');
  assert.equal(stockOf(w, '010305'), 5);
  assert.equal(stockOf(w, '36'), '');
  assert.ok(w.cell('Richieste', 2, 'Scaricato'));
  w.type('Richieste', 2, 'Stato', 'Annullata');
  w.type('Richieste', 2, 'Stato', 'Annullata');
  assert.equal(stockOf(w, '010305'), 10);
  assert.equal(w.cell('Richieste', 2, 'Scaricato'), '');
  assert.deepEqual(w.rows('Movimenti').map((r) => r.slice(1)), [['010305', -5, 5, 'Ordine confermato', 'A-20270110-0001'], ['010305', 5, 10, 'Ordine annullato', 'A-20270110-0001']]);
  w.type('Richieste', 2, 'Stato', 'Confermata');
  w.type('Richieste', 2, 'Stato', 'Annullata');
  assert.equal(stockOf(w, '010305'), 10);
});

test('request lines from before codes were text still find their code', () => {
  const w = ready();
  track(w, '010305', 10);
  w.post(order([['010305', 1]]));
  w.sheet('Righe').cells.set(`2,${w.col('Righe', 'Codice')}`, 10305);
  w.type('Richieste', 2, 'Stato', 'Confermata');
  assert.equal(stockOf(w, '010305'), 9);
});

test('stock typed by hand is logged', () => {
  const w = ready();
  w.type('Codici', 2, 'Giacenza', 8);
  w.type('Codici', 2, 'Giacenza', 6);
  assert.deepEqual(w.rows('Movimenti').map((r) => [r[2], r[3]]), [[8, 8], [-2, 6]]);
});

test('restock alert: right codes, no repeat within a week unless stock changes', () => {
  const w = ready();
  track(w, '010305', 3, 5);
  track(w, '010306', 100, 5);
  track(w, '4001B', 100, '', 30);
  w.post(order([['4001B', 60]]));
  w.type('Richieste', 2, 'Stato', 'Confermata'); // 40 left, 60 in 90 days: 60 days of cover, needs 37
  w.mails.length = 0;
  daily(w);
  assert.equal(w.mails.length, 1);
  assert.match(w.mails[0].body, /010305/);
  assert.doesNotMatch(w.mails[0].body, /4001B|010306/);
  const r = w.rowOf('Codici', 'Codice', '4001B');
  assert.deepEqual(['Venduti in 90 giorni', 'Giorni di copertura', 'Stato scorte'].map((h) => w.cell('Codici', r, h)), [60, 60, 'OK']);
  assert.equal(w.cell('Codici', w.rowOf('Codici', 'Codice', '010305'), 'Giorni di copertura'), '');

  w.now += 86400000;
  daily(w);
  assert.equal(w.mails.length, 1);
  w.set('Codici', r, 'Giacenza', 20); // 30 days of cover
  daily(w);
  assert.equal(w.mails.length, 2);
  assert.match(w.mails[1].body, /4001B/);
  assert.doesNotMatch(w.mails[1].body, /010305/);
  w.now += 7 * 86400000;
  daily(w);
  assert.match(w.mails[2].body, /010305[\s\S]*4001B/);
  w.now += 90 * 86400000;
  daily(w);
  assert.equal(w.cell('Codici', r, 'Venduti in 90 giorni'), '');
});

test('publish: right request, refused with problems or without a key, key never shown', () => {
  const w = ready();
  w.fetches.length = 0;
  assert.match(w.g.pubblica().message, /chiave di GitHub/);
  assert.equal(w.fetches.length, 0);
  w.props.GITHUB_TOKEN = 'secret-token';
  assert.equal(w.g.pubblica().ok, true);
  const { url, options } = w.fetches[0];
  assert.equal(url, 'https://api.github.com/repos/ascenso-it/ascenso-it.github.io/actions/workflows/deploy-pages.yml/dispatches');
  assert.deepEqual([options.method, options.payload, options.headers.Authorization], ['post', '{"ref":"main"}', 'Bearer secret-token']);
  const reply = (run) => { w.respond = () => ({ code: 200, body: JSON.stringify({ workflow_runs: [run] }) }); return w.g.statoPubblicazione(); };
  assert.match(reply({ created_at: '2027-01-01T00:00:00Z', status: 'completed', conclusion: 'success' }), /sta per partire/);
  assert.match(reply({ created_at: '2027-01-10T09:00:05Z', status: 'in_progress' }), /in corso/);
  assert.match(reply({ created_at: '2027-01-10T09:00:05Z', status: 'completed', conclusion: 'success' }), /riuscita/);
  assert.match(reply({ created_at: '2027-01-10T09:00:05Z', status: 'completed', conclusion: 'failure', html_url: 'https://x' }), /non è riuscita/);
  w.respond = () => { throw new Error('failed with Bearer secret-token'); };
  assert.equal(w.g.pubblica().ok, false);
  w.set('Codici', 3, 'Codice', '010305');
  w.fetches.length = 0;
  assert.match(w.g.pubblica().message, /Codici, riga 3/);
  assert.equal(w.fetches.length, 0);
  assert.doesNotMatch(JSON.stringify([w.logs, w.alerts, w.toasts, w.g.pannello('home'), w.g.pannello('state')]), /secret-token/);
});

test('test stock only while the data is declared a test, and flagged afterwards', () => {
  const w = ready();
  w.g.giacenzeDiProva();
  assert.equal(stockOf(w, '010306'), 3);
  w.set('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Dati di prova'), 'Valore', 'No');
  assert.match(w.g.controllaDati()[0].text, /ancora quella di prova/);
  const before = w.dump();
  w.g.giacenzeDiProva();
  assert.equal(w.dump(), before);
});

test('a second person running configura does not double the automatic checks', () => {
  const w = ready();
  const first = w.triggers;
  w.triggers = []; w.runner = w.active = 'paola@example.com';
  assert.match(w.g.configura(), /owner@example\.com/);
  assert.equal(w.triggers.length, 0);
  w.g.menuAutomazioni();
  assert.equal(w.triggers.length, 2);
  w.triggers = first; w.runner = 'owner@example.com';
  w.mails.length = 0;
  track(w, '010305', 0, 5);
  daily(w);
  assert.equal(w.mails.length, 0);
});

// ---- panel and access ----

const strangers = { anonymous: { active: '' }, 'signed-in non-editor': { active: 'someone@example.com' }, 'person who cannot open the sheet': { active: 'paola@example.com', canOpen: false } };

for (const [who, state] of Object.entries(strangers)) {
  test(`panel is refused to ${who}, as plain text without google.script.run`, () => {
    const w = Object.assign(ready(), state);
    const page = w.g.doGet({ parameter: { q: 'panel' } });
    assert.equal(page.kind, 'text');
    assert.equal(page.mime, 'text');
    assert.match(page.body, /non è disponibile qui/);
    assert.ok(page.body.length < 250);
  });

  test(`every function a page could call refuses ${who}`, () => {
    const w = ready();
    track(w, '010305', 10);
    w.post(order([['010305', 1]]));
    w.props.GITHUB_TOKEN = 'secret-token';
    Object.assign(w, state);
    const before = w.dump();
    const open = ['doGet', 'doPost', 'onOpen'], triggers = ['alModifica', 'controlloGiornaliero'];
    const names = Object.keys(w.g).filter((n) => typeof w.g[n] === 'function' && !n.endsWith('_') && n !== 'Date');
    assert.ok(names.length > 20);
    for (const n of names.filter((x) => !open.includes(x))) {
      for (const args of [[], ['publish'], ['requests'], ['decide', { id: 'A-20270110-0001', status: 'Confermata' }], ['move', { code: '010305', qty: 1, kind: 'carico' }], [{ triggerUid: '1', range: {} }]]) {
        if (triggers.includes(n)) assert.equal(w.g[n](...args), undefined, n);
        else assert.throws(() => w.g[n](...args), /Non autorizzato/, n);
      }
    }
    assert.equal(w.dump(), before);
  });
}

test('the public answers still work for an anonymous visitor', () => {
  const w = ready();
  w.active = '';
  assert.equal(w.get({ q: 'stock' }).ok, true);
  assert.equal(w.get({ q: 'export' }).ok, true);
  assert.equal(w.post(order([['010305', 1]])).ok, true);
});

test('an editor gets the panel, on the phone and in the sidebar', () => {
  const w = ready();
  w.active = 'Paola@Example.com';
  const page = w.g.doGet({ parameter: { q: 'panel' } });
  assert.equal(page.kind, 'html');
  assert.match(page.meta.viewport, /width=device-width/);
  w.g.apriPannello();
  assert.equal(w.sidebars[0].body, page.body);
  const script = page.body.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  for (const [, id] of script.matchAll(/\$\('([a-z]+)'\)/g)) assert.ok(page.body.includes(`id="${id}"`), id);
});

test('every menu item points to an existing function', () => {
  const w = ready();
  w.g.onOpen();
  assert.ok(w.menu.length >= 12);
  for (const n of w.menu) assert.equal(typeof w.g[n], 'function', n);
});

test('panel: search, load, unload and count stock, all logged', () => {
  const w = ready();
  w.active = 'paola@example.com';
  assert.deepEqual(plain(w.g.pannello('search', 'tubo 5,5').items).map((i) => [i.code, i.stock]), [['010305', null]]);
  assert.equal(w.g.pannello('search', '36').items[0].code, '36');
  assert.equal(w.g.pannello('move', { code: '010305', qty: '3', kind: 'scarico' }).ok, false);
  assert.equal(w.g.pannello('move', { code: '010305', qty: '20', kind: 'conta' }).ok, true);
  assert.equal(w.g.pannello('move', { code: '010305', qty: '5', kind: 'carico', note: 'fornitore' }).ok, true);
  w.get({ q: 'stock' });
  assert.equal(w.g.pannello('move', { code: '010305', qty: '2', kind: 'scarico' }).ok, true);
  assert.deepEqual(w.get({ q: 'stock' }).stock['010305'], [23, null]);
  for (const bad of [{ code: 'x', qty: 1, kind: 'carico' }, { code: '010305', qty: 'due', kind: 'carico' }, { code: '010305', qty: -1, kind: 'carico' }, { code: '010305', qty: 1, kind: 'toString' }, null]) assert.equal(w.g.pannello('move', bad).ok, false);
  assert.deepEqual(w.rows('Movimenti').map((r) => [r[1], r[2], r[3], r[4]]), [['010305', 20, 20, 'Conta di magazzino'], ['010305', 5, 25, 'Carico: fornitore'], ['010305', -2, 23, 'Scarico']]);
});

test('panel: list and confirm a request, no double unload, cancel later in the sheet', () => {
  const w = ready();
  track(w, '010305', 10);
  const a = w.post(order([['010305', 4]])).id, b = w.post(order([['010305', 1]])).id;
  w.active = 'paola@example.com';
  const list = plain(w.g.pannello('requests'));
  assert.deepEqual(list.items.map((i) => [i.id, i.who, i.lines[0].code, i.lines[0].qty, i.lines[0].stock]), [[a, 'Lab, Ann', '010305', 4, 10], [b, 'Lab, Ann', '010305', 1, 10]]);
  assert.equal(w.g.pannello('decide', { id: a, status: 'Evasa' }).ok, false);
  assert.equal(w.g.pannello('decide', { id: a, status: 'Confermata' }).ok, true);
  assert.equal(w.g.pannello('decide', { id: a, status: 'Confermata' }).ok, false);
  w.type('Richieste', 2, 'Stato', 'Confermata');
  assert.equal(stockOf(w, '010305'), 6);
  assert.equal(w.g.pannello('decide', { id: b, status: 'Annullata' }).ok, true);
  assert.equal(stockOf(w, '010305'), 6);
  assert.equal(w.g.pannello('home').requests, 0);
  w.type('Richieste', 2, 'Stato', 'Annullata');
  assert.equal(stockOf(w, '010305'), 10);
  assert.deepEqual(w.rows('Movimenti').map((r) => [r[2], r[5]]), [[-4, a], [4, a]]);
});

test('order line: list price kept only when a quantity discount lowered the price', () => {
  const w = ready();
  const body = order([['010305', 10], ['010306', 1]]);
  body.items[0].price_eur = 9.49; body.items[0].list_eur = 9.99;
  body.items[1].price_eur = 9.99; body.items[1].list_eur = 9.99;
  assert.equal(w.post(body).ok, true);
  assert.deepEqual([w.cell('Righe', 2, 'Prezzo EUR'), w.cell('Righe', 2, 'Listino EUR')], [9.49, 9.99]);
  assert.deepEqual([w.cell('Righe', 3, 'Prezzo EUR'), w.cell('Righe', 3, 'Listino EUR')], [9.99, '']);
});

test('sender address: used only when it is a "Send mail as" address of the account, never loses a message', () => {
  const sent = (w) => w.mails.map((m) => [m.via ?? 'mail', m.from ?? '', m.to]);
  // not set: as before
  let w = ready();
  assert.equal(w.post(order([['010305', 1]])).ok, true);
  assert.deepEqual(sent(w).map((m) => m.slice(0, 2)), [['mail', ''], ['mail', '']]);
  // set and configured in Gmail: both messages leave from it, reply-to and layout kept
  w = ready();
  w.props.SENDER_EMAIL = ' Commerciale@Ascenso.it ';
  w.aliases = ['commerciale@ascenso.it'];
  const body = order([['010305', 1]]);
  assert.equal(w.post(body).ok, true);
  assert.deepEqual(sent(w), [['gmail', 'commerciale@ascenso.it', 'commerciale@ascenso.it'], ['gmail', 'commerciale@ascenso.it', body.customer.email]]);
  assert.equal(w.mails[0].replyTo, body.customer.email);
  assert.ok(w.mails[0].htmlBody.includes('010305'));
  assert.equal(w.mails[1].replyTo, 'commerciale@ascenso.it');
  assert.equal(w.mails[1].name, 'Ascenso Articoli Tecnici');
  // set but not configured in Gmail, or Gmail failing: still sent, from the account
  for (const broken of [{ aliases: [] }, { aliases: ['commerciale@ascenso.it'], gmailDown: true }]) {
    w = ready();
    w.props.SENDER_EMAIL = 'commerciale@ascenso.it';
    Object.assign(w, broken);
    assert.equal(w.post(order([['010305', 1]])).ok, true);
    assert.deepEqual(sent(w).map((m) => m.slice(0, 2)), [['mail', ''], ['mail', '']]);
  }
});

test('test stock fills every code that has none and leaves the others', () => {
  const w = ready();
  track(w, '010305', 7, 2, 4);
  w.g.giacenzeDiProva();
  const codes = SEED.variants.map((v) => v.code);
  assert.ok(codes.every((c) => typeof stockOf(w, c) === 'number'));
  const r = w.rowOf('Codici', 'Codice', '010305');
  assert.deepEqual(['Giacenza', 'Scorta minima', 'Giorni di riordino'].map((h) => w.cell('Codici', r, h)), [7, 2, 4]);
  const other = w.rowOf('Codici', 'Codice', '010306');
  assert.deepEqual(['Scorta minima', 'Giorni di riordino'].map((h) => w.cell('Codici', other, h)), [5, 10]);
});

test('pictures: copied from the site into Drive once, named in the sheet, then served to the build', () => {
  const w = ready();
  const pictures = [
    { slug: 'tubo-a', kind: 'photo', draft: true, name: 'tubo-a.photo.draft.jpg' },
    { slug: 'tubo-a', kind: 'photo', draft: false, name: 'tubo-a.photo.png' },
    { slug: 'tappo-b', kind: 'illustration', draft: true, name: 'tappo-b.illustration.draft.jpg' },
    { slug: 'tappo-b', kind: 'photo', draft: true, name: 'tappo-b.photo.draft.webp' },
    { slug: 'tubo-a', kind: 'photo', draft: false, name: '../../secret.photo.jpg' },
    { slug: 'non-esiste', kind: 'photo', draft: false, name: 'non-esiste.photo.jpg' },
  ];
  w.respond = (url) => {
    if (url.endsWith('/data/seed.json')) return { code: 200, body: JSON.stringify({ ...SEED, pictures }) };
    if (url.endsWith('tappo-b.photo.draft.webp')) return { code: 404, body: '' };
    return { code: 200, body: '', bytes: [1, 2, 3] };
  };
  w.g.copiaImmaginiDalSito();
  assert.deepEqual(w.created, ['Immagini sito Ascenso']);
  const fromSheet = () => w.cell('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Immagini solo dal foglio'), 'Valore');
  assert.equal(fromSheet(), 'No'); // one picture failed: the site keeps its own pictures
  assert.equal(w.get({ q: 'export' }).imagesManaged, false);
  assert.match(String(w.cell('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Cartella immagini'), 'Valore')), /folders\/folder12345/);
  assert.deepEqual(w.files.map((f) => [f.getName(), f.getMimeType()]).sort(), [['tappo-b.illustration.draft.jpg', 'image/jpeg'], ['tubo-a.photo.draft.jpg', 'image/jpeg'], ['tubo-a.photo.png', 'image/png']]);
  const fetched = w.fetches.map((x) => x.url).filter((u) => u.includes('raw.githubusercontent.com'));
  assert.ok(fetched.every((u) => u.startsWith('https://raw.githubusercontent.com/ascenso-it/ascenso-it.github.io/main/src/assets/products/')));
  assert.equal(fetched.length, 4);
  const row = (slug) => w.rowOf('Prodotti', 'Identificativo', slug);
  // the real picture wins over the draft of the same kind; the failed one is left empty
  assert.deepEqual([w.cell('Prodotti', row('tubo-a'), 'Foto'), w.cell('Prodotti', row('tappo-b'), 'Disegno'), w.cell('Prodotti', row('tappo-b'), 'Foto')], ['tubo-a.photo.png', 'tappo-b.illustration.draft.jpg', '']);
  assert.deepEqual(w.get({ q: 'export' }).images.map((i) => [i.slug, i.kind, i.draft, i.name]), [['tubo-a', 'photo', false, 'tubo-a.photo.png'], ['tappo-b', 'illustration', true, 'tappo-b.illustration.draft.jpg']]);
  // a second run copies only what is missing and keeps a name typed by the office
  w.set('Prodotti', row('tubo-a'), 'Foto', 'mia-foto.jpg');
  const before = w.files.length, calls = w.fetches.length;
  w.g.copiaImmaginiDalSito();
  assert.equal(w.files.length, before);
  assert.equal(w.fetches.filter((x) => x.url.includes('raw.githubusercontent.com')).length - fetched.length, 1);
  assert.ok(w.fetches.length > calls);
  assert.equal(w.cell('Prodotti', row('tubo-a'), 'Foto'), 'mia-foto.jpg');
});

test('pictures: a complete copy makes the sheet the only source of pictures', () => {
  const w = ready();
  const pictures = [{ slug: 'tubo-a', kind: 'photo', draft: true, name: 'tubo-a.photo.draft.jpg' }, { slug: 'tappo-b', kind: 'illustration', draft: true, name: 'tappo-b.illustration.draft.jpg' }];
  w.respond = (url) => (url.endsWith('/data/seed.json') ? { code: 200, body: JSON.stringify({ ...SEED, pictures }) } : { code: 200, body: '', bytes: [1, 2, 3] });
  assert.equal(w.get({ q: 'export' }).imagesManaged, false);
  w.g.copiaImmaginiDalSito();
  assert.equal(w.cell('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Immagini solo dal foglio'), 'Valore'), 'Sì');
  const out = w.get({ q: 'export' });
  assert.deepEqual([out.imagesManaged, out.images.length], [true, 2]);
});

test('pictures: a file swapped in Drive under the same name is used and counts as a change to publish', () => {
  const w = ready();
  w.props.GITHUB_TOKEN = 'x';
  w.set('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Cartella immagini'), 'Valore', 'https://drive.google.com/drive/folders/folder12345');
  w.file('file-old0000000', 'haurio.jpg', 'image/jpeg', [1, 2, 3], 5000);
  w.set('Prodotti', 2, 'Foto', 'haurio.jpg');
  const picture = () => { const i = w.get({ q: 'export' }).images[0]; return [i.id, i.size, i.updated]; };
  const changed = () => { w.cache.clear(); return w.g.pannello('home').changed; };
  assert.deepEqual(picture(), ['file-old0000000', 3, 5000]);
  assert.equal(w.g.pubblica().ok, true);
  assert.equal(changed(), false);
  // a second file with the same name, uploaded later: the newer one is the picture, and nothing is blocked
  w.file('file-new0000000', 'haurio.jpg', 'image/jpeg', [9, 9, 9, 9], 9000);
  assert.deepEqual(plain(w.g.controllaDati()), []);
  assert.deepEqual(picture(), ['file-new0000000', 4, 9000]);
  assert.equal(changed(), true);
  assert.equal(w.g.pubblica().ok, true);
  assert.equal(changed(), false);
  // the old one archived under another name: same result
  w.files.find((f) => f.getId() === 'file-old0000000').getName = () => 'haurio vecchia.jpg';
  assert.deepEqual(picture(), ['file-new0000000', 4, 9000]);
  assert.equal(changed(), false);
  // a new version of the same file (same id, same size): only the time of the last change moves
  w.files.find((f) => f.getId() === 'file-new0000000').getLastUpdated = () => new Date(12000);
  assert.deepEqual(picture(), ['file-new0000000', 4, 12000]);
  assert.equal(changed(), true);
});

test('pictures: an empty file is never published, and the copy replaces it', () => {
  const w = ready();
  w.props.GITHUB_TOKEN = 'x';
  const pictures = [{ slug: 'tubo-a', kind: 'photo', draft: true, name: 'tubo-a.photo.draft.jpg' }, { slug: 'tappo-b', kind: 'illustration', draft: true, name: 'tappo-b.illustration.draft.jpg' }];
  let empty = 1;
  w.respond = (url) => {
    if (url.endsWith('/data/seed.json')) return { code: 200, body: JSON.stringify({ ...SEED, pictures }) };
    // the first answer for this picture has no content: it is asked for again
    if (url.endsWith('tubo-a.photo.draft.jpg') && empty-- > 0) return { code: 200, body: '', bytes: [] };
    return { code: 200, body: '', bytes: [1, 2, 3] };
  };
  const live = () => w.files.filter((f) => !f.isTrashed()).map((f) => [f.getName(), f.getSize()]).sort();
  const fromSheet = () => w.cell('Impostazioni', w.rowOf('Impostazioni', 'Voce', 'Immagini solo dal foglio'), 'Valore');
  // Drive stores one of them empty: it goes to the bin, counts as failed, and the sheet does not take over the pictures
  w.emptyUploads = ['tappo-b.illustration.draft.jpg'];
  w.g.copiaImmaginiDalSito();
  assert.deepEqual(live(), [['tubo-a.photo.draft.jpg', 3]]);
  assert.equal(fromSheet(), 'No');
  // an empty file already in the folder and named in the sheet (as after the first copy on Google) stops the publish
  w.file('file-empty00000', 'tappo-b.illustration.draft.jpg', 'image/jpeg', []);
  w.set('Prodotti', w.rowOf('Prodotti', 'Identificativo', 'tappo-b'), 'Disegno', 'tappo-b.illustration.draft.jpg');
  const before = w.fetches.filter((x) => x.url.includes('/dispatches')).length;
  const res = w.g.pubblica();
  assert.equal(res.ok, false);
  assert.match(res.message, /vuoto \(0 byte\)/);
  assert.equal(w.fetches.filter((x) => x.url.includes('/dispatches')).length, before);
  assert.equal(w.get({ q: 'export' }).imagesManaged, false);
  // the next copy puts the empty one in the bin and copies it again
  w.emptyUploads = [];
  w.g.copiaImmaginiDalSito();
  assert.deepEqual(live(), [['tappo-b.illustration.draft.jpg', 3], ['tubo-a.photo.draft.jpg', 3]]);
  assert.equal(fromSheet(), 'Sì');
  assert.deepEqual(plain(w.g.controllaDati()), []);
  assert.equal(w.g.pubblica().ok, true);
});
