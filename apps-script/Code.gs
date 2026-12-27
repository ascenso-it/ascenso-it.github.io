/**
 * Ascenso: the script behind the office's Google Sheet (Extensions > Apps Script) and the website.
 *
 *  1. order requests and contact messages: the site's forms post JSON here; each one is written to the
 *     sheet, emailed to the office and confirmed to the customer (docs/order-backend.md);
 *  2. data for the site: products, prices, discounts, shipping, stock, texts, company details (docs/sheet-contract.md);
 *  3. tools for the office: the "Ascenso" menu, the panel (computer and phone), data check, automatic translation,
 *     publish (by hand or every morning), stock, restock alert.
 *
 * After pasting a new version: run configura() once, then Deploy > Manage deployments > New version, for each deployment.
 *
 * SECURITY: a page can call every function here whose name does not end in "_". Such a function must start with
 * guard_() (or check its trigger), and everything else must end in "_". apps-script/test checks this.
 */

// ==== Orders and messages from the site =========================================================

const CONFIG = {
  // Where requests are emailed. Override without editing code: Project Settings > Script properties > ORDER_EMAIL.
  // To send from a company address instead of the Google account's own, add the script property SENDER_EMAIL
  // (see sendMail_ and docs/order-backend.md).
  ORDER_EMAIL: 'commerciale@ascenso.it',
  SENDER_NAME: 'Ascenso Articoli Tecnici',
  SEND_CUSTOMER_COPY: true,
  MAX_ITEMS: 200,
  MIN_FILL_MS: 3000, // a form sent faster than this was not filled in by a person
  THROTTLE_SECONDS: 30, // one request per email address in this window
  SHEET_REQUESTS: 'Richieste',
  SHEET_LINES: 'Righe',
};

const REQUEST_HEADERS = ['ID', 'Data', 'Tipo', 'Lingua', 'Azienda', 'Nome', 'Email', 'Telefono', 'P.IVA', 'SDI/PEC', 'Indirizzo', 'CAP', 'Città', 'Paese', 'Motivo', 'Note', 'Righe', 'Unità', 'Valuta', 'Pagina',
  'Sped. paese', 'Sped. tempi', 'Sped. stima EUR', 'Sped. giorni', 'Peso stimato g',
  'Stato', 'Scaricato'];
// Speed chosen in the shipping estimate, as shown to the office.
const SPEEDS = { economy: 'Economica', standard: 'Standard', express: 'Espresso' };
// 'Prezzo EUR' is the unit price for the quantity asked; 'Listino EUR' is filled only when a quantity discount lowered it.
const LINE_HEADERS = ['ID', 'Data', 'Codice', 'Prodotto', 'Descrizione', 'Quantità', 'Nota', 'Prezzo EUR', 'Listino EUR'];
// written as plain text, or the sheet would turn "010305" into 10305
const TEXT_HEADERS = ['ID', 'Codice', 'P.IVA', 'CAP', 'Richiesta'];

// Text of the confirmation sent to the customer, in the language of the page they used.
const COPY = {
  it: { subject: 'Abbiamo ricevuto la vostra richiesta', hello: 'Buongiorno', body: 'abbiamo ricevuto la vostra richiesta n. {id}. Vi rispondiamo al più presto con prezzi, disponibilità e tempi di consegna.', items: 'Articoli richiesti', bye: 'Cordiali saluti',
    notes: 'Le vostre note', contact: { subject: 'Abbiamo ricevuto il vostro messaggio', body: 'abbiamo ricevuto il vostro messaggio (n. {id}). Vi rispondiamo al più presto.', reason: 'Motivo', message: 'Il vostro messaggio' } },
  en: { subject: 'We have received your request', hello: 'Hello', body: 'we have received your request no. {id}. We will reply shortly with prices, availability and delivery times.', items: 'Items requested', bye: 'Kind regards',
    notes: 'Your notes', contact: { subject: 'We have received your message', body: 'we have received your message (no. {id}). We will reply as soon as we can.', reason: 'Reason', message: 'Your message' } },
  fr: { subject: 'Nous avons bien reçu votre demande', hello: 'Bonjour', body: 'nous avons bien reçu votre demande n° {id}. Nous vous répondrons au plus vite avec les prix, la disponibilité et les délais de livraison.', items: 'Articles demandés', bye: 'Cordialement',
    notes: 'Vos remarques', contact: { subject: 'Nous avons bien reçu votre message', body: 'nous avons bien reçu votre message (n° {id}). Nous vous répondrons dès que possible.', reason: 'Motif', message: 'Votre message' } },
  de: { subject: 'Wir haben Ihre Anfrage erhalten', hello: 'Guten Tag', body: 'wir haben Ihre Anfrage Nr. {id} erhalten. Wir melden uns in Kürze mit Preisen, Verfügbarkeit und Lieferzeiten.', items: 'Angefragte Artikel', bye: 'Mit freundlichen Grüßen',
    notes: 'Ihre Anmerkungen', contact: { subject: 'Wir haben Ihre Nachricht erhalten', body: 'wir haben Ihre Nachricht (Nr. {id}) erhalten. Wir antworten Ihnen so bald wie möglich.', reason: 'Anliegen', message: 'Ihre Nachricht' } },
  ko: { subject: '요청이 접수되었습니다', hello: '안녕하세요', body: '요청 번호 {id}이(가) 접수되었습니다. 가격, 재고 및 납기를 확인하여 빠른 시일 내에 회신드리겠습니다.', items: '요청 품목', bye: '감사합니다',
    notes: '요청 사항', contact: { subject: '메시지가 접수되었습니다', body: '보내주신 메시지(번호 {id})가 접수되었습니다. 빠른 시일 내에 회신드리겠습니다.', reason: '문의 유형', message: '보내신 메시지' } },
  es: { subject: 'Hemos recibido su solicitud', hello: 'Buenos días', body: 'hemos recibido su solicitud n.º {id}. Le responderemos lo antes posible con precios, disponibilidad y plazos de entrega.', items: 'Artículos solicitados', bye: 'Atentamente',
    notes: 'Sus notas', contact: { subject: 'Hemos recibido su mensaje', body: 'hemos recibido su mensaje (n.º {id}). Le responderemos lo antes posible.', reason: 'Motivo', message: 'Su mensaje' } },
};

function doGet(e) {
  const q = e && e.parameter ? e.parameter.q : '';
  if (!q) return json_({ ok: true, service: 'ascenso-requests' });
  if (q === 'panel') return panelPage_();
  try {
    if (q === 'stock') return stockJson_();
    if (q === 'export') return json_(exportData_(SpreadsheetApp.getActiveSpreadsheet()));
    if (q === 'image') return json_(imageData_(SpreadsheetApp.getActiveSpreadsheet(), text_(e.parameter.id, 100)));
    return json_({ ok: false, error: 'unknown' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    // Spam checks: the hidden "website" field must be empty and the form must have taken a few seconds.
    if (text_(data.website, 10) !== '') return json_({ ok: true, id: '' });
    if (Number(data.elapsed_ms) < CONFIG.MIN_FILL_MS) return json_({ ok: false, error: 'too_fast' });

    const type = data.type === 'contact' ? 'contact' : 'order';
    const locale = COPY[data.locale] ? data.locale : 'en';
    const c = data.customer || {};
    const customer = {
      company: text_(c.company, 120), name: text_(c.name, 120), email: text_(c.email, 160).toLowerCase(), phone: text_(c.phone, 40),
      vat: text_(c.vat, 40), sdi: text_(c.sdi, 160), address: text_(c.address, 200), zip: text_(c.zip, 20), city: text_(c.city, 80), country: text_(c.country, 80),
    };
    const notes = text_(data.notes, 2000);
    const reason = text_(data.reason, 120);
    const items = (Array.isArray(data.items) ? data.items : []).slice(0, CONFIG.MAX_ITEMS).map(function (i) {
      const price = Number(i.price_eur), list = Number(i.list_eur);
      const hasPrice = i.price_eur !== null && isFinite(price);
      return {
        code: text_(i.code, 40), name: text_(i.name, 160), variant: text_(i.variant, 200), note: text_(i.note, 300),
        qty: Math.min(99999, Math.max(1, Math.floor(Number(i.qty) || 1))), price: hasPrice ? price : '',
        list: hasPrice && i.list_eur != null && isFinite(list) && list > price ? list : '',
      };
    });

    // Shipping estimate chosen on the order page (indicative: the office confirms cost and date in its reply).
    const sh = data.shipping && typeof data.shipping === 'object' ? data.shipping : null;
    const estimate = sh ? Number(sh.estimate_eur) : NaN;
    const days = sh && Array.isArray(sh.days) ? sh.days.slice(0, 2).map(Number).filter(isFinite) : [];
    const shipping = !sh || type !== 'order' ? null : {
      country: (text_(sh.country_name, 80) + ' ' + text_(sh.country, 5).toUpperCase()).trim(),
      speed: SPEEDS[sh.service] || '',
      estimate: sh.estimate_eur === null || !isFinite(estimate) || estimate < 0 ? '' : Math.round(estimate * 100) / 100,
      days: days.length === 2 ? (days[0] === days[1] ? String(days[0]) : days[0] + '-' + days[1]) : '',
      grams: isFinite(Number(sh.weight_g)) ? Math.max(0, Math.round(Number(sh.weight_g))) : '',
      test: sh.test === true,
    };

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email) || !customer.name || data.consent !== true) return json_({ ok: false, error: 'invalid' });
    if (type === 'order' && items.length === 0) return json_({ ok: false, error: 'empty' });
    if (type === 'contact' && !notes) return json_({ ok: false, error: 'invalid' });

    const cache = CacheService.getScriptCache();
    const key = 'recent:' + customer.email;
    if (cache.get(key)) return json_({ ok: false, error: 'too_many' });
    cache.put(key, '1', CONFIG.THROTTLE_SECONDS);

    const now = new Date();
    let id;
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const book = SpreadsheetApp.getActiveSpreadsheet();
      const requests = sheet_(book, CONFIG.SHEET_REQUESTS, REQUEST_HEADERS);
      // after a row is deleted the count alone would repeat a number, and stock is unloaded by request number
      const used = new Set(columnValues_(requests, 'ID').map(String));
      let n = requests.getLastRow();
      do {
        id = (type === 'order' ? 'A-' : 'C-') + Utilities.formatDate(now, 'Europe/Rome', 'yyyyMMdd') + '-' + ('000' + n).slice(-4);
        n++;
      } while (used.has(id));
      appendRows_(requests, REQUEST_HEADERS, [[id, now, type, locale, customer.company, customer.name, customer.email, customer.phone, customer.vat, customer.sdi,
        customer.address, customer.zip, customer.city, customer.country, reason, notes, items.length, text_(data.units, 12), text_(data.currency, 5), text_(data.page, 300),
        shipping ? shipping.country : '', shipping ? shipping.speed : '', shipping ? shipping.estimate : '', shipping ? shipping.days : '', shipping ? shipping.grams : '', REQUEST_STATUS[0], '']]);
      if (items.length) {
        const lines = sheet_(book, CONFIG.SHEET_LINES, LINE_HEADERS);
        appendRows_(lines, LINE_HEADERS, items.map(function (i) { return [id, now, i.code, i.name, i.variant, i.qty, i.note, i.price, i.list]; }));
      }
    } finally {
      lock.releaseLock();
    }

    // The request is already saved: a mail problem (for example the daily quota) must not lose it.
    try {
      notifyOffice_(id, type, locale, customer, reason, notes, items, shipping);
      if (CONFIG.SEND_CUSTOMER_COPY) confirmCustomer_(id, type, locale, customer, items, reason, notes);
    } catch (mailError) {
      console.error('Mail not sent for ' + id + ': ' + mailError);
    }
    try {
      updateHome_(SpreadsheetApp.getActiveSpreadsheet());
    } catch (homeError) {
      console.error('Inizio not updated: ' + homeError);
    }
    return json_({ ok: true, id: id });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function notifyOffice_(id, type, locale, customer, reason, notes, items, shipping) {
  const to = officeEmail_();
  const who = customer.company || customer.name;
  const subject = (type === 'order' ? 'Richiesta d’ordine ' : 'Messaggio dal sito ') + id + ' · ' + who;
  const facts = [
    ['Azienda', customer.company], ['Nome', customer.name], ['Email', customer.email], ['Telefono', customer.phone],
    ['Partita IVA', customer.vat], ['SDI / PEC', customer.sdi],
    ['Indirizzo', [customer.address, [customer.zip, customer.city].filter(String).join(' '), customer.country].filter(String).join(', ')],
    ['Motivo', reason], ['Lingua del cliente', locale.toUpperCase()],
    ['Spedizione (stima del sito)', shipping ? shippingText_(shipping) : ''],
  ].filter(function (f) { return f[1]; });

  const td = 'padding:6px 10px;border-bottom:1px solid #e3e5ea;text-align:left;vertical-align:top';
  let html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#14171f">' +
    '<h2 style="margin:0 0 12px">' + esc_(subject) + '</h2>' +
    '<table style="border-collapse:collapse;margin-bottom:18px">' +
    facts.map(function (f) { return '<tr><td style="' + td + ';color:#667085">' + esc_(f[0]) + '</td><td style="' + td + '">' + esc_(f[1]) + '</td></tr>'; }).join('') + '</table>';
  if (items.length) {
    html += '<table style="border-collapse:collapse;width:100%;max-width:760px"><tr>' +
      ['Q.tà', 'Codice', 'Prodotto', 'Descrizione', 'Nota'].map(function (h) { return '<th style="' + td + ';background:#f6f6f3">' + h + '</th>'; }).join('') + '</tr>' +
      items.map(function (i) {
        return '<tr><td style="' + td + '"><b>' + i.qty + '</b></td><td style="' + td + ';font-family:monospace">' + esc_(i.code || '—') + '</td><td style="' + td + '">' + esc_(i.name) +
          '</td><td style="' + td + '">' + esc_(i.variant) + '</td><td style="' + td + '">' + esc_(i.note) + '</td></tr>';
      }).join('') + '</table>';
  }
  if (notes) html += '<h3 style="margin:18px 0 6px">Note del cliente</h3><p style="white-space:pre-wrap;margin:0">' + esc_(notes) + '</p>';
  html += '<p style="color:#667085;margin-top:18px">Per rispondere al cliente basta rispondere a questa email. Registro: ' + esc_(SpreadsheetApp.getActiveSpreadsheet().getUrl()) + '</p></div>';

  const plain = [subject, ''].concat(facts.map(function (f) { return f[0] + ': ' + f[1]; }), [''],
    items.map(function (i) { return i.qty + ' × ' + (i.code ? i.code + ' ' : '') + i.name + (i.variant ? ' (' + i.variant + ')' : '') + (i.note ? ' [' + i.note + ']' : ''); }),
    notes ? ['', 'Note: ' + notes] : []).join('\n');
  sendMail_({ to: to, subject: subject, body: plain, htmlBody: html, replyTo: customer.email, name: 'Sito Ascenso' });
}

/** One line for the office: destination, speed, days, estimated cost and weight shown to the customer. */
function shippingText_(s) {
  return [s.country, s.speed, s.days ? s.days + ' gg lavorativi' : '', s.estimate === '' ? 'costo da comunicare' : 'EUR ' + Number(s.estimate).toFixed(2),
    s.grams === '' ? '' : (s.grams / 1000).toFixed(1) + ' kg', s.test ? 'VALORI DI PROVA' : ''].filter(String).join(' · ');
}

function officeEmail_() {
  return property_('ORDER_EMAIL') || CONFIG.ORDER_EMAIL;
}

/**
 * Sends one message. With the script property SENDER_EMAIL set to an address that the sending Google account has
 * under Gmail > Settings > Accounts > "Send mail as", the message leaves from that address (through the outgoing
 * server configured there, for example the company's mail provider). Otherwise, or if that fails, it leaves from
 * the Google account itself: a wrong setting must never lose a message.
 */
function sendMail_(message) {
  const from = String(property_('SENDER_EMAIL') || '').trim().toLowerCase();
  if (from) {
    try {
      const aliases = GmailApp.getAliases().map(function (a) { return String(a).trim().toLowerCase(); });
      if (aliases.indexOf(from) >= 0) {
        const options = { from: from, name: message.name };
        if (message.htmlBody) options.htmlBody = message.htmlBody;
        if (message.replyTo) options.replyTo = message.replyTo;
        GmailApp.sendEmail(message.to, message.subject, message.body || '', options);
        return;
      }
      console.warn('SENDER_EMAIL is not a "Send mail as" address of the sending account: sent from the account itself.');
    } catch (err) {
      console.error('Could not send as SENDER_EMAIL, sent from the account itself: ' + err);
    }
  }
  MailApp.sendEmail(message);
}

function confirmCustomer_(id, type, locale, customer, items, reason, notes) {
  const t = COPY[locale];
  const own = type === 'order' ? t : t.contact;
  const lines = [t.hello + ',', '', own.body.replace('{id}', id)];
  if (type === 'order' && items.length) {
    lines.push('', t.items + ':');
    items.forEach(function (i) { lines.push('  ' + i.qty + ' × ' + (i.code ? i.code + ' ' : '') + i.name + (i.variant ? ' (' + i.variant + ')' : '')); });
  }
  if (type !== 'order' && reason) lines.push('', t.contact.reason + ': ' + reason);
  if (notes) lines.push('', (type === 'order' ? t.notes : t.contact.message) + ':', notes);
  lines.push('', t.bye, CONFIG.SENDER_NAME, 'Via Privata Oslavia 17, Milano · +39 02 4221371');
  sendMail_({ to: customer.email, subject: own.subject + ' (' + id + ')', body: lines.join('\n'), replyTo: officeEmail_(), name: CONFIG.SENDER_NAME });
}

/** Returns the tab with that name, creating it or completing its header row when columns are missing. */
function sheet_(book, name, headers) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  const present = columns_(sheet);
  const missing = headers.filter(function (h) { return !present[h]; });
  if (missing.length) {
    const first = sheet.getLastColumn() + 1;
    const extra = first + missing.length - 1 - sheet.getMaxColumns();
    if (extra > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), extra);
    sheet.getRange(1, first, 1, missing.length).setValues([missing]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Position of each column by its header, so a column moved by hand is still found. */
function columns_(sheet) {
  const width = sheet.getLastColumn();
  const map = {};
  if (width) {
    sheet.getRange(1, 1, 1, width).getValues()[0].forEach(function (h, i) {
      const name = String(h).trim();
      if (name && !map[name]) map[name] = i + 1;
    });
  }
  return map;
}

function columnValues_(sheet, header) {
  const col = columns_(sheet)[header];
  const count = sheet.getLastRow() - 1;
  return col && count > 0 ? sheet.getRange(2, col, count, 1).getValues().map(function (r) { return r[0]; }) : [];
}

/** Filled rows of a log tab as objects keyed by header, plus `row`. */
function records_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const cols = columns_(sheet);
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues().map(function (cells, i) {
    const out = { row: i + 2 };
    Object.keys(cols).forEach(function (h) { out[h] = cells[cols[h] - 1]; });
    return out;
  });
}

/** Adds rows (values in the order of `headers`) below the last one, each value under its own header. */
function appendRows_(sheet, headers, rows) {
  if (!rows.length) return;
  const cols = columns_(sheet);
  const width = sheet.getLastColumn();
  const first = sheet.getLastRow() + 1;
  ensureRows_(sheet, first + rows.length - 1);
  headers.forEach(function (h) {
    if (TEXT_HEADERS.indexOf(h) >= 0) sheet.getRange(first, cols[h], rows.length, 1).setNumberFormat('@');
  });
  sheet.getRange(first, 1, rows.length, width).setValues(rows.map(function (values) {
    const line = new Array(width).fill('');
    headers.forEach(function (h, i) { line[cols[h] - 1] = cell_(values[i]); });
    return line;
  }));
}

function ensureRows_(sheet, last) {
  const extra = last - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
}

function property_(name) {
  return PropertiesService.getScriptProperties().getProperty(name) || '';
}

/** Trims a value to plain single-spaced text of limited length. */
function text_(value, max) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

/** Stops a text that starts like a formula from being run by the spreadsheet. */
function cell_(value) {
  return typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

function esc_(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor (Run > testEmail) to grant permissions and check that mail arrives. */
function testEmail() {
  guard_();
  const customer = { company: 'Prova S.r.l.', name: 'Cliente di prova', email: Session.getActiveUser().getEmail(), phone: '', vat: '', sdi: '', address: '', zip: '', city: 'Milano', country: 'Italia' };
  notifyOffice_('A-TEST', 'order', 'it', customer, '', 'Messaggio di prova.', [{ code: '2806009', name: 'Tappo Haurio', variant: 'Tipo 60 · foro 9 mm', qty: 2, note: '', price: '' }], null);
}

// ==== Who may use the office tools ==============================================================
// The public deployment runs as the owner for anyone, so "the script can open the sheet" proves nothing there:
// what counts is who is asking.

/** Address of the person asking, if signed in and owner or named editor of the sheet; otherwise "". */
function staffEmail_() {
  try {
    const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!email || !book) return '';
    const owner = book.getOwner(); // null in a shared drive
    const staff = book.getEditors().concat(owner ? [owner] : []).map(function (u) { return String(u.getEmail()).trim().toLowerCase(); });
    return staff.indexOf(email) >= 0 ? email : '';
  } catch (err) {
    return ''; // the sheet does not open for this person
  }
}

function guard_() {
  if (!staffEmail_()) throw new Error('Non autorizzato: entrare con un account Google che può modificare il foglio (aggiunto per nome tra gli editor).');
}

/** True when a trigger of this project made the call: a page cannot know the trigger's id. */
function fromTrigger_(e, handler) {
  return Boolean(e && e.triggerUid) && ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === handler && String(t.getUniqueId()) === String(e.triggerUid);
  });
}

// ==== Tabs edited by the office =================================================================
// The only place where Italian headers and the field names of docs/sheet-contract.md meet.
// `auto` columns are written by this script; everything else is typed by the office.

const REQUEST_STATUS = ['Nuova', 'Confermata', 'Evasa', 'Annullata'];
const FAMILIES = { tubing: 'Tubi', stoppers: 'Tappi', sheets: 'Lastre', tools: 'Strumenti' };
const ALL_PRODUCTS = 'Tutti'; // "*" in the contract
const STOCK_STATUS = { ok: 'OK', low: 'Da riordinare', out: 'Esaurito' };
const REASONS = { confirmed: 'Ordine confermato', cancelled: 'Ordine annullato', manual: 'Modifica a mano nel foglio', test: 'Giacenza di prova' };
const DEMAND_DAYS = 90;
const REPEAT_ALERT_DAYS = 7;
const DAY_MS = 86400000;
const TIME_ZONE = 'Europe/Rome';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const REPAIR = 'Usare il menu Ascenso > Manutenzione > Prepara o ripara il foglio.';

const TABS = {
  products: {
    name: 'Prodotti', color: '#1d4ed8', frozen: 1,
    columns: [
      { key: 'slug', header: 'Identificativo', type: 'text', width: 220, note: 'Nome breve del prodotto usato nell’indirizzo della pagina: minuscole, numeri e trattini (tappo-haurio). Non cambiarlo dopo la pubblicazione.' },
      { key: 'name', header: 'Nome', type: 'text', width: 220, note: 'Nome del prodotto come appare sul sito.' },
      { key: 'family', header: 'Famiglia', type: 'family', width: 100, note: 'Gruppo del catalogo: scegliere dal menu.' },
      { key: 'order', header: 'Ordine', type: 'num', width: 80, note: 'Posizione nel catalogo: i numeri più bassi vengono prima.' },
      { key: 'featured', header: 'In evidenza', type: 'yesno', width: 100, note: 'Sì = il prodotto compare nella pagina iniziale.' },
      { key: 'summary', header: 'Descrizione breve', type: 'text', width: 320, note: 'Una o due frasi, in italiano. Se la frase cambia, le traduzioni vanno aggiornate: avvisare chi segue il sito.' },
      { key: 'material', header: 'Materiale', type: 'text', width: 200, note: 'Materiale del prodotto.' },
      { key: 'use', header: 'Impiego', type: 'text', width: 280, note: 'A che cosa serve.' },
      { key: 'tempMin', header: 'Temperatura minima (°C)', type: 'num', signed: true, width: 120, note: 'Temperatura di lavoro minima in gradi. Lasciare vuote tutte e due le temperature se non è nota.' },
      { key: 'tempMax', header: 'Temperatura massima (°C)', type: 'num', signed: true, width: 120, note: 'Temperatura di lavoro massima in gradi.' },
      { key: 'features', header: 'Caratteristiche', type: 'list', width: 320, note: 'Una per riga. Per andare a capo nella cella: Alt + Invio (Mac: Cmd + Invio).' },
      { key: 'howto', header: 'Istruzioni d’uso', type: 'list', width: 320, note: 'Un passaggio per riga. Per andare a capo nella cella: Alt + Invio (Mac: Cmd + Invio).' },
      { key: 'related', header: 'Prodotti collegati', type: 'slugs', width: 220, note: 'Identificativi di altri prodotti da suggerire, uno per riga.' },
      { key: 'todo', header: 'Da verificare', type: 'list', width: 320, note: 'Appunti, uno per riga. Compaiono nella versione di prova del sito, che chiunque abbia l’indirizzo può aprire.' },
      { key: 'photo', header: 'Foto', type: 'text', width: 240, note: 'Nome del file nella cartella delle immagini (per esempio haurio.jpg) oppure il link di Drive. Se la foto non è quella vera del prodotto, il nome del file deve contenere .draft (haurio.draft.jpg). Per cambiare una foto non serve toccare questa cella: in Drive rinominare la vecchia (per esempio "haurio vecchia.jpg") o spostarla in un’altra cartella, caricare la nuova con lo stesso nome di prima, poi pubblicare.' },
      { key: 'illustration', header: 'Disegno', type: 'text', width: 240, note: 'Come per la foto: nome del file nella cartella delle immagini oppure link di Drive.' },
    ],
  },
  variants: {
    name: 'Codici', color: '#15803d', frozen: 1,
    columns: [
      { key: 'code', header: 'Codice', type: 'text', width: 110, note: 'Codice articolo. Ogni codice compare una volta sola. Gli zeri iniziali restano.' },
      { key: 'product', header: 'Prodotto', type: 'text', width: 220, note: 'Identificativo del prodotto, dalla scheda Prodotti: scegliere dal menu.' },
      { key: 'group', header: 'Gruppo', type: 'text', width: 180, note: 'Facoltativo: divide i codici di un prodotto in più tabelle.' },
      { key: 'label', header: 'Descrizione', type: 'text', width: 180, note: 'Facoltativo: testo libero per questa riga.' },
      { key: 'price_eur', header: 'Prezzo (EUR)', type: 'money', width: 100, note: 'Prezzo di un pezzo, IVA esclusa. Vuoto = "su richiesta". Per i decimali usare la virgola.' },
      { key: 'stock', header: 'Giacenza', type: 'num', signed: true, stock: true, width: 90, note: 'Pezzi in magazzino. Vuoto = giacenza non seguita: il sito non mostra nulla. Un numero sotto zero indica pezzi già promessi ai clienti.' },
      { key: 'minStock', header: 'Scorta minima', type: 'num', stock: true, width: 90, note: 'Quando la giacenza scende a questo numero, o sotto, arriva un avviso per email.' },
      { key: 'leadDays', header: 'Giorni di riordino', type: 'num', stock: true, width: 90, note: 'Giorni che servono per consegnare quando l’ordine supera la giacenza. Il sito li mostra al cliente.' },
      { key: 'status', header: 'Stato scorte', type: 'text', auto: true, width: 120, note: 'Scritto dal programma: OK, Da riordinare oppure Esaurito.' },
      { key: 'sold', header: 'Venduti in 90 giorni', type: 'num', auto: true, width: 90, note: 'Scritto dal programma: pezzi scaricati per ordini confermati negli ultimi 90 giorni.' },
      { key: 'cover', header: 'Giorni di copertura', type: 'num', auto: true, width: 90, note: 'Scritto dal programma: per quanti giorni basta la giacenza al ritmo degli ultimi 90 giorni. Nei primi 90 giorni di uso la stima è troppo ottimista, perché lo storico è ancora breve.' },
      { key: 'inner_mm', header: 'Ø interno (mm)', type: 'num', size: true }, { key: 'outer_mm', header: 'Ø esterno (mm)', type: 'num', size: true },
      { key: 'top_mm', header: 'Ø superiore (mm)', type: 'num', size: true }, { key: 'bottom_mm', header: 'Ø inferiore (mm)', type: 'num', size: true },
      { key: 'height_mm', header: 'Altezza (mm)', type: 'num', size: true }, { key: 'bore_mm', header: 'Foro (mm)', type: 'num', size: true },
      { key: 'a_mm', header: 'Ø A (mm)', type: 'num', size: true }, { key: 'b_mm', header: 'Altezza B (mm)', type: 'num', size: true },
      { key: 'c_mm', header: 'Ø C (mm)', type: 'num', size: true }, { key: 'd_mm', header: 'Altezza D (mm)', type: 'num', size: true },
      { key: 'size_mm', header: 'Misura (mm)', type: 'num', size: true }, { key: 'length_mm', header: 'Lunghezza (mm)', type: 'num', size: true },
      { key: 'width_mm', header: 'Larghezza (mm)', type: 'num', size: true }, { key: 'thickness_mm', header: 'Spessore (mm)', type: 'num', size: true },
      { key: 'volume_ml', header: 'Volume (ml)', type: 'num', size: true },
      { key: 'weight_g', header: 'Peso (g)', type: 'num', note: 'Peso di un pezzo in grammi (di un metro, per i tubi venduti a metro), per la stima della spedizione. Vuoto = si usa il peso predefinito delle Impostazioni.' },
      { key: 'alertAt', header: 'Ultimo avviso', type: 'date', auto: true, width: 110, note: 'Scritto dal programma: quando è partita l’ultima email di riordino per questo codice.' },
      { key: 'alertStock', header: 'Giacenza all’avviso', type: 'num', auto: true, width: 100, note: 'Scritto dal programma: giacenza al momento dell’ultimo avviso.' },
    ],
  },
  tiers: {
    name: 'Sconti', color: '#b45309', frozen: 0,
    columns: [
      { key: 'product', header: 'Prodotto', type: 'scope', width: 220, note: '"Tutti" = sconto valido per tutto il catalogo. Oppure l’identificativo di un prodotto: in quel caso valgono solo le sue righe.' },
      { key: 'code', header: 'Codice', type: 'text', width: 120, note: 'Facoltativo: sconto per un solo codice. Se un codice ha righe sue, valgono solo quelle.' },
      { key: 'minQty', header: 'Da quantità', type: 'num', width: 110, note: 'Lo sconto vale da questo numero di pezzi in su.' },
      { key: 'discountPct', header: 'Sconto (%)', type: 'num', width: 110, note: 'Scrivere 5 per il 5%, senza il segno %. Per escludere un prodotto dagli sconti: una riga con quantità 1 e sconto 0.' },
      { key: 'priceEur', header: 'Prezzo fisso (EUR)', type: 'money', width: 130, note: 'Facoltativo: prezzo di un pezzo da questa quantità in su. Se c’è, vale al posto dello sconto.' },
    ],
  },
  rates: {
    name: 'Spedizioni', color: '#7e22ce', frozen: 0,
    columns: [
      { key: 'zone', header: 'Zona', type: 'text', width: 120, note: 'Nome della zona, usato anche nella scheda Paesi.' },
      { key: 'service', header: 'Servizio', type: 'service', width: 120, note: 'Velocità di consegna: scegliere dal menu.' },
      { key: 'daysMin', header: 'Giorni (minimo)', type: 'num', width: 120, note: 'Giorni lavorativi, caso più veloce. Uguale in tutte le righe della stessa zona e servizio.' },
      { key: 'daysMax', header: 'Giorni (massimo)', type: 'num', width: 120, note: 'Giorni lavorativi, caso più lento.' },
      { key: 'upToKg', header: 'Fino a kg', type: 'num', width: 100, note: 'Peso massimo per questo prezzo. Nelle righe successive il peso deve crescere.' },
      { key: 'priceEur', header: 'Prezzo (EUR)', type: 'money', width: 120, note: 'Costo della spedizione fino a quel peso.' },
    ],
  },
  countries: {
    name: 'Paesi', color: '#7e22ce', frozen: 0,
    columns: [
      { key: 'country', header: 'Sigla', type: 'text', width: 80, note: 'Sigla di due lettere del paese (IT, DE, US).' },
      { key: 'name', header: 'Paese', type: 'text', width: 180, note: 'Nome del paese, solo per comodità: il sito usa la sigla.' },
      { key: 'zone', header: 'Zona', type: 'text', width: 120, note: 'Zona della scheda Spedizioni. Vuota = il paese non compare nella stima e il costo si dà su richiesta.' },
      { key: 'eu', header: 'Unione Europea', type: 'yesno', width: 130, note: 'No = il sito avvisa che possono esserci dazi e IVA all’importazione.' },
    ],
  },
};

// the site's other languages, in the order they are translated: english first, because the others fall back to it
const LANGS = { en: 'Inglese', fr: 'Francese', de: 'Tedesco', es: 'Spagnolo', ko: 'Coreano' };
const TEXT_KINDS = { catalog: 'Catalogo', guide: 'Guida elastomeri', testimonial: 'Testimonianza' };
const TEXT_STATE = { auto: 'Automatica', checked: 'Rivista', unused: 'Non usata' };
const MATERIAL_SECTIONS = { names: 'Nomi dei materiali', mechanical: 'Meccaniche', resistance: 'Resistenze' };
const MATERIAL_COLUMNS = 8;
const PICTURE_KINDS = { photo: 'Foto', illustration: 'Disegno' };
// where a text appears, by the first part of its key; the tab follows this order
const PAGES = {
  home: 'Pagina iniziale', catalog: 'Pagina Catalogo', family: 'Nomi delle famiglie', product: 'Pagina di un prodotto', dims: 'Nomi delle misure', pic: 'Immagini dei prodotti', stock: 'Disponibilità di magazzino',
  order: 'Modulo d’ordine', ship: 'Stima della spedizione', company: 'Pagina Azienda', dealers: 'Pagina Rivenditori', guide: 'Pagina Guida elastomeri', contact: 'Pagina Contatti', contactForm: 'Modulo di contatto',
  terms: 'Condizioni di vendita', privacy: 'Privacy e cookie', nav: 'Menu in alto', settings: 'Lingua, unità e valuta', footer: 'Fondo pagina', pdf: 'Catalogo PDF', meta: 'Titolo e descrizione per i motori di ricerca',
  draft: 'Avvisi della versione di prova', notFound: 'Pagina non trovata',
};

function langColumns_(width, note) {
  return Object.keys(LANGS).map(function (l) { return { key: l, header: LANGS[l], type: 'text', width: width, note: note }; });
}

// Tabs of the rest of the site. Each one is optional: without it, or while it is empty, the export leaves its section
// out and the site keeps what it has. `id` = written by the script but part of the data.
const SITE_TABS = {
  texts: {
    name: 'Testi', color: '#0e7490', frozen: 0,
    columns: [
      { key: 'key', header: 'Chiave', type: 'text', auto: true, id: true, width: 150, note: 'Nome interno del testo. Non cambiarlo e non cancellare la riga: il sito cerca il testo con questo nome.' },
      { key: 'where', header: 'Dove compare', type: 'text', auto: true, width: 170, note: 'Scritto dal programma: la pagina o la parte del sito in cui si trova il testo.' },
      { key: 'it', header: 'Italiano', type: 'text', width: 380, note: 'Il testo da modificare. Le parole tra parentesi graffe, per esempio {year}, le riempie il sito: lasciarle come sono. Dopo una modifica le altre lingue si traducono da sole.' },
    ].concat(langColumns_(280, 'Se è vuota, la riempie il traduttore automatico. Si può correggere a mano: resta così finché non cambia l’italiano. Le parole tra parentesi graffe restano uguali.'), [
      { key: 'pending', header: 'Da aggiornare', type: 'text', auto: true, width: 120, note: 'Scritto dal programma: lingue che non corrispondono più all’italiano e saranno tradotte di nuovo. Se le traduzioni vanno bene così come sono, svuotare questa cella.' },
      { key: 'source', header: 'Italiano tradotto', type: 'text', auto: true, width: 200, note: 'Scritto dal programma: il testo italiano da cui sono state fatte le traduzioni.' },
    ]),
  },
  translations: {
    name: 'Traduzioni', color: '#0e7490', frozen: 0,
    columns: [
      { key: 'it', header: 'Testo italiano', type: 'text', auto: true, id: true, width: 320, note: 'Scritto dal programma: arriva da Prodotti, Codici, Materiali, Guida elastomeri e Testimonianze. Per cambiarlo andare in quelle schede.' },
      { key: 'kind', header: 'Tipo', type: 'kind', auto: true, id: true, width: 130, note: 'Scritto dal programma: catalogo, guida elastomeri o testimonianza.' },
    ].concat(langColumns_(260, 'Se è vuota, la riempie il traduttore automatico. Una cella piena non viene mai cambiata dal programma.'), [
      { key: 'state', header: 'Stato', type: 'text', options: values_(TEXT_STATE), width: 120, note: 'Automatica = da controllare. Rivista = controllata da una persona (si mette da sola quando si corregge una traduzione). Non usata = il testo italiano non è più sul sito.' },
    ]),
  },
  guide: {
    name: 'Guida elastomeri', color: '#a16207', frozen: 1,
    columns: [{ key: 'fluid', header: 'Fluido', type: 'text', width: 320, note: 'Nome del fluido in italiano, una volta sola. Le traduzioni sono nella scheda Traduzioni.' }]
      .concat([['anas', 'ANAS'], ['neoprene', 'Neoprene'], ['grey', 'Grey'], ['silikone', 'Silikone'], ['viton', 'Viton']].map(function (c) {
        return { key: c[0], header: c[1], type: 'text', rating: true, width: 100, note: 'Resistenza: A eccellente, B buona, C appena sufficiente, X inadeguata, oppure due lettere con il trattino (A-B). Un trattino da solo = dato non disponibile.' };
      })),
  },
  materials: {
    name: 'Materiali', color: '#a16207', frozen: 2,
    columns: [
      { key: 'section', header: 'Tabella', type: 'section', options: values_(MATERIAL_SECTIONS), width: 150, note: 'La riga "Nomi dei materiali" contiene i titoli delle colonne. Le altre righe formano le due tabelle della guida: Meccaniche e Resistenze.' },
      { key: 'label', header: 'Proprietà', type: 'text', width: 320, note: 'Nome della proprietà in italiano.' },
    ].concat(Array.from({ length: MATERIAL_COLUMNS }, function (_, i) {
      return { key: 'm' + (i + 1), header: 'Materiale ' + (i + 1), type: 'text', material: i + 1, width: 120, note: 'Valore per il materiale scritto nella riga "Nomi dei materiali". Nelle resistenze: O ottima, B buona, S sufficiente, I insufficiente, anche con la temperatura davanti (180:O).' };
    }), [{ key: 'translate', header: 'Valori da tradurre', type: 'yesno', width: 120, note: 'Solo per la tabella Meccaniche. Sì = i valori sono parole (Nero, Trasparente) e vanno tradotti. No = sono numeri.' }]),
  },
  testimonials: {
    name: 'Testimonianze', color: '#a16207', frozen: 0,
    columns: [
      { key: 'quote', header: 'Frase del cliente', type: 'text', width: 460, note: 'Parole vere di un cliente che ha dato il consenso, in italiano e senza virgolette. Le traduzioni sono nella scheda Traduzioni. Senza righe il sito non mostra questa parte.' },
      { key: 'author', header: 'Autore', type: 'text', width: 220, note: 'Nome della persona o dell’azienda, come può comparire sul sito.' },
      { key: 'role', header: 'Ruolo', type: 'text', width: 260, note: 'Facoltativo: ruolo o azienda, in italiano.' },
    ],
  },
};

const COMPANY_TAB = 'Azienda';
// no starting values: company facts only come from the site's own data
const COMPANY = [
  { key: 'name', label: 'Nome', type: 'text', needed: true, note: 'Nome dell’azienda come appare sul sito.' },
  { key: 'shortName', label: 'Nome breve', type: 'text', needed: true, note: 'Usato dove c’è poco spazio.' },
  { key: 'legalName', label: 'Ragione sociale', type: 'text', needed: true, note: 'Nome completo registrato, usato nelle pagine legali.' },
  { key: 'founded', label: 'Anno di fondazione', type: 'num', needed: true, note: 'Quattro cifre. Il sito calcola da qui gli anni di attività.' },
  { key: 'street', label: 'Indirizzo', type: 'text', needed: true, note: 'Via e numero.' },
  { key: 'zip', label: 'CAP', type: 'text', note: 'Codice postale. Può restare vuoto.' },
  { key: 'city', label: 'Città', type: 'text', needed: true, note: 'Città della sede.' },
  { key: 'country', label: 'Paese', type: 'text', needed: true, note: 'Sigla di due lettere maiuscole: IT.' },
  { key: 'phone', label: 'Telefono', type: 'text', needed: true, note: 'Numero come si scrive in Italia.' },
  { key: 'phoneIntl', label: 'Telefono con prefisso', type: 'text', needed: true, note: 'Lo stesso numero con il prefisso internazionale davanti (+39).' },
  { key: 'fax', label: 'Fax', type: 'text', note: 'Può restare vuoto.' },
  { key: 'email', label: 'Email', type: 'text', needed: true, note: 'Indirizzo mostrato sul sito. L’indirizzo a cui arrivano le richieste d’ordine è un’altra impostazione: per cambiarlo avvisare chi segue il sito.' },
  { key: 'website', label: 'Sito', type: 'text', note: 'Indirizzo del sito senza https://.' },
  { key: 'vat', label: 'Partita IVA', type: 'text', needed: true, note: 'Solo le cifre.' },
  { key: 'rea', label: 'Numero REA', type: 'text', note: 'Può restare vuoto.' },
  { key: 'imagesDefault', label: 'Immagine mostrata per prima', type: 'picture', options: values_(PICTURE_KINDS), needed: true, note: 'Quando un prodotto ha sia la foto sia il disegno: quale si vede per prima, anche nel catalogo PDF.' },
  { key: 'currencies', label: 'Valute del sito', type: 'text', needed: true, note: 'Sigle di tre lettere separate da virgole, per esempio EUR, GBP, USD. EUR deve esserci sempre. I cambi sono nella scheda Cambi.' },
];

const RATES_TAB = 'Cambi';
const RATES_HEADERS = ['Valuta', 'Cambio BCE', 'Cambio con maggiorazione', 'Data del cambio', 'Informazioni'];
const RATES_FEED = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

const MOVE_TAB = 'Movimenti';
const MOVE_HEADERS = ['Data', 'Codice', 'Variazione', 'Nuova giacenza', 'Motivo', 'Richiesta'];
const HOME_TAB = 'Inizio';
const SETTINGS_TAB = 'Impostazioni';
const SETTINGS_HEADERS = ['Voce', 'Valore', 'Spiegazione'];

// starting values are those in the site's own data files; the import replaces them
const SETTINGS = [
  { key: 'testData', label: 'Dati di prova', type: 'yesno', start: true, note: 'Sì = prezzi, sconti e giacenze sono di prova: il sito lo dice e non può andare online in versione definitiva. Mettere No solo quando tutto è vero.' },
  { key: 'minimumEur', label: 'Ordine minimo (EUR)', type: 'num', start: 60, note: 'Importo minimo di un ordine, IVA esclusa.' },
  { key: 'fxMarkupPct', label: 'Maggiorazione cambio (%)', type: 'num', start: 0, note: 'Aggiunta agli importi mostrati in altre valute, per coprire le spese di cambio. Scrivere 2 per il 2%, senza il segno %.' },
  { key: 'shippingEnabled', label: 'Mostra stima spedizione', type: 'yesno', start: true, note: 'Sì = la pagina dell’ordine mostra il costo indicativo della spedizione.' },
  { key: 'shippingTest', label: 'Tariffe di spedizione di prova', type: 'yesno', start: true, note: 'Sì = le tariffe non sono ancora quelle del vostro corriere.' },
  { key: 'packagingGrams', label: 'Peso imballo (g)', type: 'num', start: 200, note: 'Grammi aggiunti a ogni spedizione per scatola e imballo.' },
  { key: 'defaultItemGrams', label: 'Peso articolo predefinito (g)', type: 'num', start: 100, note: 'Usato per i codici senza peso.' },
  { key: 'maxKg', label: 'Peso massimo (kg)', type: 'num', start: 30, note: 'Oltre questo peso il sito non stima: il costo si dà su richiesta.' },
  { key: 'imagesFolder', label: 'Cartella immagini', type: 'text', start: '', note: 'Link della cartella di Google Drive con foto e disegni dei prodotti.' },
  { key: 'imagesFromSheet', label: 'Immagini solo dal foglio', type: 'yesno', start: false, note: 'Sì = il sito mostra SOLO le immagini scritte nelle colonne Foto e Disegno della scheda Prodotti: un prodotto con la cella vuota resta senza immagine. No = le immagini scritte qui sostituiscono quelle del sito, le altre restano. Diventa Sì da solo quando "Copia le immagini del sito in Drive" finisce senza errori.' },
  { key: 'safetyDays', label: 'Margine di sicurezza (giorni)', type: 'num', start: 7, note: 'L’avviso di riordino arriva con questo anticipo in più rispetto ai giorni di riordino.' },
  { key: 'siteUrl', label: 'Indirizzo del sito', type: 'text', start: 'https://ascenso-it.github.io', note: 'Da qui "Importa i dati dal sito" legge i dati.' },
  { key: 'autoPublish', label: 'Pubblicazione automatica', type: 'yesno', start: false, note: 'Sì = ogni mattina, se nelle schede è cambiato qualcosa e i dati sono a posto, il sito si pubblica da solo. Se c’è qualcosa da correggere arriva un’email. No = si pubblica solo con il pulsante. Conta anche un’immagine sostituita in Drive con lo stesso nome.' },
];

const COUNTRY_NAMES = {
  IT: 'Italia', AT: 'Austria', BE: 'Belgio', BG: 'Bulgaria', HR: 'Croazia', CY: 'Cipro', CZ: 'Cechia', DK: 'Danimarca', EE: 'Estonia', FI: 'Finlandia', FR: 'Francia', DE: 'Germania',
  GR: 'Grecia', HU: 'Ungheria', IE: 'Irlanda', LV: 'Lettonia', LT: 'Lituania', LU: 'Lussemburgo', MT: 'Malta', NL: 'Paesi Bassi', PL: 'Polonia', PT: 'Portogallo', RO: 'Romania',
  SK: 'Slovacchia', SI: 'Slovenia', ES: 'Spagna', SE: 'Svezia', GB: 'Regno Unito', CH: 'Svizzera', US: 'Stati Uniti', JP: 'Giappone', SG: 'Singapore', KR: 'Corea del Sud',
};

const INSTRUCTIONS = [
  'I comandi principali sono nel pannello, con pulsanti grandi. Al computer: menu "Ascenso" in alto, poi "Apri il pannello". Al telefono: l’icona del pannello sulla schermata iniziale.',
  'Per cambiare un prezzo: scheda Codici, colonna Prezzo. Le celle bianche si possono scrivere, quelle grigie le scrive il programma.',
  'Per cambiare testi o immagini di un prodotto: scheda Prodotti. Per gli sconti sulla quantità: scheda Sconti. Per le spedizioni: schede Spedizioni e Paesi.',
  'Le modifiche arrivano sul sito solo dopo "Pubblica sul sito". Se qualcosa non va, il programma dice quale scheda e quale riga correggere, e il sito resta com’era.',
  'La giacenza è diversa: arriva sul sito da sola, in circa un minuto. Per merce arrivata o uscita usare "Aggiorna giacenza".',
  'Quando arriva un ordine: "Richieste da confermare", oppure la colonna Stato della scheda Richieste. Con Confermata i pezzi vengono tolti dalla giacenza; con Annullata, dopo, vengono rimessi.',
  'Il programma non scrive al cliente quando un ordine viene confermato o annullato: rispondere all’email della richiesta.',
  'Ogni mattina il programma controlla le scorte e, se serve, manda un’email con i codici da riordinare.',
  'In caso di errore: menu File > Cronologia delle versioni riporta il foglio a com’era prima.',
  'Per cambiare le frasi del sito: scheda Testi, colonna Italiano. Per indirizzo, telefono e valute: scheda Azienda. Per la guida: schede Guida elastomeri e Materiali.',
  'Le altre lingue si traducono da sole prima di ogni pubblicazione, o subito con "Traduci i testi nuovi". Le traduzioni si correggono nelle schede Testi e Traduzioni. Dopo una modifica a condizioni di vendita o privacy conviene far rileggere le traduzioni.',
];
const HOME_ROWS = { published: 'Ultima pubblicazione', changes: 'Modifiche da pubblicare', waiting: 'Testi da tradurre', low: 'Codici da riordinare', requests: 'Richieste da confermare', checked: 'Ultimo controllo scorte' };

// ==== Reading and writing the tabs ==============================================================

/** Number in a cell: null when empty, NaN when it is something else (text, or a date the sheet made out of "3.5"). */
function num_(value) {
  if (typeof value === 'number') return value;
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return NaN;
  const s = value.replace(/^'/, '').trim();
  if (s === '') return null;
  return /^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}

/** Same, with anything that is not a number turned into null. */
function numOrNull_(value) {
  const n = num_(value);
  return n === null || isNaN(n) ? null : n;
}

function keyOf_(labels, value) {
  const s = String(value).trim();
  const found = Object.keys(labels).filter(function (k) { return labels[k].toLowerCase() === s.toLowerCase() || k === s; });
  return found.length ? found[0] : s;
}

function fromCell_(type, value) {
  switch (type) {
    case 'num': case 'money': return num_(value);
    case 'date': return value instanceof Date ? value : null;
    case 'yesno':
      if (value === '' || value === null) return null;
      if (/^(s[iì]|true|vero|x)$/i.test(String(value).trim())) return true;
      return /^(no|false|falso)$/i.test(String(value).trim()) ? false : NaN;
    case 'list': return String(value).split('\n').map(function (s) { return s.trim(); }).filter(String);
    case 'slugs': return String(value).split(/[\s,;]+/).filter(String);
    case 'family': return keyOf_(FAMILIES, value);
    case 'service': return keyOf_(SPEEDS, value);
    case 'kind': return keyOf_(TEXT_KINDS, value);
    case 'section': return keyOf_(MATERIAL_SECTIONS, value);
    case 'picture': return keyOf_(PICTURE_KINDS, value);
    case 'scope': return keyOf_({ '*': ALL_PRODUCTS }, value);
    default: return String(value).replace(/^'/, '').trim();
  }
}

function toCell_(type, value) {
  if (value === null || value === undefined) return '';
  switch (type) {
    case 'num': case 'money': case 'date': return value;
    case 'yesno': return value ? 'Sì' : 'No';
    case 'list': case 'slugs': return value.map(function (s) { return String(s).replace(/\s*\n\s*/g, ' '); }).join('\n');
    case 'family': return FAMILIES[value] || value;
    case 'service': return SPEEDS[value] || value;
    case 'kind': return TEXT_KINDS[value] || value;
    case 'section': return MATERIAL_SECTIONS[value] || value;
    case 'picture': return PICTURE_KINDS[value] || value;
    case 'scope': return value === '*' ? ALL_PRODUCTS : value;
    // these columns are plain text already: only a formula still needs disarming
    default: return /^=/.test(String(value)) ? "'" + value : String(value);
  }
}

function headers_(tab) {
  return tab.columns.map(function (c) { return c.header; });
}

function values_(map) {
  return Object.keys(map).map(function (k) { return map[k]; });
}

/** All filled rows of a tab as { row, raw: {field: cell}, field: value … }; `missing` lists absent columns. */
function readTab_(book, tab) {
  const sheet = book.getSheetByName(tab.name);
  if (!sheet) return null;
  const cols = columns_(sheet);
  const count = sheet.getLastRow() - 1;
  const grid = count > 0 ? sheet.getRange(2, 1, count, sheet.getLastColumn()).getValues() : [];
  const rows = [];
  grid.forEach(function (cells, i) {
    const item = { row: i + 2, raw: {} };
    let filled = false;
    tab.columns.forEach(function (c) {
      const raw = cols[c.header] ? cells[cols[c.header] - 1] : '';
      item.raw[c.key] = raw;
      item[c.key] = fromCell_(c.type, raw);
      if ((!c.auto || c.id) && String(raw).trim() !== '') filled = true;
    });
    if (filled) rows.push(item);
  });
  return { sheet: sheet, cols: cols, rows: rows, missing: headers_(tab).filter(function (h) { return !cols[h]; }) };
}

/**
 * Replaces the rows of a tab. With `idKey`, a row that was already there keeps every cell the new record
 * does not mention: stock, pictures, columns added by hand.
 */
function replaceRows_(book, tab, records, idKey) {
  const sheet = sheet_(book, tab.name, headers_(tab));
  const cols = columns_(sheet);
  const width = sheet.getLastColumn();
  const count = Math.max(0, sheet.getLastRow() - 1);
  const old = {};
  if (count && idKey) {
    const column = tab.columns.filter(function (c) { return c.key === idKey; })[0];
    sheet.getRange(2, 1, count, width).getValues().forEach(function (cells) {
      old[fromCell_(column.type, cells[cols[column.header] - 1])] = cells;
    });
  }
  const grid = records.map(function (record) {
    const line = (idKey && old[record[idKey]] || new Array(width).fill('')).slice();
    tab.columns.forEach(function (c) { if (c.key in record) line[cols[c.header] - 1] = toCell_(c.type, record[c.key]); });
    return line;
  });
  if (count) sheet.getRange(2, 1, count, width).clearContent();
  if (!grid.length) return;
  ensureRows_(sheet, grid.length + 1);
  setFormats_(sheet, tab); // before the values, or "010305" becomes 10305
  sheet.getRange(2, 1, grid.length, width).setValues(grid);
}

/** Adds rows below the others; with `rank` (row cells => number) the whole tab is sorted by it, equal ranks keep their order. */
function addRows_(book, tab, records, rank) {
  if (!records.length) return;
  const sheet = sheet_(book, tab.name, headers_(tab));
  const cols = columns_(sheet), width = sheet.getLastColumn(), count = Math.max(0, sheet.getLastRow() - 1);
  let first = count + 2;
  let grid = records.map(function (record) {
    const line = new Array(width).fill('');
    tab.columns.forEach(function (c) { if (c.key in record) line[cols[c.header] - 1] = toCell_(c.type, record[c.key]); });
    return line;
  });
  if (rank && count) {
    const old = sheet.getRange(2, 1, count, width).getValues().map(function (cells) { return cells.map(function (v) { return typeof v === 'string' && /^=/.test(v) ? "'" + v : v; }); });
    grid = old.concat(grid).map(function (cells, i) { return { cells: cells, i: i, rank: rank(cells, cols) }; })
      .sort(function (a, b) { return a.rank - b.rank || a.i - b.i; }).map(function (x) { return x.cells; });
    first = 2;
  }
  ensureRows_(sheet, first + grid.length - 1);
  setFormats_(sheet, tab);
  sheet.getRange(first, 1, grid.length, width).setValues(grid);
}

function setFormats_(sheet, tab) {
  const cols = columns_(sheet);
  tab.columns.forEach(function (c) {
    const format = c.type === 'num' ? 'General' : c.type === 'money' ? '#,##0.00' : c.type === 'date' ? 'dd/mm/yyyy' : '@';
    body_(sheet, cols[c.header]).setNumberFormat(format);
  });
}

/** Settings as typed values; an empty or wrong cell gives the starting value (the data check reports it). */
function settings_(book) {
  const out = {};
  const raw = settingCells_(book);
  SETTINGS.forEach(function (s) {
    const value = raw[s.key] ? fromCell_(s.type, raw[s.key].value) : null;
    out[s.key] = value === null || value === '' || value !== value ? s.start : value;
  });
  out.siteUrl = String(property_('SITE_URL') || out.siteUrl).replace(/\/+$/, '');
  return out;
}

function settingCells_(book) {
  return keyCells_(book, SETTINGS_TAB, SETTINGS);
}

/** The "Valore" cells of a tab with one item per row, by key: { row, value }. */
function keyCells_(book, name, items) {
  const out = {};
  records_(book.getSheetByName(name)).forEach(function (r) {
    const setting = items.filter(function (s) { return s.label === String(r.Voce).trim(); })[0];
    if (setting && !out[setting.key] && 'Valore' in r) out[setting.key] = { row: r.row, value: r.Valore };
  });
  return out;
}

// ==== Data for the site (public) ================================================================

function stockJson_() {
  const cache = CacheService.getScriptCache();
  let body = cache.get('stock');
  if (!body) {
    const stock = {};
    const codes = readTab_(SpreadsheetApp.getActiveSpreadsheet(), TABS.variants);
    (codes ? codes.rows : []).forEach(function (r) {
      // below zero means pieces already promised: for a visitor that is simply none
      if (r.code && numOrNull_(r.stock) !== null) stock[r.code] = [Math.max(0, r.stock), numOrNull_(r.leadDays)];
    });
    body = JSON.stringify({ ok: true, at: new Date().toISOString(), stock: stock });
    cache.put('stock', body, 60);
  }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

/** Every tab of the catalogue and of the rest of the site, read once; a tab that does not exist is null. */
function readAll_(book) {
  const data = {};
  Object.keys(TABS).forEach(function (k) { data[k] = readTab_(book, TABS[k]); });
  Object.keys(SITE_TABS).forEach(function (k) { data[k] = readTab_(book, SITE_TABS[k]); });
  return data;
}

function exportData_(book) {
  const data = readAll_(book);
  const out = exportCells_(book, data);
  if (!out) return { ok: false, error: 'not_configured' };
  const found = findImages_(data.products.rows, settings_(book).imagesFolder);
  CacheService.getScriptCache().put('images', JSON.stringify(found.images.map(function (i) { return i.id; })), 600);
  out.images = found.images;
  // the build then removes every picture not listed. Only when the office has said so (the setting turns on once all
  // the site's pictures are in Drive): otherwise naming a first picture would take all the others off the site.
  // One that cannot be opened today must not look like one taken away either.
  out.imagesManaged = settings_(book).imagesFromSheet === true && found.images.length > 0 && !found.problems.length;
  return out;
}

/** The export without the pictures, or null before the tabs are filled. */
function exportCells_(book, data) {
  const ready = Object.keys(TABS).every(function (k) { return data[k]; }) && book.getSheetByName(SETTINGS_TAB);
  if (!ready || !data.variants.rows.length) return null;
  const s = settings_(book);
  const productOf = {};
  data.variants.rows.forEach(function (v) { productOf[v.code] = v.product; });
  return Object.assign({
    ok: true, version: 1, at: new Date().toISOString(),
    settings: {
      testData: s.testData, minimumEur: s.minimumEur, fxMarkupPct: s.fxMarkupPct, shippingEnabled: s.shippingEnabled, shippingTest: s.shippingTest,
      packagingGrams: s.packagingGrams, defaultItemGrams: s.defaultItemGrams, maxKg: s.maxKg,
    },
    products: data.products.rows.map(function (p) {
      const min = numOrNull_(p.tempMin), max = numOrNull_(p.tempMax);
      return {
        slug: p.slug, family: p.family, order: numOrNull_(p.order), featured: p.featured === true, name: p.name, summary: p.summary, material: p.material, use: p.use,
        temperature: min === null || max === null ? null : { min: min, max: max }, features: p.features, howto: p.howto, related: p.related, todo: p.todo,
      };
    }),
    variants: data.variants.rows.map(function (v) {
      const out = { product: v.product, code: v.code, group: v.group, label: v.label };
      TABS.variants.columns.forEach(function (c) { if (c.size) out[c.key] = numOrNull_(v[c.key]); });
      out.price_eur = numOrNull_(v.price_eur);
      out.weight_g = numOrNull_(v.weight_g);
      return out;
    }),
    tiers: data.tiers.rows.map(function (t) {
      const price = numOrNull_(t.priceEur), pct = numOrNull_(t.discountPct);
      return { product: t.product || productOf[t.code] || '', code: t.code, minQty: numOrNull_(t.minQty), discountPct: pct === null && price !== null ? 0 : pct, priceEur: price };
    }),
    shipping: {
      services: Object.keys(SPEEDS),
      eu: data.countries.rows.filter(function (c) { return c.eu === true; }).map(function (c) { return c.country; }),
      countries: data.countries.rows.filter(function (c) { return c.zone; }).map(function (c) { return { country: c.country, zone: c.zone }; }),
      rates: data.rates.rows.map(function (r) {
        return { zone: r.zone, service: r.service, daysMin: numOrNull_(r.daysMin), daysMax: numOrNull_(r.daysMax), upToKg: numOrNull_(r.upToKg), priceEur: numOrNull_(r.priceEur) };
      }),
    },
  }, siteSections_(book, data));
}

/** The optional sections of the contract; a tab that is missing or empty gives none. */
function siteSections_(book, data) {
  const out = {}, langs = Object.keys(LANGS);
  const rows = function (k) { return data[k] ? data[k].rows : []; };
  const site = company_(book);
  if (site) out.site = site;

  if (rows('texts').length) {
    out.ui = { it: {} };
    langs.forEach(function (l) { out.ui[l] = {}; });
    rows('texts').forEach(function (r) {
      if (!r.key) return;
      out.ui.it[r.key] = r.it; // also when empty: the site needs every key
      langs.forEach(function (l) { if (r[l] && !outdated_(r, l)) out.ui[l][r.key] = r[l]; });
    });
  }

  ['catalog', 'guide'].forEach(function (kind) {
    // a row marked "Non usata" stays in the sheet, in case its Italian text comes back, but leaves the site's files
    const list = rows('translations').filter(function (r) { return r.kind === kind && r.it && r.state !== TEXT_STATE.unused; });
    if (!list.length) return;
    out.translations = out.translations || {};
    const texts = out.translations[kind] = {};
    langs.forEach(function (l) {
      texts[l] = {};
      list.forEach(function (r) { if (r[l]) texts[l][r.it] = r[l]; });
    });
  });

  if (rows('guide').length) {
    out.guide = rows('guide').map(function (r) {
      const line = {};
      SITE_TABS.guide.columns.forEach(function (c) { line[c.key] = r[c.key]; });
      return line;
    });
  }

  if (rows('materials').length) {
    const names = materialNames_(rows('materials'));
    const table = function (section) {
      return rows('materials').filter(function (r) { return r.section === section; }).map(function (r) {
        const line = { label: r.label, values: names.map(function (_, i) { return r['m' + (i + 1)]; }) };
        if (section === 'mechanical') line.translate = r.translate === true;
        return line;
      });
    };
    out.materials = { materials: names, mechanical: table('mechanical'), resistance: table('resistance') };
  }

  // no quotes at all is a real answer, once the tab has been in use
  if (rows('testimonials').length || (data.testimonials && wasImported_('testimonials'))) {
    const other = {};
    rows('translations').forEach(function (r) { if (r.kind === 'testimonial') other[r.it] = r; });
    const texts = function (it) {
      const text = { it: it };
      langs.forEach(function (l) { if (other[it] && other[it][l]) text[l] = other[it][l]; });
      return text;
    };
    out.testimonials = rows('testimonials').map(function (r) {
      const item = { quote: texts(r.quote), author: r.author };
      if (r.role) item.role = texts(r.role);
      return item;
    });
  }
  return out;
}

/** Material names, up to the last one filled in. */
function materialNames_(rows) {
  const row = rows.filter(function (r) { return r.section === 'names'; })[0];
  const names = Array.from({ length: MATERIAL_COLUMNS }, function (_, i) { return row ? row['m' + (i + 1)] : ''; });
  while (names.length && !names[names.length - 1]) names.pop();
  return names;
}

/** Company details in the shape of the contract, or null while the tab is missing or empty. */
function company_(book) {
  const cells = keyCells_(book, COMPANY_TAB, COMPANY), out = {};
  let filled = false;
  COMPANY.forEach(function (c) {
    if (!cells[c.key]) return;
    const value = fromCell_(c.type, cells[c.key].value);
    if (value !== '' && value !== null) filled = true;
    if (c.key === 'currencies') { if (value) out.currencies = currencyList_(value); }
    else if (c.type === 'text' || (value !== null && value !== '' && value === value)) out[c.key] = value;
  });
  return filled ? out : null;
}

/** "EUR, GBP" as a list, euro first. */
function currencyList_(value) {
  const list = String(value || '').split(/[\s,;]+/).filter(String);
  return list.indexOf('EUR') > 0 ? ['EUR'].concat(list.filter(function (c) { return c !== 'EUR'; })) : list;
}

/** Finds the files named in "Foto" and "Disegno": a Drive link, or a file name in the images folder. */
function findImages_(products, folder) {
  const images = [], problems = [], wanted = [], byName = {};
  products.forEach(function (p) {
    [['photo', 'Foto'], ['illustration', 'Disegno']].forEach(function (k) { if (p[k[0]]) wanted.push({ p: p, kind: k[0], header: k[1], value: p[k[0]] }); });
  });
  const isLink = function (v) { return /^https?:\/\//i.test(v); };
  let folderOpen = true;
  if (wanted.some(function (w) { return !isLink(w.value); })) {
    try {
      const files = DriveApp.getFolderById(driveId_(folder)).getFiles();
      while (files.hasNext()) {
        const f = files.next();
        if (f.isTrashed()) continue;
        const name = f.getName().toLowerCase();
        (byName[name] = byName[name] || []).push(f);
      }
    } catch (err) {
      folderOpen = false;
      problems.push({ tab: SETTINGS_TAB, row: 0, text: '"Cartella immagini" è vuota o non si apre. Incollare il link della cartella di Google Drive con le foto.' });
    }
  }
  wanted.forEach(function (w) {
    const wrong = function (text) { problems.push({ tab: TABS.products.name, row: w.p.row, text: w.header + ': ' + text }); };
    let file = null;
    if (isLink(w.value)) {
      try { file = DriveApp.getFileById(driveId_(w.value)); if (file.isTrashed()) file = null; } catch (err) { file = null; }
      if (!file) return wrong('il link non apre un file di Google Drive. Copiare di nuovo il link del file.');
    } else {
      if (!folderOpen) return;
      const found = byName[w.value.toLowerCase()] || [];
      if (!found.length) return wrong('il file "' + w.value + '" non è nella cartella delle immagini. Controllare il nome, compresa la parte finale (.jpg, .png).');
      // two files with one name: the newer one is the replacement, the older one is waiting to be archived
      file = found.slice().sort(function (a, b) { return b.getLastUpdated().getTime() - a.getLastUpdated().getTime(); })[0];
    }
    const mime = file.getMimeType(), size = file.getSize();
    if (IMAGE_TYPES.indexOf(mime) < 0) return wrong('"' + file.getName() + '" non è un’immagine JPG, PNG o WebP.');
    if (!size) return wrong('il file "' + file.getName() + '" è vuoto (0 byte): il caricamento non è riuscito. Cancellarlo dalla cartella delle immagini e caricarlo di nuovo; se è un’immagine copiata dal sito basta usare di nuovo "Copia le immagini del sito in Drive".');
    if (size > MAX_IMAGE_BYTES) return wrong('"' + file.getName() + '" è troppo grande (massimo 15 MB).');
    // id + size + time of the last change tell the build when a picture was swapped, even under the same name
    images.push({ slug: w.p.slug, kind: w.kind, draft: /\.draft(\.|$)/i.test(file.getName()), id: file.getId(), name: file.getName(), mime: mime, size: size, updated: file.getLastUpdated().getTime() });
  });
  return { images: images, problems: problems };
}

function driveId_(value) {
  const s = String(value || '').trim();
  const m = s.match(/\/(?:d|folders)\/([-\w]{10,})/) || s.match(/[?&]id=([-\w]{10,})/) || s.match(/^([-\w]{20,})$/);
  return m ? m[1] : '';
}

/** One picture for the site build. Only files named in the sheet: the script can read the whole Drive of its owner. */
function imageData_(book, id) {
  const cached = CacheService.getScriptCache().get('images');
  let allowed = cached ? JSON.parse(cached) : null;
  if (!allowed) {
    const data = exportData_(book);
    allowed = data.ok ? data.images.map(function (i) { return i.id; }) : [];
  }
  if (!id || allowed.indexOf(id) < 0) return { ok: false, error: 'not_found' };
  const file = DriveApp.getFileById(id);
  return { ok: true, name: file.getName(), mime: file.getMimeType(), size: file.getSize(), base64: Utilities.base64Encode(file.getBlob().getBytes()) };
}

// ==== What the script remembers (script properties: the office does not see them) =================

function setProperty_(name, value) {
  PropertiesService.getScriptProperties().setProperty(name, value);
}

function wasImported_(section) {
  return property_('IMPORTED').split(',').indexOf(section) >= 0;
}

function markImported_(section) {
  if (!wasImported_(section)) setProperty_('IMPORTED', property_('IMPORTED').split(',').concat([section]).filter(String).join(','));
}

const KEYS_PER_PROPERTY = 8000; // characters: a property holds 9 KB

/** Keys the site's texts had at the last import; "=" after a key marks a text that is empty in Italian there too. */
function saveTextKeys_(it) {
  const all = Object.keys(it).map(function (k) { return k + (it[k] ? '' : '='); }).join(',');
  const parts = Math.ceil(all.length / KEYS_PER_PROPERTY);
  for (let i = 0; i < parts; i++) setProperty_('TEXT_KEYS_' + i, all.slice(i * KEYS_PER_PROPERTY, (i + 1) * KEYS_PER_PROPERTY));
  setProperty_('TEXT_KEYS', String(parts));
}

/** { key: true when its Italian text may be empty } */
function textKeys_() {
  let all = '';
  for (let i = 0; i < Number(property_('TEXT_KEYS') || 0); i++) all += property_('TEXT_KEYS_' + i);
  const out = {};
  all.split(',').filter(String).forEach(function (k) { out[k.replace(/=$/, '')] = /=$/.test(k); });
  return out;
}

/**
 * Short code of everything a publication would take from the sheet. Comparing it with the one of the last publication
 * finds every change, whoever made it: a person, the panel or this script. Stock is left out: it goes live by itself.
 */
function fingerprint_(book, data) {
  const out = exportCells_(book, data);
  if (!out) return '';
  delete out.at;
  const pictures = data.products.rows.map(function (p) { return [p.slug, p.photo, p.illustration]; });
  const text = JSON.stringify([out, pictures, settings_(book).imagesFolder, pictureStates_(book, data)]);
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

/**
 * Which file stands behind each picture named in the sheet, so that a picture swapped in Drive counts as a change to
 * publish. Looking into the folder takes a moment, so the answer is kept for a few minutes.
 */
function pictureStates_(book, data) {
  if (!data.products.rows.some(function (p) { return p.photo || p.illustration; })) return '';
  const cache = CacheService.getScriptCache();
  let state = cache.get('picture-states');
  if (state === null) {
    state = JSON.stringify(findImages_(data.products.rows, settings_(book).imagesFolder).images.map(function (i) { return [i.slug, i.kind, i.id, i.size, i.updated]; }));
    cache.put('picture-states', state, 300);
  }
  return state;
}

/** Writes in "Inizio" whether something waits to be published or translated, and returns both. */
function updateProgress_(book) {
  const data = readAll_(book);
  const now = fingerprint_(book, data);
  const out = { changed: now !== '' && now !== property_('PUBLISHED_PRINT'), waiting: waitingTexts_(data) };
  setHome_(book, HOME_ROWS.changes, out.changed ? 'sì' : 'no');
  setHome_(book, HOME_ROWS.waiting, out.waiting);
  return out;
}

// ==== Setting up the sheet ======================================================================

/** Creates what is missing: tabs, columns, formats, daily check. Never removes or replaces data; run it again after an update. */
function configura() {
  guard_();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  prepareTabs_(book);
  const automation = installTriggers_(false);
  updateStockColumns_(book, new Date());
  updateHome_(book);
  updateProgress_(book);
  const empty = emptySections_(book);
  const message = 'Il foglio è pronto. ' + automation + (empty.length ? ' Schede ancora vuote: ' + sectionNames_(empty) +
    '. Per riempirle: menu Ascenso > Manutenzione > Importa i dati dal sito.' : '');
  toast_(book, message);
  console.log(message);
  return message;
}

const COLORS = { header: '#14171f', headerAuto: '#667085', input: '#ffffff', auto: '#eceef2' };

function prepareTabs_(book) {
  prepareHome_(book);
  Object.keys(TABS).forEach(function (k) { prepareTab_(book, TABS[k]); });
  Object.keys(SITE_TABS).forEach(function (k) { prepareTab_(book, SITE_TABS[k]); });
  prepareKeyTab_(book, COMPANY_TAB, COMPANY, '#1d4ed8');
  prepareKeyTab_(book, SETTINGS_TAB, SETTINGS, '#667085');
  prepareRates_(book);

  const requests = sheet_(book, CONFIG.SHEET_REQUESTS, REQUEST_HEADERS);
  const lines = sheet_(book, CONFIG.SHEET_LINES, LINE_HEADERS);
  const moves = sheet_(book, MOVE_TAB, MOVE_HEADERS);
  [[requests, REQUEST_HEADERS], [lines, LINE_HEADERS], [moves, MOVE_HEADERS]].forEach(function (t) {
    const cols = columns_(t[0]);
    styleHeader_(t[0]);
    TEXT_HEADERS.forEach(function (h) { if (t[1].indexOf(h) >= 0) body_(t[0], cols[h]).setNumberFormat('@'); });
  });
  const rc = columns_(requests);
  body_(requests, rc.Stato).setDataValidation(listRule_(REQUEST_STATUS)).setBackground(COLORS.input).setFontWeight('bold');
  requests.getRange(1, rc.Stato).setNote('Scegliere dal menu. Confermata = i pezzi vengono tolti dalla giacenza. Annullata = i pezzi tolti vengono rimessi. Evasa = merce spedita (la giacenza non cambia).');
  requests.getRange(1, rc.Scaricato).setNote('Scritto dal programma: quando i pezzi sono stati tolti dalla giacenza. Non modificare.');
  body_(requests, rc.Scaricato).setNumberFormat('dd/mm/yyyy hh:mm').setBackground(COLORS.auto);
  protect_(requests, body_(requests, rc.Scaricato), 'Scaricato');
  colorTexts_(requests, rc.Stato, [['Nuova', '#fde68a'], ['Confermata', '#bbf7d0'], ['Annullata', '#e5e7eb']]);

  const mc = columns_(moves);
  const notes = ['Quando è cambiata la giacenza.', 'Codice articolo.', 'Pezzi aggiunti (+) o tolti (-).', 'Giacenza dopo la variazione.', 'Perché è cambiata.', 'Numero della richiesta del cliente, se c’è.'];
  MOVE_HEADERS.forEach(function (h, i) {
    moves.getRange(1, mc[h]).setNote(notes[i] + ' Scritto dal programma.');
    body_(moves, mc[h]).setBackground(COLORS.auto);
    protect_(moves, body_(moves, mc[h]), h);
  });
  body_(moves, mc.Data).setNumberFormat('dd/mm/yyyy hh:mm');
}

function body_(sheet, col) {
  return sheet.getRange(2, col, sheet.getMaxRows() - 1, 1);
}

function prepareTab_(book, tab) {
  const isNew = !book.getSheetByName(tab.name);
  const sheet = sheet_(book, tab.name, headers_(tab));
  const cols = columns_(sheet);
  styleHeader_(sheet);
  setFormats_(sheet, tab);
  if (isNew) {
    sheet.setTabColor(tab.color);
    if (tab.frozen) sheet.setFrozenColumns(tab.frozen);
  }
  tab.columns.forEach(function (c) {
    const col = cols[c.header];
    const head = sheet.getRange(1, col).setNote(c.note || 'Misura in ' + (c.key === 'volume_ml' ? 'millilitri' : 'millimetri') + '. Riempire solo se serve per questo articolo. Per i decimali usare la virgola.');
    const body = body_(sheet, col);
    if (isNew) sheet.setColumnWidth(col, c.width || 90);
    body.setVerticalAlignment('top').setBackground(c.auto ? COLORS.auto : COLORS.input);
    if (c.type === 'text' || c.type === 'list' || c.type === 'slugs') body.setWrap(true);
    if (c.auto) {
      head.setBackground(COLORS.headerAuto);
      body.setFontColor('#475467');
      protect_(sheet, body, c.header);
    } else if ((c.type === 'num' || c.type === 'money') && !c.signed) {
      body.setDataValidation(SpreadsheetApp.newDataValidation().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(true).setHelpText('Qui va un numero. Per i decimali usare la virgola.').build());
    } else if (c.type === 'yesno') body.setDataValidation(listRule_(['Sì', 'No']));
    else if (c.options) body.setDataValidation(listRule_(c.options));
    else if (c.type === 'family') body.setDataValidation(listRule_(values_(FAMILIES)));
    else if (c.type === 'service') body.setDataValidation(listRule_(values_(SPEEDS)));
  });
  // menus fed by another tab: warn only, so that rows can be typed in any order
  const from = function (other, header) {
    const source = book.getSheetByName(other.name);
    return SpreadsheetApp.newDataValidation().requireValueInRange(body_(source, columns_(source)[header]), true).setAllowInvalid(true).build();
  };
  if (tab === TABS.variants) {
    body_(sheet, cols.Prodotto).setDataValidation(from(TABS.products, 'Identificativo'));
    colorTexts_(sheet, cols['Stato scorte'], [[STOCK_STATUS.out, '#fca5a5'], [STOCK_STATUS.low, '#fdba74'], [STOCK_STATUS.ok, '#bbf7d0']]);
  }
  if (tab === SITE_TABS.translations) colorTexts_(sheet, cols.Stato, [[TEXT_STATE.auto, '#fde68a'], [TEXT_STATE.checked, '#bbf7d0'], [TEXT_STATE.unused, '#e5e7eb']]);
  if (tab === TABS.countries) body_(sheet, cols.Zona).setDataValidation(from(TABS.rates, 'Zona'));
}

function listRule_(list) {
  return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).setHelpText('Scegliere una voce dal menu: ' + list.join(', ')).build();
}

function styleHeader_(sheet) {
  const head = sheet.getRange(1, 1, 1, sheet.getLastColumn());
  head.setBackground(COLORS.header).setFontColor('#ffffff').setFontWeight('bold').setWrap(true).setVerticalAlignment('middle');
  sheet.setFrozenRows(1);
  protect_(sheet, head, 'intestazioni');
}

/** Asks "are you sure?" before a change, without blocking it; `what` keeps a second run from adding a copy. */
function protect_(sheet, range, what) {
  const name = 'Ascenso: ' + what;
  const exists = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(function (p) { return p.getDescription() === name; });
  if (!exists) range.protect().setDescription(name).setWarningOnly(true);
}

/** Colours cells by their text (no formulas: their separators depend on the language of the sheet). */
function colorTexts_(sheet, col, pairs) {
  const ours = pairs.map(function (p) { return p[0]; });
  const others = sheet.getConditionalFormatRules().filter(function (rule) {
    const condition = rule.getBooleanCondition();
    return !condition || ours.indexOf(String(condition.getCriteriaValues()[0])) < 0;
  });
  sheet.setConditionalFormatRules(others.concat(pairs.map(function (p) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(p[0]).setBackground(p[1]).setFontColor('#14171f').setRanges([body_(sheet, col)]).build();
  })));
}

/** A tab with one item per row: name, value, explanation. */
function prepareKeyTab_(book, name, items, color) {
  const isNew = !book.getSheetByName(name);
  const sheet = sheet_(book, name, SETTINGS_HEADERS);
  const cols = columns_(sheet);
  styleHeader_(sheet);
  ['Che cosa si regola.', 'Il valore da usare: si cambia qui.', 'Che cosa succede cambiando il valore.'].forEach(function (note, i) { sheet.getRange(1, cols[SETTINGS_HEADERS[i]]).setNote(note); });
  if (isNew) {
    [260, 260, 640].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
    sheet.setTabColor(color);
  }
  const present = keyCells_(book, name, items);
  items.forEach(function (s) {
    const fresh = !present[s.key];
    const row = fresh ? sheet.getLastRow() + 1 : present[s.key].row;
    if (fresh) {
      ensureRows_(sheet, row);
      sheet.getRange(row, cols.Voce).setValue(s.label).setFontWeight('bold');
      sheet.getRange(row, cols.Spiegazione).setValue(s.note).setWrap(true);
    }
    const cell = sheet.getRange(row, cols.Valore).setNumberFormat(s.type === 'num' ? 'General' : '@').setBackground('#fffbe6').setHorizontalAlignment('left').setWrap(true);
    if (s.type === 'yesno' || s.options) cell.setDataValidation(listRule_(s.options || ['Sì', 'No']));
    if (fresh) cell.setValue(toCell_(s.type, s.start));
  });
  protect_(sheet, body_(sheet, cols.Voce), 'voci');
}

function prepareRates_(book) {
  const isNew = !book.getSheetByName(RATES_TAB);
  const sheet = sheet_(book, RATES_TAB, RATES_HEADERS), cols = columns_(sheet);
  styleHeader_(sheet);
  const notes = ['Sigla della valuta, dalla scheda Azienda.', 'Quante unità di questa valuta vale 1 euro, secondo la Banca centrale europea.', 'Lo stesso cambio con la "Maggiorazione cambio" delle Impostazioni: è quello che il sito usa per gli importi indicativi.',
    'Giorno a cui si riferisce il cambio.', 'A che cosa serve questa scheda.'];
  RATES_HEADERS.forEach(function (h, i) {
    sheet.getRange(1, cols[h]).setNote(notes[i] + ' Scritto dal programma.').setBackground(COLORS.headerAuto);
    body_(sheet, cols[h]).setNumberFormat(i === 1 || i === 2 ? '#,##0.0000' : '@').setBackground(COLORS.auto).setWrap(true).setVerticalAlignment('top');
    protect_(sheet, body_(sheet, cols[h]), h);
  });
  if (isNew) {
    [100, 130, 180, 140, 520].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
    sheet.setTabColor('#667085');
  }
}

/** An "Inizio" made by an earlier version gets the new lines and instructions; the rest stays as it is. */
function completeHome_(sheet) {
  if (!sheet.getLastRow()) return;
  const texts = function (col) { return sheet.getRange(1, col, sheet.getLastRow(), 1).getValues().map(function (r) { return String(r[0]).trim(); }); };
  const labels = values_(HOME_ROWS), first = texts(1);
  const missing = labels.filter(function (l) { return first.indexOf(l) < 0; });
  const last = Math.max.apply(null, labels.map(function (l) { return first.indexOf(l) + 1; }));
  if (missing.length && last > 0) {
    sheet.insertRowsAfter(last, missing.length);
    sheet.getRange(last + 1, 1, missing.length, 2).setNumberFormat('@').setValues(missing.map(function (l) { return [l, '-']; }));
  }
  const written = texts(2);
  const fresh = INSTRUCTIONS.map(function (t, i) { return [String(i + 1), t]; }).filter(function (r) { return written.indexOf(r[1]) < 0; });
  if (!fresh.length) return;
  const row = sheet.getLastRow() + 1;
  ensureRows_(sheet, row + fresh.length - 1);
  sheet.getRange(row, 1, fresh.length, 2).setNumberFormat('@').setValues(fresh).setFontSize(14).setWrap(true).setVerticalAlignment('top').setHorizontalAlignment('left');
}

function prepareHome_(book) {
  const present = book.getSheetByName(HOME_TAB);
  if (present) return completeHome_(present);
  const sheet = book.insertSheet(HOME_TAB, 0);
  const labels = values_(HOME_ROWS);
  const rows = [['Ascenso: gestione del sito', ''], ['', ''], ['Situazione', '']]
    .concat(labels.map(function (label) { return [label, '-']; }), [['', ''], ['Come si usa', '']], INSTRUCTIONS.map(function (text, i) { return [String(i + 1), text]; }));
  sheet.getRange(1, 1, rows.length, 2).setNumberFormat('@').setValues(rows).setFontSize(14).setWrap(true).setVerticalAlignment('top').setHorizontalAlignment('left');
  sheet.setColumnWidth(1, 300);
  sheet.setColumnWidth(2, 760);
  sheet.setTabColor('#dc2626');
  sheet.getRange(1, 1).setFontSize(20).setFontWeight('bold').setWrap(false);
  [3, labels.length + 5].forEach(function (row) { sheet.getRange(row, 1).setFontSize(16).setFontWeight('bold'); });
  protect_(sheet, sheet.getRange(1, 1, rows.length, 2), 'Inizio');
}

/** The cell beside a label of "Inizio", or null. */
function homeCell_(book, label) {
  const sheet = book.getSheetByName(HOME_TAB);
  if (!sheet || !sheet.getLastRow()) return null;
  const row = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().findIndex(function (r) { return String(r[0]).trim() === label; });
  return row < 0 ? null : sheet.getRange(row + 1, 2);
}

function setHome_(book, label, value) {
  const cell = homeCell_(book, label);
  if (cell) cell.setNumberFormat('@').setValue(String(value));
}

function updateHome_(book) {
  setHome_(book, HOME_ROWS.requests, openRequests_(book).length);
}

/** Orders still waiting for an answer (rows from before the Stato column existed count too). */
function openRequests_(book) {
  return records_(book.getSheetByName(CONFIG.SHEET_REQUESTS)).filter(isOpen_);
}

function isOpen_(r) {
  return r.Tipo === 'order' && (!r.Stato || r.Stato === REQUEST_STATUS[0]);
}

/**
 * onEdit and the daily check run as the person who created them, and each person sees only their own triggers:
 * the owner is written down so that two people running configura() do not get everything twice.
 */
function installTriggers_(takeOver) {
  const me = Session.getEffectiveUser().getEmail();
  const owner = property_('TRIGGER_OWNER');
  if (owner && me && owner !== me && !takeOver) return 'I controlli automatici sono già attivi con l’account ' + owner + '.';
  const present = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  if (present.indexOf('alModifica') < 0) ScriptApp.newTrigger('alModifica').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create();
  if (present.indexOf('controlloGiornaliero') < 0) ScriptApp.newTrigger('controlloGiornaliero').timeBased().everyDays(1).atHour(7).inTimezone(TIME_ZONE).create();
  PropertiesService.getScriptProperties().setProperty('TRIGGER_OWNER', me);
  return 'I controlli automatici sono attivi con questo account.';
}

function isTriggerOwner_() {
  const owner = property_('TRIGGER_OWNER');
  const me = Session.getEffectiveUser().getEmail();
  return !owner || !me || owner === me;
}

// ==== Import from the site ======================================================================

// the catalogue tabs count as one: a tab emptied on purpose (no discounts) must not fill up again by itself
const SECTIONS = {
  catalogue: 'Prodotti, Codici, Sconti, Spedizioni, Paesi, Impostazioni', site: COMPANY_TAB, ui: SITE_TABS.texts.name, translations: SITE_TABS.translations.name,
  guide: SITE_TABS.guide.name, materials: SITE_TABS.materials.name, testimonials: SITE_TABS.testimonials.name,
};

function sectionNames_(keys) {
  return keys.map(function (k) { return SECTIONS[k]; }).join(', ');
}

/** Parts of the sheet with no data at all. */
function blankSections_(book) {
  const none = function (tab) { const t = readTab_(book, tab); return !t || !t.rows.length; };
  return Object.keys(SECTIONS).filter(function (k) {
    if (k === 'catalogue') return none(TABS.variants) && none(TABS.products);
    if (k === 'site') return !company_(book);
    return none(k === 'ui' ? SITE_TABS.texts : SITE_TABS[k]);
  });
}

/** Parts still to fill. "Testimonianze" may stay empty on purpose, so it counts only before its first import. */
function emptySections_(book) {
  return blankSections_(book).filter(function (k) { return k !== 'testimonials' || !wasImported_(k); });
}

function importaDalSito() {
  guard_();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const blank = blankSections_(book), empty = emptySections_(book);
  const full = Object.keys(SECTIONS).filter(function (k) { return blank.indexOf(k) < 0; });
  if (!full.length) return importFromSite_(book, true);
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert('Importare i dati dal sito?', 'Queste schede contengono già dei dati: ' + sectionNames_(full) + '.\n\n' +
    'SÌ = vengono SOSTITUITE con i dati del sito. Le modifiche non ancora pubblicate, le correzioni e le righe che sul sito non ci sono vanno perse. Giacenze, scorte minime, giorni di riordino e nomi delle immagini restano.\n\n' +
    'NO = restano come sono; ' + (empty.length ? 'riempio solo le schede vuote: ' + sectionNames_(empty) + '.' : 'aggiungo solo i testi che mancano nella scheda Testi, se ce ne sono.'), ui.ButtonSet.YES_NO);
  if (answer === ui.Button.YES) return importFromSite_(book, true);
  if (answer === ui.Button.NO) return importFromSite_(book, false);
  return tell_('Importazione annullata', 'Non è cambiato nulla.');
}

/** Fills the tabs with the site's data: all of them, or only the empty ones plus the texts the sheet does not have yet. */
function importFromSite_(book, replace) {
  const url = settings_(book).siteUrl + '/data/seed.json';
  let seed = null;
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) seed = JSON.parse(res.getContentText());
  } catch (err) {
    console.error(err);
  }
  const complete = seed && seed.version === 1 && seed.settings && seed.shipping && Array.isArray(seed.products) && Array.isArray(seed.variants) && seed.variants.length && Array.isArray(seed.tiers);
  if (!complete) return tell_('Importazione non riuscita', 'Non riesco a leggere i dati da ' + url + '. Il foglio non è cambiato. Controllare "Indirizzo del sito" nella scheda Impostazioni e riprovare tra qualche minuto.');
  const materials = seed.materials && Array.isArray(seed.materials.materials) ? seed.materials : null;
  if (materials && materials.materials.length > MATERIAL_COLUMNS) return tell_('Importazione non riuscita', 'Il sito ha più di ' + MATERIAL_COLUMNS + ' materiali e la scheda Materiali non li contiene. Il foglio non è cambiato. Avvisare chi segue il sito.');
  const has = {
    catalogue: true, site: Boolean(seed.site), ui: Boolean(seed.ui && seed.ui.it), translations: Boolean(seed.translations), guide: Array.isArray(seed.guide) && seed.guide.length > 0,
    materials: Boolean(materials), testimonials: Array.isArray(seed.testimonials),
  };

  const wanted = replace ? Object.keys(SECTIONS) : emptySections_(book);
  const chosen = wanted.filter(function (k) { return has[k]; }), absent = wanted.filter(function (k) { return !has[k]; });
  prepareTabs_(book);
  let added = 0;
  withLock_(function () {
    const take = function (k) { return chosen.indexOf(k) >= 0; };
    if (take('catalogue')) importCatalogue_(book, seed);
    if (take('site')) importCompany_(book, seed.site);
    if (has.ui) added = importTexts_(book, seed.ui, take('ui'));
    if (take('translations')) importTranslations_(book, seed.translations);
    if (take('guide')) replaceRows_(book, SITE_TABS.guide, seed.guide);
    if (take('materials')) importMaterials_(book, materials);
    if (take('testimonials')) importTestimonials_(book, seed.testimonials);
    chosen.forEach(markImported_);
    if (canTranslate_(readAll_(book))) syncTranslations_(book);
    if (take('catalogue')) stockChanged_(book);
  });
  try { refreshRates_(book); } catch (err) { console.error(err); }
  updateProgress_(book);
  const later = absent.length ? ' Il sito non offre ancora i dati per: ' + sectionNames_(absent) + '. Ripetere l’importazione dopo il prossimo aggiornamento del sito.' : '';
  if (!chosen.length) return tell_(added ? 'Testi aggiunti' : 'Niente da importare', (added ? 'Testi che mancavano, aggiunti nella scheda Testi: ' + added + '. Il resto non è cambiato.' : 'Non è cambiato nulla.') + later);
  return tell_('Importazione riuscita', (chosen[0] === 'catalogue' ? 'Letti dal sito ' + seed.products.length + ' prodotti e ' + seed.variants.length + ' codici. ' : '') +
    'Schede riempite: ' + sectionNames_(chosen) + '. Ora si possono modificare.' + later);
}

function importCatalogue_(book, seed) {
  replaceRows_(book, TABS.products, seed.products.map(function (p) {
    const t = p.temperature || {};
    return { slug: p.slug, name: p.name, family: p.family, order: p.order, featured: p.featured === true, summary: p.summary, material: p.material, use: p.use,
      tempMin: t.min, tempMax: t.max, features: p.features || [], howto: p.howto || [], related: p.related || [], todo: p.todo || [] };
  }), 'slug');
  replaceRows_(book, TABS.variants, seed.variants.map(function (v) {
    const out = {};
    TABS.variants.columns.forEach(function (c) { if (!c.auto && !c.stock) out[c.key] = v[c.key]; });
    return out;
  }), 'code');
  replaceRows_(book, TABS.tiers, seed.tiers);
  replaceRows_(book, TABS.rates, seed.shipping.rates || []);
  const eu = seed.shipping.eu || [], zones = seed.shipping.countries || [];
  const listed = zones.map(function (c) { return c.country; });
  replaceRows_(book, TABS.countries, zones.concat(eu.filter(function (c) { return listed.indexOf(c) < 0; }).map(function (c) { return { country: c, zone: '' }; })).map(function (c) {
    return { country: c.country, name: COUNTRY_NAMES[c.country] || '', zone: c.zone, eu: eu.indexOf(c.country) >= 0 };
  }));
  writeKeys_(book, SETTINGS_TAB, SETTINGS, seed.settings);
}

function writeKeys_(book, name, items, values) {
  const cells = keyCells_(book, name, items), sheet = book.getSheetByName(name), col = columns_(sheet).Valore;
  items.forEach(function (s) {
    if (s.key in values && cells[s.key]) sheet.getRange(cells[s.key].row, col).setValue(toCell_(s.type, values[s.key]));
  });
}

function importCompany_(book, site) {
  writeKeys_(book, COMPANY_TAB, COMPANY, Object.assign({}, site, Array.isArray(site.currencies) ? { currencies: site.currencies.join(', ') } : {}));
}

/** Writes the site's texts, page by page. Without `replace` only those whose key the sheet does not have; returns how many. */
function importTexts_(book, ui, replace) {
  const tab = SITE_TABS.texts, order = Object.keys(PAGES);
  const rank = function (key) { const i = order.indexOf(String(key).split('.')[0]); return i < 0 ? order.length : i; };
  const present = {};
  if (!replace) readTab_(book, tab).rows.forEach(function (r) { present[r.key] = true; });
  const records = Object.keys(ui.it).filter(function (k) { return !present[k]; }).map(function (k) {
    const record = { key: k, where: PAGES[k.split('.')[0]] || 'Altro', it: ui.it[k], source: ui.it[k], pending: '' };
    Object.keys(LANGS).forEach(function (l) { record[l] = ui[l] && ui[l][k] || ''; });
    return record;
  });
  records.sort(function (a, b) { return rank(a.key) - rank(b.key); }); // stable: within a page the site's order stays
  if (replace) replaceRows_(book, tab, records, 'key');
  else addRows_(book, tab, records, function (cells, cols) { return rank(cells[cols.Chiave - 1]); });
  saveTextKeys_(ui.it);
  return records.length;
}

/** { en: { italian: translation } } as rows of "Traduzioni". */
function translationRecords_(kind, byLang) {
  const found = new Map();
  Object.keys(LANGS).forEach(function (l) {
    const texts = byLang && byLang[l] || {};
    Object.keys(texts).forEach(function (it) {
      if (!found.has(it)) found.set(it, { it: it, kind: kind, state: TEXT_STATE.auto });
      found.get(it)[l] = texts[it];
    });
  });
  return Array.from(found.values());
}

function importTranslations_(book, translations) {
  const before = {}, langs = Object.keys(LANGS);
  const same = function (r) { return langs.map(function (l) { return r[l] || ''; }).join('\n'); };
  readTab_(book, SITE_TABS.translations).rows.forEach(function (r) { before[r.kind + '|' + r.it] = r; });
  const records = translationRecords_('catalog', translations.catalog).concat(translationRecords_('guide', translations.guide));
  records.forEach(function (r) {
    const old = before[r.kind + '|' + r.it];
    if (old && old.state === TEXT_STATE.checked && same(old) === same(r)) r.state = TEXT_STATE.checked;
  });
  replaceRows_(book, SITE_TABS.translations, records);
}

function importMaterials_(book, m) {
  const row = function (section, label, values, translate) {
    const out = { section: section, label: label, translate: translate };
    for (let i = 0; i < MATERIAL_COLUMNS; i++) out['m' + (i + 1)] = values[i] || '';
    return out;
  };
  replaceRows_(book, SITE_TABS.materials, [row('names', '', m.materials, null)].concat(
    (m.mechanical || []).map(function (r) { return row('mechanical', r.label, r.values, r.translate === true); }),
    (m.resistance || []).map(function (r) { return row('resistance', r.label, r.values, null); })));
}

/** The Italian goes in "Testimonianze", the other languages in "Traduzioni" with the rest. */
function importTestimonials_(book, list) {
  replaceRows_(book, SITE_TABS.testimonials, list.map(function (t) { return { quote: t.quote && t.quote.it || '', author: t.author || '', role: t.role && t.role.it || '' }; }));
  const byLang = {}, present = {};
  list.forEach(function (t) {
    [t.quote, t.role].forEach(function (text) {
      if (text && text.it) Object.keys(LANGS).forEach(function (l) { if (text[l]) (byLang[l] = byLang[l] || {})[text.it] = text[l]; });
    });
  });
  readTab_(book, SITE_TABS.translations).rows.forEach(function (r) { if (r.kind === 'testimonial') present[r.it] = true; });
  addRows_(book, SITE_TABS.translations, translationRecords_('testimonial', byLang).filter(function (r) { return !present[r.it]; }));
}

// ==== Pictures: from the site into the Drive folder ==============================================

const PICTURE_NAME = /^[a-z0-9][a-z0-9-]*\.(photo|illustration)(\.draft)?\.(jpe?g|png|webp)$/;
const PICTURE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const COPY_BUDGET_MS = 4.5 * 60 * 1000; // a run is stopped by Google after 6 minutes

/**
 * Copies the product pictures the site has today into the images folder and writes their names in "Foto" and
 * "Disegno" where those cells are empty, so that from then on pictures are managed in Drive. Files already in the
 * folder are left alone, so it can be run again after a stop. The files come from the site's public repository.
 */
function copiaImmaginiDalSito() {
  guard_();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const started = Date.now();
  const url = settings_(book).siteUrl + '/data/seed.json';
  let pictures = null;
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) pictures = JSON.parse(res.getContentText()).pictures;
  } catch (err) {
    console.error(err);
  }
  if (!Array.isArray(pictures)) return tell_('Immagini non copiate', 'Non riesco a leggere l’elenco delle immagini da ' + url + '. Non è cambiato nulla. Riprovare tra qualche minuto.');
  const products = readTab_(book, TABS.products);
  if (!products || !products.rows.length) return tell_('Immagini non copiate', 'La scheda Prodotti è vuota: prima usare "Importa i dati dal sito".');
  const folder = picturesFolder_(book);
  if (!folder) return tell_('Immagini non copiate', 'Non riesco ad aprire o creare la cartella delle immagini. Controllare "Cartella immagini" nella scheda Impostazioni.');

  const have = {};
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    // an empty file is a copy that did not arrive: into the bin, so that it is copied again
    if (!f.getSize()) { f.setTrashed(true); continue; }
    have[f.getName().toLowerCase()] = true;
  }
  const bySlug = {};
  products.rows.forEach(function (p) { bySlug[p.slug] = p; });
  const base = 'https://raw.githubusercontent.com/' + (property_('GITHUB_REPO') || 'ascenso-it/ascenso-it.github.io') + '/main/src/assets/products/';
  // real pictures first: when a product has both, the real one is the one named in the sheet
  const wanted = pictures.filter(function (p) { return p && PICTURE_NAME.test(String(p.name)) && bySlug[p.slug]; })
    .sort(function (a, b) { return (a.draft ? 1 : 0) - (b.draft ? 1 : 0); });
  let copied = 0, named = 0, stopped = false;
  const failed = [];
  for (let i = 0; i < wanted.length; i++) {
    if (Date.now() - started > COPY_BUDGET_MS) { stopped = true; break; }
    const pic = wanted[i], name = String(pic.name), product = bySlug[pic.slug];
    if (!have[name.toLowerCase()]) {
      try {
        const bytes = pictureBytes_(base + encodeURIComponent(name));
        if (!bytes) { failed.push(name); continue; }
        const file = folder.createFile(Utilities.newBlob(bytes, PICTURE_TYPES[name.split('.').pop()], name));
        // Drive has answered "created" for files that turned out empty
        if (!file.getSize()) { file.setTrashed(true); failed.push(name); continue; }
        have[name.toLowerCase()] = true;
        copied++;
      } catch (err) {
        console.error(err);
        failed.push(name);
        continue;
      }
    }
    const key = pic.kind === 'photo' ? 'photo' : 'illustration', header = pic.kind === 'photo' ? 'Foto' : 'Disegno';
    if (!product[key]) {
      products.sheet.getRange(product.row, products.cols[header]).setValue(name);
      product[key] = name;
      named++;
    }
  }
  CacheService.getScriptCache().remove('images');
  // every picture of the site is now in Drive and named: from here on the sheet decides which pictures the site shows
  const complete = !stopped && !failed.length && wanted.length > 0;
  if (complete) {
    const cells = settingCells_(book), tab = book.getSheetByName(SETTINGS_TAB);
    if (cells.imagesFromSheet) tab.getRange(cells.imagesFromSheet.row, columns_(tab).Valore).setValue(toCell_('yesno', true));
  }
  const text = 'Copiate ' + copied + ' immagini nella cartella di Drive; scritti ' + named + ' nomi nelle colonne Foto e Disegno della scheda Prodotti.' +
    (complete ? ' Da ora il sito mostra solo le immagini scritte in quelle colonne ("Immagini solo dal foglio" è Sì nelle Impostazioni).' : '') +
    (failed.length ? ' Non riuscite: ' + failed.slice(0, 5).join(', ') + (failed.length > 5 ? ' e altre ' + (failed.length - 5) : '') + '.' : '') +
    (stopped ? ' Il tempo è finito prima della fine: usare di nuovo lo stesso comando per continuare.' : '') +
    ' Le immagini con "draft" nel nome sono bozze: sul sito portano la scritta "bozza".';
  return tell_(stopped || failed.length ? 'Immagini copiate in parte' : 'Immagini copiate', text);
}

/** The bytes of a picture of the site, or null. An answer without content is asked for once more. */
function pictureBytes_(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const bytes = res.getContent();
    if (bytes && bytes.length) return bytes;
  }
  return null;
}

/** The folder named in "Cartella immagini"; when that is empty, a new folder next to the sheet, written into the setting. */
function picturesFolder_(book) {
  const id = driveId_(settings_(book).imagesFolder);
  try {
    if (id) return DriveApp.getFolderById(id);
    const parents = DriveApp.getFileById(book.getId()).getParents();
    const folder = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder('Immagini sito Ascenso');
    const cells = settingCells_(book), sheet = book.getSheetByName(SETTINGS_TAB);
    if (cells.imagesFolder) sheet.getRange(cells.imagesFolder.row, columns_(sheet).Valore).setValue(folder.getUrl());
    return folder;
  } catch (err) {
    console.error(err);
    return null;
  }
}

// ==== Checks before publishing ==================================================================

function controllaDati() {
  guard_();
  return findProblems_(SpreadsheetApp.getActiveSpreadsheet());
}

/** Every problem that would stop or spoil the site build, as { tab, row, text }. Row 0 = the whole tab. */
function findProblems_(book) {
  const problems = [];
  const data = {};
  Object.keys(TABS).forEach(function (k) { data[k] = readTab_(book, TABS[k]); });
  if (Object.keys(data).some(function (k) { return !data[k]; }) || !book.getSheetByName(SETTINGS_TAB)) {
    return [{ tab: HOME_TAB, row: 0, text: 'mancano alcune schede. ' + REPAIR }];
  }
  const add = function (tab, row, text) { problems.push({ tab: tab.name, row: row, text: text }); };

  // cells that hold the wrong kind of value, in every tab
  const tabs = Object.assign({}, TABS);
  Object.keys(SITE_TABS).forEach(function (k) {
    data[k] = readTab_(book, SITE_TABS[k]);
    if (data[k] && data[k].rows.length) tabs[k] = SITE_TABS[k];
  });
  Object.keys(tabs).forEach(function (k) {
    const tab = tabs[k];
    data[k].missing.forEach(function (h) { add(tab, 1, 'manca la colonna "' + h + '". ' + REPAIR); });
    data[k].rows.forEach(function (r) {
      tab.columns.forEach(function (c) {
        if (c.auto) return;
        const value = r[c.key];
        if (c.type === 'num' || c.type === 'money') {
          if (isNaN(value)) add(tab, r.row, c.header + ': ' + (r.raw[c.key] instanceof Date ? 'una data' : '"' + r.raw[c.key] + '"') + ' non è un numero. Per i decimali usare la virgola.');
          else if (value < 0 && !c.signed) add(tab, r.row, c.header + ': il numero non può essere negativo.');
        }
        if (c.type === 'yesno' && value !== null && value !== true && value !== false) add(tab, r.row, c.header + ': scrivere Sì oppure No.');
      });
    });
  });

  const slugs = {};
  data.products.rows.forEach(function (p) {
    const t = TABS.products;
    if (!p.slug) add(t, p.row, 'manca l’identificativo del prodotto.');
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) add(t, p.row, 'l’identificativo "' + p.slug + '" può contenere solo lettere minuscole senza accenti, numeri e trattini.');
    else if (slugs[p.slug]) add(t, p.row, 'l’identificativo "' + p.slug + '" è già usato alla riga ' + slugs[p.slug] + '.');
    else slugs[p.slug] = p.row;
    if (!p.name) add(t, p.row, 'manca il nome del prodotto.');
    if (!FAMILIES[p.family]) add(t, p.row, 'la famiglia va scelta dal menu: ' + values_(FAMILIES).join(', ') + '.');
    if (p.order === null) add(t, p.row, 'manca il numero nella colonna Ordine.');
    if ((p.tempMin === null) !== (p.tempMax === null)) add(t, p.row, 'indicare sia la temperatura minima sia la massima, oppure nessuna delle due.');
    if (p.tempMin !== null && p.tempMax !== null && p.tempMin > p.tempMax) add(t, p.row, 'la temperatura minima è più alta della massima.');
  });
  data.products.rows.forEach(function (p) {
    p.related.forEach(function (s) { if (!slugs[s]) add(TABS.products, p.row, 'il prodotto collegato "' + s + '" non esiste.'); });
  });

  const codes = {};
  if (!data.variants.rows.length) add(TABS.variants, 0, 'non c’è nessun codice. Usare il menu Ascenso > Manutenzione > Importa i dati dal sito.');
  data.variants.rows.forEach(function (v) {
    const t = TABS.variants;
    if (!v.code) add(t, v.row, 'manca il codice.');
    else if (typeof v.raw.code === 'number') add(t, v.row, 'il codice ' + v.code + ' è stato letto come numero e può aver perso gli zeri iniziali. Selezionare la cella, Formato > Numero > Testo normale, e riscriverlo.');
    if (v.code && codes[v.code]) add(t, v.row, 'il codice ' + v.code + ' è già presente alla riga ' + codes[v.code] + '.');
    else if (v.code) codes[v.code] = v.row;
    if (!v.product) add(t, v.row, 'manca il prodotto a cui appartiene il codice.');
    else if (!slugs[v.product]) add(t, v.row, 'il prodotto "' + v.product + '" non esiste nella scheda Prodotti.');
  });

  const seenTiers = {};
  data.tiers.rows.forEach(function (r) {
    const t = TABS.tiers;
    if (!r.product && !r.code) add(t, r.row, 'indicare "' + ALL_PRODUCTS + '", un prodotto oppure un codice.');
    if (r.product && r.product !== '*' && !slugs[r.product]) add(t, r.row, 'il prodotto "' + r.product + '" non esiste nella scheda Prodotti.');
    if (r.code && !codes[r.code]) add(t, r.row, 'il codice "' + r.code + '" non esiste nella scheda Codici.');
    if (r.minQty === null || (!isNaN(r.minQty) && (r.minQty < 1 || r.minQty % 1))) add(t, r.row, 'Da quantità deve essere un numero intero, da 1 in su.');
    if (r.discountPct === null && r.priceEur === null) add(t, r.row, 'indicare lo sconto oppure il prezzo fisso.');
    if (r.discountPct > 100) add(t, r.row, 'lo sconto non può superare 100.');
    if (r.discountPct > 0 && r.discountPct < 1) add(t, r.row, 'sconto minore dell’1%: per il 5% scrivere 5, senza il segno %.');
    const key = (r.code ? 'c:' + r.code : 'p:' + r.product) + '|' + r.minQty;
    if (seenTiers[key]) add(t, r.row, 'stesso prodotto o codice e stessa quantità della riga ' + seenTiers[key] + '.');
    else seenTiers[key] = r.row;
  });

  const last = {}, zones = {};
  data.rates.rows.forEach(function (r) {
    const t = TABS.rates;
    if (!r.zone) add(t, r.row, 'manca la zona.');
    if (!SPEEDS[r.service]) add(t, r.row, 'il servizio va scelto dal menu: ' + values_(SPEEDS).join(', ') + '.');
    t.columns.forEach(function (c) { if ((c.type === 'num' || c.type === 'money') && r[c.key] === null) add(t, r.row, c.header + ': manca il numero.'); });
    if (r.daysMin > r.daysMax) add(t, r.row, 'i giorni minimi sono più dei giorni massimi.');
    if (r.upToKg === 0) add(t, r.row, 'Fino a kg deve essere più di zero.');
    const key = r.zone + '|' + r.service, before = last[key];
    if (before) {
      if (r.upToKg <= before.upToKg) add(t, r.row, 'il peso deve essere più alto di quello della riga ' + before.row + ' (stessa zona e servizio).');
      if (r.daysMin !== before.daysMin || r.daysMax !== before.daysMax) add(t, r.row, 'i giorni devono essere uguali a quelli della riga ' + before.row + ' (stessa zona e servizio).');
    }
    last[key] = r;
    zones[r.zone] = true;
  });

  const countries = {};
  data.countries.rows.forEach(function (c) {
    const t = TABS.countries;
    if (!/^[A-Z]{2}$/.test(c.country)) add(t, c.row, 'la sigla del paese deve avere due lettere maiuscole (IT, DE, US).');
    if (countries[c.country]) add(t, c.row, 'il paese ' + c.country + ' è già alla riga ' + countries[c.country] + '.');
    else countries[c.country] = c.row;
    if (c.zone && !zones[c.zone]) add(t, c.row, 'la zona "' + c.zone + '" non ha tariffe nella scheda Spedizioni.');
  });

  const cells = settingCells_(book), setting = settings_(book);
  SETTINGS.forEach(function (s) {
    const where = { name: SETTINGS_TAB }, cell = cells[s.key];
    if (!cell) return add(where, 0, 'manca la voce "' + s.label + '". ' + REPAIR);
    const value = fromCell_(s.type, cell.value);
    if (s.type === 'num' && (value === null || isNaN(value) || value < 0)) add(where, cell.row, '"' + s.label + '" deve essere un numero, da zero in su.');
    if (s.type === 'yesno' && value !== true && value !== false) add(where, cell.row, '"' + s.label + '": scegliere Sì oppure No.');
    if (s.key === 'fxMarkupPct' && value > 0 && value < 0.2) add(where, cell.row, '"' + s.label + '": per il 2% scrivere 2, senza il segno %.');
  });
  if (!setting.testData) {
    const latest = {};
    moves_(book).forEach(function (m) { latest[m.code] = m.reason; });
    data.variants.rows.forEach(function (v) {
      if (v.stock !== null && latest[v.code] === REASONS.test) add(TABS.variants, v.row, 'la giacenza del codice ' + v.code + ' è ancora quella di prova. Scrivere quella vera o svuotare la cella.');
    });
  }
  siteProblems_(book, data, add);
  return problems.concat(findImages_(data.products.rows, setting.imagesFolder).problems);
}

/** Problems in the tabs of the rest of the site; a tab not filled yet has none. */
function siteProblems_(book, data, add) {
  const rows = function (k) { return data[k] ? data[k].rows : []; };
  const braces = function (tab, r) {
    if (!r.it) return;
    Object.keys(LANGS).forEach(function (l) {
      if (!r[l] || (tab === SITE_TABS.texts && outdated_(r, l)) || placeholders_(r[l]) === placeholders_(r.it)) return;
      add(tab, r.row, LANGS[l] + ': le parole tra parentesi graffe devono essere le stesse dell’italiano (' + (placeholders_(r.it) || 'nessuna') + ').');
    });
  };

  const known = textKeys_(), seen = {};
  if (data.texts) {
    const t = SITE_TABS.texts;
    rows('texts').forEach(function (r) {
      if (!/^\w+(\.\w+)*$/.test(r.key)) return add(t, r.row, 'la chiave del testo manca o è stata cambiata. Annullare la modifica (Ctrl + Z) o usare File > Cronologia delle versioni.');
      if (seen[r.key]) add(t, r.row, 'la chiave "' + r.key + '" è già alla riga ' + seen[r.key] + '.');
      else seen[r.key] = r.row;
      if (!r.it && !known[r.key]) add(t, r.row, 'manca il testo italiano (' + r.key + ').');
      braces(t, r);
    });
    const gone = Object.keys(known).filter(function (k) { return !seen[k]; });
    if (gone.length) {
      add(t, 0, (gone.length === 1 ? 'manca 1 testo che il sito usa: ' : 'mancano ' + gone.length + ' testi che il sito usa: ') + gone.slice(0, 5).join(', ') + (gone.length > 5 ? '…' : '') +
        '. Per rimetterli: menu Ascenso > Manutenzione > Importa i dati dal sito, poi rispondere NO.');
    }
  }

  const pairs = {};
  rows('translations').forEach(function (r) {
    const t = SITE_TABS.translations, key = r.kind + '|' + r.it;
    if (!r.it) return add(t, r.row, 'manca il testo italiano. Cancellare la riga.');
    if (!TEXT_KINDS[r.kind]) add(t, r.row, 'il tipo deve essere uno di questi: ' + values_(TEXT_KINDS).join(', ') + '.');
    if (pairs[key]) add(t, r.row, 'lo stesso testo è già alla riga ' + pairs[key] + '. Tenerne una sola.');
    else pairs[key] = r.row;
    braces(t, r);
  });

  const fluids = {};
  rows('guide').forEach(function (r) {
    const t = SITE_TABS.guide;
    if (!r.fluid) add(t, r.row, 'manca il nome del fluido.');
    else if (/[;\n]|^"/.test(r.fluid)) add(t, r.row, 'il nome del fluido non può contenere punto e virgola o a capo, né iniziare con le virgolette.');
    else if (fluids[r.fluid]) add(t, r.row, 'il fluido "' + r.fluid + '" è già alla riga ' + fluids[r.fluid] + '.');
    else fluids[r.fluid] = r.row;
    t.columns.forEach(function (c) {
      if (c.rating && r[c.key] && !/^([ABCX](-[ABCX])?|-)$/.test(r[c.key])) add(t, r.row, c.header + ': "' + r[c.key] + '" non è una valutazione. Usare A, B, C, X, due lettere con il trattino (A-B) oppure solo il trattino.');
    });
  });

  if (rows('materials').length) {
    const t = SITE_TABS.materials, names = materialNames_(rows('materials')), count = { names: 0, mechanical: 0, resistance: 0 };
    rows('materials').forEach(function (r) {
      if (!MATERIAL_SECTIONS[r.section]) return add(t, r.row, 'la tabella va scelta dal menu: ' + values_(MATERIAL_SECTIONS).join(', ') + '.');
      count[r.section]++;
      if (r.section === 'names') {
        if (count.names > 1) add(t, r.row, 'c’è già una riga "' + MATERIAL_SECTIONS.names + '".');
        if (!names.length || names.some(function (n) { return !n; })) add(t, r.row, 'manca il nome di un materiale.');
        return;
      }
      if (!r.label) add(t, r.row, 'manca il nome della proprietà.');
      if (r.section === 'mechanical' && r.translate === null) add(t, r.row, 'Valori da tradurre: scegliere Sì oppure No.');
      t.columns.forEach(function (c) {
        if (!c.material || !r[c.key]) return;
        if (c.material > names.length) add(t, r.row, c.header + ': c’è un valore ma manca il nome del materiale.');
        if (r.section === 'resistance' && !/^(\d+:)?[OBSI]$/.test(r[c.key])) add(t, r.row, c.header + ': "' + r[c.key] + '" non è una valutazione. Usare O, B, S oppure I, anche con la temperatura davanti (180:O).');
      });
    });
    Object.keys(count).forEach(function (k) { if (!count[k]) add(t, 0, 'manca ' + (k === 'names' ? 'la riga "' : 'la tabella "') + MATERIAL_SECTIONS[k] + '".'); });
  }

  rows('testimonials').forEach(function (r) {
    if (!r.quote) add(SITE_TABS.testimonials, r.row, 'manca la frase del cliente.');
    if (!r.author) add(SITE_TABS.testimonials, r.row, 'manca l’autore.');
  });

  if (!company_(book)) return;
  const cells = keyCells_(book, COMPANY_TAB, COMPANY), tab = { name: COMPANY_TAB };
  COMPANY.forEach(function (c) {
    const cell = cells[c.key];
    if (!cell) return add(tab, 0, 'manca la voce "' + c.label + '". ' + REPAIR);
    const value = fromCell_(c.type, cell.value), wrong = function (text) { add(tab, cell.row, '"' + c.label + '": ' + text); };
    if (value === '' || value === null) { if (c.needed) wrong('manca il valore.'); return; }
    if (c.type === 'text' && /\n/.test(value)) wrong('deve stare su una riga sola.');
    if (c.key === 'founded' && !(value % 1 === 0 && value >= 1800 && value <= new Date().getFullYear())) wrong('deve essere un anno di quattro cifre, non futuro.');
    if (c.key === 'email' && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;.]{2,}$/.test(value)) wrong('"' + value + '" non sembra un indirizzo email.');
    if (c.key === 'country' && !/^[A-Z]{2}$/.test(value)) wrong('servono due lettere maiuscole (IT).');
    if (c.key === 'imagesDefault' && !PICTURE_KINDS[value]) wrong('scegliere Foto oppure Disegno.');
    if (c.key !== 'currencies') return;
    const list = currencyList_(value), bank = savedRates_();
    list.forEach(function (x, i) {
      if (!/^[A-Z]{3}$/.test(x)) wrong('"' + x + '" non è una sigla di tre lettere maiuscole (EUR, GBP, USD).');
      else if (list.indexOf(x) < i) wrong('la sigla ' + x + ' è ripetuta.');
      else if (bank && x !== 'EUR' && !(bank.rates[x] > 0)) wrong('la Banca centrale europea non pubblica il cambio di ' + x + ': toglierla.');
    });
    if (list.indexOf('EUR') < 0) wrong('EUR deve esserci sempre.');
  });
}

function problemsText_(problems) {
  const shown = problems.slice(0, 20).map(function (p) { return '• ' + p.tab + (p.row ? ', riga ' + p.row : '') + ': ' + p.text; });
  if (problems.length > shown.length) shown.push('… e altri ' + (problems.length - shown.length) + '.');
  return shown.join('\n');
}

function checkText_() {
  const problems = findProblems_(SpreadsheetApp.getActiveSpreadsheet());
  return problems.length ? (problems.length === 1 ? 'C’è 1 cosa da correggere:' : 'Ci sono ' + problems.length + ' cose da correggere:') + '\n\n' + problemsText_(problems)
    : 'Tutto a posto: i dati sono pronti per essere pubblicati.';
}

// ==== Automatic translation =====================================================================
// "Testi" remembers the Italian each translation was made from; "Da aggiornare" lists the languages that no longer
// match it. An empty "Da aggiornare" beside a changed Italian text means that nobody has looked at the change yet.

const TRANSLATE_MS = 4.5 * 60 * 1000; // Google stops a run after 6 minutes
const DAILY_TRANSLATE_MS = 3 * 60 * 1000;
const PUBLISH_TRANSLATE_MS = 90 * 1000;
const BATCH_TEXTS = 25;
const BATCH_CHARS = 3000;
// {placeholders} and brand names: they come back from a translation exactly as they went in, or it is thrown away
const KEEP = /\{\w+\}|ANAS[\/ ]\d+®?|Silikone®?(?: HW\/\d+®?)?|Viton®?|Haurio|Guko|Sil-Food/g;
// "courtesy translation: the Italian text prevails": it exists only in the other languages
const NEVER_TRANSLATED = ['terms.note'];

function placeholders_(text) {
  return Array.from(new Set(String(text).match(/\{\w+\}/g) || [])).sort().join(' ');
}

function translatable_(r) {
  return Boolean(r.key && r.it) && NEVER_TRANSLATED.indexOf(r.key) < 0;
}

/** Languages of a row of "Testi" that no longer match its Italian; `afresh` ignores what "Da aggiornare" says. */
function staleLangs_(r, afresh) {
  if (!translatable_(r) || !r.source || r.source === r.it) return [];
  const listed = afresh ? [] : r.pending.toLowerCase().split(/[\s,;]+/).filter(function (l) { return LANGS[l]; });
  return listed.length ? listed : Object.keys(LANGS).filter(function (l) { return r[l]; });
}

/** An old translation that would break the new page: left out until it is translated again. */
function outdated_(r, lang) {
  return staleLangs_(r).indexOf(lang) >= 0 && placeholders_(r[lang]) !== placeholders_(r.it);
}

/** Nothing is translated before the first import, or the machine would take the place of the site's translations. */
function canTranslate_(data) {
  return Boolean(data.texts && data.translations) && (data.translations.rows.length > 0 || wasImported_('translations'));
}

/** Italian texts on the site, by kind (same list as scripts/i18n-check.mjs); `complete` = the tabs they come from are filled. */
function usedTexts_(data) {
  const rows = function (k) { return data[k] ? data[k].rows : []; };
  const list = function (values) { return Array.from(new Set(values.filter(String))); };
  const catalog = [], quotes = [];
  rows('products').forEach(function (p) { catalog.push.apply(catalog, [p.name, p.summary, p.material, p.use].concat(p.features, p.howto)); });
  rows('variants').forEach(function (v) { catalog.push(v.group, v.label); });
  rows('materials').forEach(function (m) {
    if (m.section === 'names') return;
    catalog.push(m.label);
    if (m.section === 'mechanical' && m.translate === true) for (let i = 1; i <= MATERIAL_COLUMNS; i++) catalog.push(m['m' + i]);
  });
  rows('testimonials').forEach(function (t) { quotes.push(t.quote, t.role); });
  return {
    texts: { catalog: list(catalog), guide: list(rows('guide').map(function (g) { return g.fluid; })), testimonial: list(quotes) },
    complete: { catalog: rows('products').length > 0 && rows('variants').length > 0 && rows('materials').length > 0, guide: rows('guide').length > 0, testimonial: Boolean(data.testimonials) },
  };
}

/** One row in "Traduzioni" for every Italian text in use; the others are marked, never deleted. Call inside withLock_. */
function syncTranslations_(book) {
  const data = readAll_(book), used = usedTexts_(data), table = data.translations, col = table.cols.Stato, present = {};
  const inUse = {};
  Object.keys(TEXT_KINDS).forEach(function (kind) { inUse[kind] = new Set(used.texts[kind]); });
  table.rows.forEach(function (r) {
    present[r.kind + '|' + r.it] = true;
    if (!TEXT_KINDS[r.kind] || !col) return;
    const now = inUse[r.kind].has(r.it);
    if (!now && used.complete[r.kind] && r.state !== TEXT_STATE.unused) table.sheet.getRange(r.row, col).setValue(TEXT_STATE.unused);
    if (now && r.state === TEXT_STATE.unused) table.sheet.getRange(r.row, col).setValue(TEXT_STATE.auto);
  });
  const fresh = [];
  Object.keys(TEXT_KINDS).forEach(function (kind) {
    used.texts[kind].forEach(function (it) { if (!present[kind + '|' + it]) fresh.push({ it: it, kind: kind, state: '' }); });
  });
  addRows_(book, SITE_TABS.translations, fresh);
}

/** Brings "Da aggiornare" up to date in "Testi". Call inside withLock_. */
function syncTexts_(book) {
  const table = readTab_(book, SITE_TABS.texts);
  table.rows.forEach(function (r) { if (translatable_(r)) writeStale_(table, r, staleLangs_(r)); });
}

/** Languages still to update; when none is left, the translations belong to the Italian as it is now. */
function writeStale_(table, r, langs) {
  const text = langs.join(', ').toUpperCase();
  if (r.pending !== text) table.sheet.getRange(r.row, table.cols['Da aggiornare']).setValue(text);
  if (!langs.length && r.source !== r.it) table.sheet.getRange(r.row, table.cols['Italiano tradotto']).setValue(toCell_('text', r.it));
  r.pending = text;
  if (!langs.length) r.source = r.it;
}

/** Everything left to translate, one entry per text and language. */
function translationJobs_(data) {
  const jobs = [];
  if (!canTranslate_(data)) return jobs;
  Object.keys(LANGS).forEach(function (lang) {
    data.texts.rows.forEach(function (r) {
      if (translatable_(r) && (!r[lang] || staleLangs_(r).indexOf(lang) >= 0)) jobs.push({ tab: 'texts', id: r.key, name: r.key, lang: lang, it: r.it, old: r[lang] });
    });
    data.translations.rows.forEach(function (r) {
      if (r.it && TEXT_KINDS[r.kind] && r.state !== TEXT_STATE.unused && !r[lang]) jobs.push({ tab: 'translations', id: r.kind + '|' + r.it, name: r.it, lang: lang, it: r.it, old: '' });
    });
  });
  return jobs;
}

/** How many Italian texts still miss a translation or have an old one, new ones without a row included. */
function waitingTexts_(data) {
  if (!canTranslate_(data)) return 0;
  const used = usedTexts_(data).texts, ids = new Set(translationJobs_(data).map(function (j) { return j.id; }));
  const present = new Set(data.translations.rows.map(function (r) { return r.kind + '|' + r.it; }));
  Object.keys(used).forEach(function (kind) { used[kind].forEach(function (it) { if (!present.has(kind + '|' + it)) ids.add(kind + '|' + it); }); });
  return ids.size;
}

/**
 * Fills the empty translations and renews those whose Italian changed, for at most `budget` milliseconds. What is left
 * is taken up by the next run. The lock is not held while Google translates: an order must not wait.
 */
function translateTexts_(book, budget) {
  const started = Date.now();
  const report = { ready: true, done: 0, left: 0, lost: [], failed: false };
  if (!canTranslate_(readAll_(book))) return Object.assign(report, { ready: false });
  withLock_(function () { syncTranslations_(book); syncTexts_(book); });
  const queue = batches_(translationJobs_(readAll_(book)));
  let failures = 0;
  while (queue.length && failures < 2 && Date.now() - started <= budget) {
    const batch = queue.shift();
    let results;
    try {
      results = translateBatch_(batch);
    } catch (err) {
      console.error('LanguageApp: ' + err);
      report.failed = true;
      if (batch.length > 1) { // one text may be the cause: try them alone, and give up after two failures in a row
        queue.unshift.apply(queue, batch.map(function (j) { return [j]; }));
        Utilities.sleep(1000);
      } else {
        failures++;
        report.left++;
      }
      continue;
    }
    failures = 0;
    withLock_(function () { storeTranslations_(book, batch, results); });
    batch.forEach(function (job, i) {
      if (results[i] !== null) report.done++;
      else report.lost.push(job.name.slice(0, 60) + ' (' + job.lang.toUpperCase() + ')');
    });
  }
  queue.forEach(function (batch) { report.left += batch.length; });
  report.failed = report.failed && report.left > 0;
  return report;
}

/** Jobs of one language together, up to a size sent in one call. */
function batches_(jobs) {
  const out = [];
  let chars = 0;
  jobs.forEach(function (job) {
    const last = out[out.length - 1];
    if (last && last[0].lang === job.lang && last.length < BATCH_TEXTS && chars + job.it.length <= BATCH_CHARS) { last.push(job); chars += job.it.length; }
    else { out.push([job]); chars = job.it.length; }
  });
  return out;
}

/** Translations of one batch, in its order; null where a placeholder or a brand name did not survive. */
function translateBatch_(batch) {
  const lang = batch[0].lang, results = new Array(batch.length).fill(null), send = [];
  const ask = function (html) { return LanguageApp.translate(html, 'it', lang, { contentType: 'html' }); };
  // sizes and symbols are the same in every language
  batch.forEach(function (job, i) { if (/\p{L}/u.test(job.it.replace(KEEP, ''))) send.push(i); else results[i] = job.it; });
  if (send.length > 1) {
    const html = ask(send.map(function (i) { return '<p id="t' + i + '">' + protectText_(batch[i].it) + '</p>'; }).join('\n'));
    const parts = {}, paragraph = /<p id\s*=\s*["']?t(\d+)["']?\s*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = paragraph.exec(html))) parts[m[1]] = m[1] in parts ? '' : m[2];
    send.forEach(function (i) { if (parts[i]) results[i] = restoreText_(parts[i], batch[i].it); });
  }
  // alone, or once more alone when it came back damaged from the batch
  send.forEach(function (i) { if (results[i] === null) results[i] = restoreText_(ask(protectText_(batch[i].it)), batch[i].it); });
  return results;
}

/** Html for the translator, with the parts of KEEP marked as not to be translated. */
function protectText_(text) {
  const words = text.match(KEEP) || [];
  return text.split(KEEP).map(function (piece, i) {
    return esc_(piece) + (i < words.length ? '<span translate="no" class="notranslate">' + words[i] + '</span>' : '');
  }).join('').replace(/\n/g, '<br>');
}

/** Plain text of a translation, or null when it is empty, still has tags in it, or lost something of KEEP. */
function restoreText_(html, it) {
  const text = String(html).replace(/\s+/g, ' ').replace(/<\/span>\s+(?=[,.)])/gi, '').replace(/<\/?span[^>]*>/gi, '').replace(/ ?<br\s*\/?> ?/gi, '\n');
  if (/<\/?[a-z][^>]*>/i.test(text)) return null;
  const plain = text.replace(/&#(\d+);/g, function (_, n) { return String.fromCodePoint(Number(n)); }).replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCodePoint(parseInt(n, 16)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
  const kept = function (s) { return (s.match(KEEP) || []).sort().join('|'); };
  return plain && kept(plain) === kept(it) ? plain : null;
}

/** Writes a batch where the sheet still is as it was when the batch was made: rows may have moved, people may have typed. */
function storeTranslations_(book, batch, results) {
  ['texts', 'translations'].forEach(function (key) {
    if (!batch.some(function (j) { return j.tab === key; })) return;
    const table = readTab_(book, SITE_TABS[key]), byId = {};
    table.rows.forEach(function (r) { byId[key === 'texts' ? r.key : r.kind + '|' + r.it] = r; });
    batch.forEach(function (job, i) {
      const r = job.tab === key && byId[job.id];
      if (!r || r.it !== job.it || r[job.lang] !== job.old) return;
      const result = results[i], stale = key === 'texts' ? staleLangs_(r) : [];
      if (result !== null || job.old) table.sheet.getRange(r.row, table.cols[LANGS[job.lang]]).setValue(toCell_('text', result === null ? '' : result));
      r[job.lang] = result || '';
      if (key === 'texts') writeStale_(table, r, stale.filter(function (l) { return l !== job.lang; }));
      else if (result !== null && r.state !== TEXT_STATE.auto) {
        table.sheet.getRange(r.row, table.cols.Stato).setValue(TEXT_STATE.auto);
        r.state = TEXT_STATE.auto;
      }
    });
  });
}

function translateNow_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const report = translateTexts_(book, TRANSLATE_MS);
  updateProgress_(book);
  return { ok: report.ready, message: translationText_(report) };
}

function translationText_(report) {
  if (!report.ready) return 'Le traduzioni del sito non sono ancora nel foglio. Prima usare il menu Ascenso > Manutenzione > Importa i dati dal sito.';
  const out = [report.done ? (report.done === 1 ? 'Scritta 1 traduzione.' : 'Scritte ' + report.done + ' traduzioni.') + ' Sono automatiche: conviene farle leggere a chi conosce la lingua.'
    : report.left || report.lost.length ? '' : 'Non ci sono testi nuovi da tradurre.'];
  if (report.failed) out.push('Il traduttore di Google non risponde o ha raggiunto il limite di oggi. Traduzioni ancora da fare: ' + report.left + '. Il programma riprova domani mattina; oppure usare "Traduci i testi nuovi" più tardi.');
  else if (report.left) out.push('Il tempo è finito prima della fine. Traduzioni ancora da fare: ' + report.left + '. Per continuare usare "Traduci i testi nuovi".');
  if (report.lost.length) {
    out.push('Da tradurre a mano, perché il traduttore ha cambiato un nome di prodotto o una parola tra parentesi graffe: ' + report.lost.slice(0, 8).join('; ') +
      (report.lost.length > 8 ? '; e altre ' + (report.lost.length - 8) : '') + '.');
  }
  if (report.left || report.lost.length) out.push('Dove manca una traduzione il sito mostra l’inglese o l’italiano.');
  return out.filter(String).join('\n\n');
}

/** Rows and language columns touched by a change typed in a tab. */
function touched_(table, range) {
  const inside = function (col) { return col >= range.getColumn() && col <= range.getLastColumn(); };
  return {
    rows: table.rows.filter(function (r) { return r.row >= range.getRow() && r.row <= range.getLastRow(); }),
    langs: Object.keys(LANGS).filter(function (l) { return inside(table.cols[LANGS[l]]); }),
    has: function (header) { return inside(table.cols[header]); },
  };
}

/** A translation corrected by a person counts as checked, unless the state was chosen in the same change. */
function translationsEdited_(book, range) {
  const table = readTab_(book, SITE_TABS.translations), hit = touched_(table, range);
  if (hit.has('Stato')) return;
  hit.rows.forEach(function (r) {
    if (r.state !== TEXT_STATE.checked && r.state !== TEXT_STATE.unused && hit.langs.some(function (l) { return r[l]; })) table.sheet.getRange(r.row, table.cols.Stato).setValue(TEXT_STATE.checked);
  });
}

/** Italian changed: its translations are listed as old. A translation typed by a person is no longer old. */
function textsEdited_(book, range) {
  const table = readTab_(book, SITE_TABS.texts), hit = touched_(table, range), italian = hit.has('Italiano');
  if (!italian && !hit.langs.length && !hit.has('Da aggiornare')) return;
  hit.rows.forEach(function (r) {
    if (!translatable_(r)) return;
    if (!italian && !hit.langs.length) return r.pending ? undefined : writeStale_(table, r, []);
    writeStale_(table, r, staleLangs_(r, italian).filter(function (l) { return hit.langs.indexOf(l) < 0 || !r[l]; }));
  });
}

// ==== Exchange rates (information only) =========================================================

/** Last rates read from the European Central Bank: { date, rates }, or null. */
function savedRates_() {
  try { return JSON.parse(property_('BANK_RATES') || 'null'); } catch (err) { return null; }
}

/** Reads the bank's daily rates and rewrites "Cambi"; the old ones stay when the bank does not answer. */
function refreshRates_(book) {
  let feed = null;
  try {
    const res = UrlFetchApp.fetch(RATES_FEED, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) feed = parseRates_(res.getContentText());
  } catch (err) {
    console.error('Bank rates: ' + err);
  }
  if (feed) setProperty_('BANK_RATES', JSON.stringify(feed));
  writeRates_(book);
  return feed ? 'Cambi aggiornati: sono quelli del ' + italianDay_(feed.date) + '. Sono nella scheda Cambi.' : 'Non riesco a leggere i cambi della Banca centrale europea. Restano quelli di prima; riprovare più tardi.';
}

/** The bank's feed, read as scripts/update-rates.mjs does. */
function parseRates_(xml) {
  const date = String(xml).match(/time=['"](\d{4}-\d{2}-\d{2})['"]/), rates = {}, one = /currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g;
  let m;
  while ((m = one.exec(xml))) rates[m[1]] = Number(m[2]);
  return date && Object.keys(rates).length ? { date: date[1], rates: rates } : null;
}

function italianDay_(iso) {
  return iso.split('-').reverse().join('/');
}

function writeRates_(book) {
  const sheet = book.getSheetByName(RATES_TAB), bank = savedRates_(), site = company_(book);
  if (!sheet) return;
  const cols = columns_(sheet), width = sheet.getLastColumn(), count = sheet.getLastRow() - 1;
  if (RATES_HEADERS.some(function (h) { return !cols[h]; })) return;
  const markup = settings_(book).fxMarkupPct;
  const info = 'Solo per informazione: scrivere qui non cambia il sito. A ogni pubblicazione il sito prende i cambi dalla stessa fonte, la Banca centrale europea, e aggiunge la maggiorazione delle Impostazioni (ora ' + String(markup).replace('.', ',') + '%). Le fatture restano in euro.';
  const list = (site && site.currencies || []).filter(function (c) { return c !== 'EUR'; });
  const grid = (list.length ? list : ['']).map(function (c, i) {
    const rate = bank && bank.rates[c] || '';
    const values = [c, rate, rate && Math.round(rate * (1 + markup / 100) * 1e6) / 1e6, rate && italianDay_(bank.date), i ? '' : info];
    const line = new Array(width).fill('');
    RATES_HEADERS.forEach(function (h, k) { line[cols[h] - 1] = values[k]; });
    return line;
  });
  if (count > 0) sheet.getRange(2, 1, count, width).clearContent();
  ensureRows_(sheet, grid.length + 1);
  sheet.getRange(2, 1, grid.length, width).setValues(grid);
}

// ==== Publish ===================================================================================

const NO_TOKEN = 'Il collegamento per pubblicare non è ancora attivo: manca la chiave di GitHub. Chiedere a chi segue il sito di inserirla (Apps Script > Impostazioni progetto > Proprietà script > GITHUB_TOKEN). I dati nel foglio sono salvi.';

function pubblica() {
  guard_();
  return publish_();
}

function statoPubblicazione() {
  guard_();
  return publishState_();
}

/** Translates what is new, checks the data and starts the site's build on GitHub. Returns { ok, message, problems }. */
function publish_(alreadyTranslated) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let after = '';
  if (!alreadyTranslated && property_('GITHUB_TOKEN')) {
    // a text without translation is no reason to stop: the site shows english or italian in its place
    try {
      const report = translateTexts_(book, PUBLISH_TRANSLATE_MS);
      if (report.left || report.lost.length) after = '\n\n' + translationText_(report);
    } catch (err) {
      console.error('Translation before publishing: ' + err);
    }
  }
  const problems = findProblems_(book);
  if (problems.length) return { ok: false, message: 'Non ho pubblicato: il sito resta com’era. Correggere questi punti e riprovare:\n\n' + problemsText_(problems), problems: problems.length };
  if (!property_('GITHUB_TOKEN')) return { ok: false, message: NO_TOKEN };
  CacheService.getScriptCache().remove('picture-states');
  const data = readAll_(book), print = fingerprint_(book, data);
  const res = github_('post', '/dispatches', { ref: 'main' });
  if (res.code < 200 || res.code > 299) return { ok: false, message: 'Non ho pubblicato: il sito resta com’era. ' + githubError_(res.code) };
  const now = new Date();
  PropertiesService.getScriptProperties().setProperty('LAST_PUBLISH', String(now.getTime()));
  setProperty_('PUBLISHED_PRINT', print);
  if (data.testimonials && data.testimonials.rows.length) markImported_('testimonials');
  setHome_(book, HOME_ROWS.published, dateText_(now));
  updateProgress_(book);
  return { ok: true, message: 'Pubblicazione avviata. Il sito si aggiorna tra qualche minuto. Per sapere quando è finita: "Com’è andata la pubblicazione?".' + after };
}

/** Every morning, when "Pubblicazione automatica" is on: publishes what changed, or says by email why it could not. */
function autoPublish_(book) {
  CacheService.getScriptCache().remove('picture-states');
  if (!settings_(book).autoPublish || !updateProgress_(book).changed) return;
  const result = publish_(true);
  if (result.ok) return;
  const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyyMMdd');
  if (property_('PROBLEMS_MAILED') === today) return;
  const subject = 'Il sito non è stato aggiornato' + (result.problems ? ': ' + (result.problems === 1 ? '1 cosa' : result.problems + ' cose') + ' da correggere' : '');
  const text = ['La pubblicazione automatica di stamattina non è partita.', '', result.message, '', 'Dopo le correzioni si può usare "Pubblica sul sito", oppure aspettare domani mattina.'].join('\n');
  sendMail_({
    to: officeEmail_(), subject: subject, body: text + '\n\n' + book.getUrl(), name: 'Foglio Ascenso',
    htmlBody: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#14171f"><h2 style="margin:0 0 12px">' + esc_(subject) + '</h2><p style="white-space:pre-wrap">' + esc_(text) +
      '</p><p><a href="' + esc_(book.getUrl()) + '">Apri il foglio</a></p></div>',
  });
  setProperty_('PROBLEMS_MAILED', today);
}

function publishState_() {
  if (!property_('GITHUB_TOKEN')) return NO_TOKEN;
  const res = github_('get', '/runs?per_page=1');
  if (res.code !== 200) return githubError_(res.code);
  let run = null;
  try { run = (JSON.parse(res.text).workflow_runs || [])[0]; } catch (err) { return githubError_(0); }
  const asked = Number(property_('LAST_PUBLISH')) || 0;
  // github needs a few seconds to list a new run: until then the latest one is the previous publication
  if (asked && Date.now() - asked < 180000 && (!run || Date.parse(run.created_at) < asked - 30000)) return 'La pubblicazione è stata chiesta e sta per partire. Riprovare tra un minuto.';
  if (!run) return 'Il sito non è ancora stato pubblicato da qui.';
  const when = dateText_(new Date(run.created_at));
  if (run.status !== 'completed') return 'Pubblicazione in corso (iniziata il ' + when + '). Riprovare tra qualche minuto.';
  if (run.conclusion === 'success') return 'Pubblicazione riuscita (' + when + '). Il sito è aggiornato. Se non si vedono le modifiche, ricaricare la pagina.';
  if (run.conclusion === 'cancelled') return 'La pubblicazione del ' + when + ' è stata annullata, di solito perché ne è partita una più recente. Se le modifiche non si vedono, pubblicare di nuovo.';
  return 'La pubblicazione del ' + when + ' non è riuscita: il sito resta com’era. Avvisare chi segue il sito e mandare questo link:\n' + run.html_url;
}

function github_(method, path, body) {
  const url = 'https://api.github.com/repos/' + (property_('GITHUB_REPO') || 'ascenso-it/ascenso-it.github.io') + '/actions/workflows/' + (property_('GITHUB_WORKFLOW') || 'deploy-pages.yml') + path;
  const options = {
    method: method, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + property_('GITHUB_TOKEN').trim(), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  };
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  try {
    const res = UrlFetchApp.fetch(url, options);
    return { code: res.getResponseCode(), text: res.getContentText() };
  } catch (err) {
    // the error text is not logged: it could repeat the request, key included
    console.error('GitHub not reachable');
    return { code: 0, text: '' };
  }
}

function githubError_(code) {
  if (code === 401 || code === 403) return 'GitHub rifiuta la chiave (codice ' + code + '): forse è scaduta. Chiedere a chi segue il sito di rinnovarla.';
  if (code === 404 || code === 422) return 'GitHub non trova il sito o il suo programma di pubblicazione (codice ' + code + '). Avvisare chi segue il sito.';
  return 'GitHub non risponde' + (code ? ' (codice ' + code + ')' : '') + '. Riprovare tra qualche minuto.';
}

function dateText_(date) {
  return Utilities.formatDate(date, TIME_ZONE, 'dd/MM/yyyy HH:mm');
}

// ==== Stock =====================================================================================

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const result = fn();
    SpreadsheetApp.flush(); // before the next one in line reads the sheet
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** Installed trigger: runs at each change made by hand in the sheet (changes made by a script do not start it). */
function alModifica(e) {
  if (!fromTrigger_(e, 'alModifica') || !e.range || !isTriggerOwner_()) return;
  const sheet = e.range.getSheet();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const name = sheet.getName();
  if (name !== CONFIG.SHEET_REQUESTS && name !== TABS.variants.name) return siteEdit_(book, sheet, e.range);
  const cols = columns_(sheet);
  const touches = function (header) { return cols[header] >= e.range.getColumn() && cols[header] <= e.range.getLastColumn(); };
  const first = Math.max(2, e.range.getRow()), last = Math.min(e.range.getLastRow(), sheet.getLastRow());
  if (last < first) return;
  if (name === TABS.variants.name && TABS.variants.columns.some(function (c) { return !c.auto && !c.stock && touches(c.header); })) markChanged_(book);
  try {
    if (name === CONFIG.SHEET_REQUESTS && touches('Stato')) {
      const messages = withLock_(function () {
        const out = [];
        for (let row = first; row <= last; row++) out.push(applyStatus_(book, sheet, row));
        stockChanged_(book);
        return out.filter(String);
      });
      updateHome_(book);
      if (messages.length) toast_(book, messages.join('\n'));
    } else if (name === TABS.variants.name && ['Giacenza', 'Scorta minima', 'Giorni di riordino', 'Codice'].some(touches)) {
      withLock_(function () {
        if (first === last && e.range.getColumn() === e.range.getLastColumn() && touches('Giacenza')) logManualEdit_(book, sheet, cols, first, e.oldValue);
        stockChanged_(book);
      });
    }
  } catch (err) {
    console.error(err);
    toast_(book, 'Non sono riuscito ad aggiornare la giacenza. Rimettere la voce di prima e riprovare tra un minuto.');
  }
}

/** A change typed in the other tabs: notes that it waits for a publication and keeps the state of the translations. */
function siteEdit_(book, sheet, range) {
  const name = sheet.getName();
  const tabs = values_(TABS).concat(values_(SITE_TABS)).map(function (t) { return t.name; }).concat([COMPANY_TAB, SETTINGS_TAB]);
  if (tabs.indexOf(name) < 0) return;
  try {
    if (name === SITE_TABS.translations.name) translationsEdited_(book, range);
    if (name === SITE_TABS.texts.name) textsEdited_(book, range);
    if (name === COMPANY_TAB || name === SETTINGS_TAB) writeRates_(book);
    markChanged_(book);
  } catch (err) {
    console.error(err); // the next translation or publication works it out again
  }
}

/** Quick note in "Inizio"; the exact comparison is made by the panel, the morning check and the publication. */
function markChanged_(book) {
  const cell = homeCell_(book, HOME_ROWS.changes);
  if (cell && cell.getValue() !== 'sì') cell.setValue('sì');
}

function logManualEdit_(book, sheet, cols, row, oldValue) {
  const code = fromCell_('text', sheet.getRange(row, cols.Codice).getValue());
  const now = num_(sheet.getRange(row, cols.Giacenza).getValue());
  const before = numOrNull_(oldValue);
  if (!code || (now !== null && isNaN(now)) || now === before) return;
  logMoves_(book, [[new Date(), code, round_((now || 0) - (before || 0)), now === null ? '' : now, REASONS.manual, '']]);
}

/**
 * Moves stock to match the status of one request. "Scaricato" is the memory: filled = the pieces are out,
 * so choosing Confermata twice, or a repeated trigger, does nothing. Call inside withLock_.
 */
function applyStatus_(book, sheet, row) {
  const cols = columns_(sheet);
  const cells = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  const id = String(cells[cols.ID - 1]).trim(), status = cells[cols.Stato - 1], unloaded = cells[cols.Scaricato - 1];
  if (!id || cells[cols.Tipo - 1] !== 'order') return '';
  const mark = sheet.getRange(row, cols.Scaricato);
  const count = function (moved) { return moved.length + (moved.length === 1 ? ' codice.' : ' codici.'); };

  if (status === 'Confermata' && !unloaded) {
    const now = new Date();
    const done = moveStock_(book, requestLines_(book, id).map(function (l) { return { code: l.code, change: -l.qty }; }), REASONS.confirmed, id, now);
    mark.setValue(now);
    const short = done.moved.filter(function (m) { return m.stock < 0; }).map(function (m) { return m.code; });
    return id + ' confermata: ' + (done.moved.length ? 'giacenza aggiornata per ' + count(done.moved) : 'nessun codice con giacenza seguita.') +
      (short.length ? ' Non bastano i pezzi per: ' + short.join(', ') + '.' : '');
  }
  if (status === 'Annullata' && unloaded) {
    // what was really taken, from the log: lines or tracked codes may have changed since
    const net = {};
    moves_(book).forEach(function (m) { if (m.request === id) net[m.code] = round_((net[m.code] || 0) + m.change); });
    const back = Object.keys(net).filter(function (c) { return net[c] < 0; }).map(function (c) { return { code: c, change: -net[c] }; });
    const done = moveStock_(book, back, REASONS.cancelled, id, new Date());
    mark.setValue('');
    return id + ' annullata: ' + (done.moved.length ? 'pezzi rimessi in giacenza per ' + count(done.moved) : 'nessuna giacenza da rimettere.') +
      (done.skipped.length ? ' Non rimessi, perché la giacenza non è più seguita: ' + done.skipped.join(', ') + '.' : '');
  }
  if (status === 'Evasa' && !unloaded) return id + ' è Evasa ma non era mai stata Confermata: la giacenza non è cambiata. Per scaricarla scegliere prima Confermata, poi Evasa.';
  return '';
}

function requestLines_(book, id) {
  return records_(book.getSheetByName(CONFIG.SHEET_LINES))
    .filter(function (r) { return String(r.ID).trim() === id; })
    .map(function (r) { return { code: r.Codice, name: String(r.Prodotto), variant: String(r.Descrizione), note: String(r.Nota), qty: numOrNull_(r['Quantità']) || 0 }; });
}

/** Changes the stock of tracked codes and logs each change; codes without stock are skipped. Call inside withLock_. */
function moveStock_(book, changes, reason, request, now) {
  const codes = readTab_(book, TABS.variants);
  const rows = codes ? codes.rows : [];
  const moved = [], skipped = [], total = new Map();
  changes.forEach(function (c) {
    if (!c.change) return;
    const item = findCode_(rows, c.code);
    if (!item || numOrNull_(item.stock) === null) skipped.push(String(c.code));
    else total.set(item, (total.get(item) || 0) + c.change);
  });
  total.forEach(function (change, item) {
    const stock = round_(item.stock + change);
    codes.sheet.getRange(item.row, codes.cols.Giacenza).setValue(stock);
    moved.push({ code: item.code, change: round_(change), stock: stock });
  });
  logMoves_(book, moved.map(function (m) { return [now, m.code, m.change, m.stock, reason, request]; }));
  return { moved: moved, skipped: skipped };
}

/** Request lines saved before codes were stored as text hold 10305 for "010305": match those by value if only one fits. */
function findCode_(rows, code) {
  const text = fromCell_('text', code);
  if (!text) return undefined;
  const exact = rows.filter(function (r) { return r.code === text; });
  if (exact.length || typeof code !== 'number') return exact[0];
  const same = rows.filter(function (r) { return /^\d+$/.test(r.code) && Number(r.code) === code; });
  return same.length === 1 ? same[0] : undefined;
}

function logMoves_(book, rows) {
  if (rows.length) appendRows_(sheet_(book, MOVE_TAB, MOVE_HEADERS), MOVE_HEADERS, rows);
}

function moves_(book) {
  return records_(book.getSheetByName(MOVE_TAB)).map(function (r) {
    return { at: r.Data, code: fromCell_('text', r.Codice), change: numOrNull_(r.Variazione) || 0, reason: String(r.Motivo), request: String(r.Richiesta).trim() };
  });
}

function round_(n) {
  return Math.round(n * 1000) / 1000;
}

function stockChanged_(book) {
  updateStockColumns_(book, new Date());
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('stock');
}

/** Stock change typed in the panel. kind: carico (in), scarico (out), conta (counted). */
function recordMove_(input) {
  const code = text_(input && input.code, 40), qty = num_(input && input.qty), kind = input && input.kind;
  const labels = { carico: 'Carico', scarico: 'Scarico', conta: 'Conta di magazzino' };
  if (['carico', 'scarico', 'conta'].indexOf(kind) < 0) return { ok: false, message: 'Scegliere che cosa è successo: merce arrivata, merce uscita o conta.' };
  if (qty === null || isNaN(qty) || qty < 0 || (qty === 0 && kind !== 'conta')) return { ok: false, message: 'Scrivere quanti pezzi, con un numero.' };
  const book = SpreadsheetApp.getActiveSpreadsheet();
  return withLock_(function () {
    const codes = readTab_(book, TABS.variants);
    const item = codes && findCode_(codes.rows, code);
    if (!item) return { ok: false, message: 'Il codice "' + code + '" non c’è nella scheda Codici. Controllarlo e riprovare.' };
    const before = numOrNull_(item.stock);
    if (kind === 'scarico' && before === null) return { ok: false, message: 'La giacenza del codice ' + item.code + ' non è ancora seguita. Contare i pezzi e scegliere "Ho contato i pezzi".' };
    const after = round_(kind === 'conta' ? qty : (before || 0) + (kind === 'carico' ? qty : -qty));
    codes.sheet.getRange(item.row, codes.cols.Giacenza).setValue(after);
    const note = text_(input.note, 200);
    logMoves_(book, [[new Date(), item.code, round_(after - (before || 0)), after, labels[kind] + (note ? ': ' + note : ''), '']]);
    stockChanged_(book);
    return { ok: true, message: 'Fatto. Codice ' + item.code + ': giacenza ' + (before === null ? '' : 'da ' + before + ' ') + 'a ' + after + '. Il sito si aggiorna in circa un minuto.' };
  });
}

/** Fills ten codes with made-up stock, to try the site. Refused as soon as the data is declared real. */
function giacenzeDiProva() {
  guard_();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!settings_(book).testData) return tell_('Giacenze di prova', 'Non ho cambiato nulla: nelle Impostazioni "Dati di prova" è No, quindi le giacenze devono essere vere.');
  const count = withLock_(function () {
    const codes = readTab_(book, TABS.variants);
    const free = codes ? codes.rows.filter(function (r) { return r.code && r.stock === null; }) : [];
    if (!free.length) return 0;
    const now = new Date(), samples = [0, 3, 12, 40, 150, 8, 25, 75];
    const pieces = function (i) { return samples[i % samples.length]; };
    // one read and one write per column: a cell at a time is too slow for the whole catalogue
    const first = 2, count = codes.sheet.getLastRow() - 1;
    [['Giacenza', pieces], ['Scorta minima', function () { return 5; }], ['Giorni di riordino', function () { return 10; }]].forEach(function (column) {
      const range = codes.sheet.getRange(first, codes.cols[column[0]], count, 1), values = range.getValues();
      free.forEach(function (r, i) { values[r.row - first][0] = column[1](i); });
      range.setValues(values);
    });
    logMoves_(book, free.map(function (r, i) { return [now, r.code, pieces(i), pieces(i), REASONS.test, '']; }));
    stockChanged_(book);
    return free.length;
  });
  return tell_('Giacenze di prova', 'Ho scritto giacenze inventate per ' + count + ' codici, solo per provare il sito. Vanno sostituite con quelle vere prima di mettere "Dati di prova" su No.');
}

// ==== Restock forecast and alert ================================================================

/** Pieces that left for confirmed requests in the last 90 days, by code; a cancelled request does not count. */
function demand_(book, now) {
  const since = now.getTime() - DEMAND_DAYS * DAY_MS;
  const byRequest = {}, sold = {};
  moves_(book).forEach(function (m) {
    if (m.reason !== REASONS.confirmed && m.reason !== REASONS.cancelled) return;
    const key = m.request + '|' + m.code;
    const r = byRequest[key] = byRequest[key] || { code: m.code, qty: 0, at: 0 };
    r.qty -= m.change;
    if (m.reason === REASONS.confirmed && m.at instanceof Date) r.at = Math.max(r.at, m.at.getTime());
  });
  values_(byRequest).forEach(function (r) {
    if (r.at >= since && r.qty > 0) sold[r.code] = round_((sold[r.code] || 0) + r.qty);
  });
  return sold;
}

/** Writes the grey columns of "Codici" and returns the codes to reorder. */
function updateStockColumns_(book, now) {
  const codes = readTab_(book, TABS.variants);
  if (!codes || codes.missing.length || !codes.rows.length) return [];
  const sold = demand_(book, now), margin = settings_(book).safetyDays;
  const height = codes.sheet.getLastRow() - 1;
  const out = { 'Stato scorte': [], 'Venduti in 90 giorni': [], 'Giorni di copertura': [] };
  Object.keys(out).forEach(function (h) { for (let i = 0; i < height; i++) out[h].push(['']); });
  const flagged = [];
  codes.rows.forEach(function (r) {
    const stock = numOrNull_(r.stock), min = numOrNull_(r.minStock), lead = numOrNull_(r.leadDays), units = sold[r.code] || 0, i = r.row - 2;
    if (units) out['Venduti in 90 giorni'][i][0] = units;
    if (stock === null) return;
    const perDay = units / DEMAND_DAYS;
    const cover = units ? Math.max(0, Math.floor(stock / perDay)) : null;
    const needed = (lead || 0) + margin;
    const underMin = min !== null && stock <= min;
    const low = underMin || (units > 0 && stock / perDay < needed);
    if (cover !== null) out['Giorni di copertura'][i][0] = cover;
    out['Stato scorte'][i][0] = stock <= 0 ? STOCK_STATUS.out : low ? STOCK_STATUS.low : STOCK_STATUS.ok;
    if (low) {
      const target = Math.max(min === null ? 0 : min + 1, Math.ceil(perDay * needed));
      flagged.push({ row: r.row, code: r.code, product: r.product, label: [r.group, r.label].filter(String).join(' · '), stock: stock, min: min, cover: cover, lead: lead,
        order: Math.max(1, Math.ceil(target - stock)), underMin: underMin, alertAt: r.alertAt, alertStock: numOrNull_(r.alertStock) });
    }
  });
  Object.keys(out).forEach(function (h) { codes.sheet.getRange(2, codes.cols[h], height, 1).setValues(out[h]); });
  setHome_(book, HOME_ROWS.low, flagged.length);
  return flagged;
}

function controllaScorte() {
  guard_();
  return checkStock_();
}

/** Updates the forecast and emails the office the codes to reorder, each at most once a week unless its stock changed. */
function checkStock_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  return withLock_(function () {
    const now = new Date();
    const flagged = updateStockColumns_(book, now);
    setHome_(book, HOME_ROWS.checked, dateText_(now));
    const due = flagged.filter(function (f) { return !f.alertAt || now.getTime() - f.alertAt.getTime() >= REPEAT_ALERT_DAYS * DAY_MS || f.alertStock !== f.stock; });
    if (!flagged.length) return 'Scorte controllate: nessun codice da riordinare.';
    if (!due.length) return 'Codici da riordinare: ' + flagged.length + '. L’email è già stata mandata negli ultimi ' + REPEAT_ALERT_DAYS + ' giorni. Nella scheda Codici sono segnati in "Stato scorte".';
    mailRestock_(book, due, flagged.length - due.length);
    const sheet = book.getSheetByName(TABS.variants.name), cols = columns_(sheet);
    due.forEach(function (f) {
      sheet.getRange(f.row, cols['Ultimo avviso']).setValue(now);
      sheet.getRange(f.row, cols['Giacenza all’avviso']).setValue(f.stock);
    });
    return 'Codici da riordinare: ' + flagged.length + '. Ho mandato l’elenco a ' + officeEmail_() + '.';
  });
}

/** Installed trigger: every morning. */
function controlloGiornaliero(e) {
  if (!fromTrigger_(e, 'controlloGiornaliero') || !isTriggerOwner_()) return;
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const errors = [];
  // each step runs even if one before it failed
  [checkStock_, function () { updateHome_(book); }, function () { refreshRates_(book); }, function () { translateTexts_(book, DAILY_TRANSLATE_MS); },
    function () { autoPublish_(book); }, function () { updateProgress_(book); }].forEach(function (step) {
    try { step(); } catch (err) { console.error(err); errors.push(err); }
  });
  if (errors.length) throw errors[0]; // so that Google tells the owner by email
}

function mailRestock_(book, list, already) {
  const subject = (settings_(book).testData ? '[Dati di prova] ' : '') + (list.length === 1 ? 'Un codice da riordinare' : list.length + ' codici da riordinare');
  const rows = list.map(function (f) {
    return [f.code, f.product + (f.label ? ' (' + f.label + ')' : ''), String(f.stock), f.min === null ? '-' : String(f.min), f.cover === null ? '-' : f.cover + ' giorni',
      (f.stock < 0 ? 'Mancano pezzi già promessi. ' : f.underMin ? 'Giacenza al minimo o sotto. ' : 'Può finire prima che arrivi la nuova merce. ') + 'Riordinare almeno ' + f.order + ' pezzi' + (f.lead === null ? '' : ' (servono ' + f.lead + ' giorni)') + '.'];
  });
  const heads = ['Codice', 'Prodotto', 'Giacenza', 'Minimo', 'Copertura', 'Che cosa fare'];
  const after = (already ? 'Altri codici ancora da riordinare, già segnalati negli ultimi ' + REPEAT_ALERT_DAYS + ' giorni: ' + already + '. ' : '') +
    'La quantità indicata è solo quella che riporta la giacenza sopra la soglia. Quando la merce arriva: pannello Ascenso, "Aggiorna giacenza".';
  const td = 'padding:8px 10px;border-bottom:1px solid #e3e5ea;text-align:left;vertical-align:top';
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#14171f"><h2 style="margin:0 0 12px">' + esc_(subject) + '</h2><table style="border-collapse:collapse"><tr>' +
    heads.map(function (h) { return '<th style="' + td + ';background:#f6f6f3">' + h + '</th>'; }).join('') + '</tr>' +
    rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="' + td + '">' + esc_(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
    '</table><p>' + esc_(after) + '</p><p><a href="' + esc_(book.getUrl()) + '">Apri il foglio</a></p></div>';
  const plain = [subject, ''].concat(rows.map(function (r) { return r[0] + ' ' + r[1] + ': giacenza ' + r[2] + ', minimo ' + r[3] + ', copertura ' + r[4] + '. ' + r[5]; }), ['', after, book.getUrl()]).join('\n');
  sendMail_({ to: officeEmail_(), subject: subject, body: plain, htmlBody: html, name: 'Foglio Ascenso' });
}

// ==== Menu ======================================================================================

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('Ascenso')
    .addItem('Apri il pannello', 'apriPannello')
    .addSeparator()
    .addItem('Pubblica sul sito', 'menuPubblica')
    .addItem('Com’è andata la pubblicazione?', 'menuStato')
    .addItem('Controlla i dati', 'menuControlla')
    .addItem('Traduci i testi nuovi', 'menuTraduci')
    .addSeparator()
    .addItem('Aggiorna giacenza', 'apriGiacenza')
    .addItem('Richieste da confermare', 'apriRichieste')
    .addItem('Controlla le scorte adesso', 'menuScorte')
    .addSeparator()
    .addItem('Istruzioni', 'apriIstruzioni')
    .addSubMenu(ui.createMenu('Manutenzione')
      .addItem('Prepara o ripara il foglio', 'menuConfigura')
      .addItem('Importa i dati dal sito', 'importaDalSito')
      .addItem('Copia le immagini del sito in Drive', 'copiaImmaginiDalSito')
      .addItem('Aggiorna i cambi', 'menuCambi')
      .addItem('Riempi i codici senza giacenza con giacenze di PROVA', 'giacenzeDiProva')
      .addItem('Sposta i controlli automatici su questo account', 'menuAutomazioni'))
    .addToUi();
}

function menuPubblica() { guard_(); const r = publish_(); return tell_(r.ok ? 'Pubblicazione avviata' : 'Non pubblicato', r.message); }
function menuStato() { guard_(); return tell_('Pubblicazione', publishState_()); }
function menuControlla() { guard_(); return tell_('Controllo dei dati', checkText_()); }
function menuScorte() { guard_(); return tell_('Controllo delle scorte', checkStock_()); }
function menuTraduci() { guard_(); return tell_('Traduzioni', translateNow_().message); }
function menuCambi() { guard_(); return tell_('Cambi', refreshRates_(SpreadsheetApp.getActiveSpreadsheet())); }

/** Prepares the sheet, then offers to fill the tabs that are still empty. */
function menuConfigura() {
  guard_();
  const message = configura();
  const book = SpreadsheetApp.getActiveSpreadsheet(), empty = emptySections_(book);
  if (!empty.length) return tell_('Foglio pronto', message);
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert('Foglio pronto', 'Queste schede sono ancora vuote: ' + sectionNames_(empty) + '.\n\nRiempirle adesso con i dati del sito? Le altre schede non cambiano.', ui.ButtonSet.YES_NO);
  return answer === ui.Button.YES ? importFromSite_(book, false) : message;
}

function menuAutomazioni() { guard_(); return tell_('Controlli automatici', installTriggers_(true)); }
function apriPannello() { guard_(); showPanel_('home'); }
function apriGiacenza() { guard_(); showPanel_('stock'); }
function apriRichieste() { guard_(); showPanel_('requests'); }
function apriIstruzioni() { guard_(); showPanel_('help'); }

/** Shows a message, where there is someone to read it, and returns it. */
function tell_(title, text) {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(title, text, ui.ButtonSet.OK);
  } catch (err) {
    console.log(title + ': ' + text);
  }
  return text;
}

function toast_(book, text) {
  try { book.toast(text, 'Ascenso', 12); } catch (err) { console.log(text); }
}

// ==== Panel: the same page in the sheet's sidebar and on the phone ===============================
// On the phone it is opened as <second deployment>/exec?q=panel (docs: run as the visitor, Google sign-in).

/**
 * The refusal is plain text on purpose: any HtmlService page, even an empty one, would hand the visitor
 * google.script.run, and the public deployment runs as the owner.
 */
function panelPage_() {
  if (!staffEmail_()) {
    return ContentService.createTextOutput('Il pannello non è disponibile qui.\n\nAprire il link del pannello ed entrare con l’account Google che può modificare il foglio Ascenso.')
      .setMimeType(ContentService.MimeType.TEXT);
  }
  return HtmlService.createHtmlOutput(panelHtml_('home')).setTitle('Pannello Ascenso').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function showPanel_(view) {
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutput(panelHtml_(view)).setTitle('Ascenso'));
}

/** The only function the panel calls. Answers { ok, message } plus the lists asked for; dates go as text. */
function pannello(action, input) {
  guard_();
  switch (action) {
    case 'home': return home_();
    case 'state': return { ok: true, message: publishState_() };
    case 'publish': return withHome_(publish_());
    case 'translate': return withHome_(translateNow_());
    case 'check': return { ok: true, message: checkText_() };
    case 'search': return searchCodes_(input);
    case 'move': return recordMove_(input);
    case 'requests': return listRequests_();
    case 'decide': return decideRequest_(input);
    default: return { ok: false, message: 'Comando non riconosciuto.' };
  }
}

function home_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const value = function (label) { const cell = homeCell_(book, label); return cell ? String(cell.getValue()) : '-'; };
  const progress = updateProgress_(book);
  return { ok: true, published: value(HOME_ROWS.published), changed: progress.changed, waiting: progress.waiting, low: value(HOME_ROWS.low), requests: openRequests_(book).length };
}

/** An answer with the fresh figures for the top of the panel; without them if they cannot be read. */
function withHome_(result) {
  try { result.home = home_(); } catch (err) { console.error(err); }
  return result;
}

/** Codes whose number, product, description or sizes contain every word typed. */
function searchCodes_(query) {
  const words = text_(query, 80).toLowerCase().split(/\s+/).filter(String);
  if (!words.length) return { ok: false, message: 'Scrivere un codice o il nome di un prodotto.', items: [] };
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const names = {};
  (readTab_(book, TABS.products) || { rows: [] }).rows.forEach(function (p) { names[p.slug] = p.name; });
  const found = (readTab_(book, TABS.variants) || { rows: [] }).rows.filter(function (r) { return r.code; }).map(function (r) {
    const sizes = TABS.variants.columns.filter(function (c) { return c.size && numOrNull_(r[c.key]) !== null; })
      .map(function (c) { return c.header.replace(/ \((.+)\)$/, '') + ' ' + String(r[c.key]).replace('.', ',') + (c.key === 'volume_ml' ? ' ml' : ' mm'); });
    return { code: r.code, name: names[r.product] || r.product, detail: [r.group, r.label].concat(sizes).filter(String).join(' · '), stock: numOrNull_(r.stock), slug: r.product };
  }).filter(function (i) {
    const all = [i.code, i.name, i.slug, i.detail].join(' ').toLowerCase();
    return words.every(function (w) { return all.indexOf(w) >= 0; });
  });
  const typed = words.join(' ');
  found.sort(function (a, b) { return Number(b.code.toLowerCase() === typed) - Number(a.code.toLowerCase() === typed); });
  return {
    ok: found.length > 0, items: found.slice(0, 20),
    message: !found.length ? 'Nessun codice trovato. Provare con meno parole.' : found.length > 20 ? 'Trovati ' + found.length + ' codici: ecco i primi 20. Aggiungere una parola o una misura per restringere.' : 'Toccare il codice giusto.',
  };
}

function listRequests_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const open = openRequests_(book);
  const codes = (readTab_(book, TABS.variants) || { rows: [] }).rows;
  const shown = open.slice(0, 20);
  return {
    ok: true,
    message: !open.length ? 'Non ci sono richieste da confermare.' : open.length === 1 ? 'C’è 1 richiesta da confermare.' : 'Ci sono ' + open.length + ' richieste da confermare' + (open.length > 20 ? ': ecco le prime 20.' : '.'),
    items: shown.map(function (r) {
      const id = String(r.ID).trim();
      return {
        id: id, date: r.Data instanceof Date ? dateText_(r.Data) : String(r.Data), who: [r.Azienda, r.Nome].map(String).filter(String).join(', '),
        email: String(r.Email), phone: String(r.Telefono), place: [r['Città'], r.Paese].map(String).filter(String).join(', '), notes: String(r.Note),
        lines: requestLines_(book, id).map(function (l) {
          const item = findCode_(codes, l.code);
          return { code: item ? item.code : String(l.code), name: l.name, variant: l.variant, note: l.note, qty: l.qty, stock: item ? numOrNull_(item.stock) : null };
        }),
      };
    }),
  };
}

/** Confirms or cancels a waiting request from the panel, with the same rules as the Stato column. */
function decideRequest_(input) {
  const id = text_(input && input.id, 40), status = input && input.status;
  if (status !== 'Confermata' && status !== 'Annullata') return { ok: false, message: 'Scegliere Conferma oppure Annulla.' };
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const result = withLock_(function () {
    const sheet = book.getSheetByName(CONFIG.SHEET_REQUESTS);
    const request = records_(sheet).filter(function (r) { return id && String(r.ID).trim() === id; })[0];
    const cols = sheet ? columns_(sheet) : {};
    if (!request) return { ok: false, message: 'Non trovo più la richiesta ' + id + '.' };
    if (!cols.Stato || !cols.Scaricato) return { ok: false, message: 'Mancano le colonne Stato e Scaricato. Al computer: ' + REPAIR };
    if (!isOpen_(request)) return { ok: false, message: 'La richiesta ' + id + ' è già ' + request.Stato + ': non è cambiato nulla.' };
    const cell = sheet.getRange(request.row, cols.Stato);
    cell.setValue(status);
    let message;
    try {
      message = applyStatus_(book, sheet, request.row);
    } catch (err) {
      cell.setValue(request.Stato);
      throw err;
    }
    stockChanged_(book);
    return { ok: true, message: (message || id + ' annullata: la giacenza non è cambiata.') + ' Al cliente non parte nessuna email: rispondere alla sua richiesta.' };
  });
  updateHome_(book);
  return result;
}

const PANEL_STYLE = '*{box-sizing:border-box}body{font:18px/1.45 Arial,Helvetica,sans-serif;color:#14171f;margin:0;padding:16px;background:#fff}main{max-width:560px;margin:0 auto}' +
  'button{display:block;width:100%;min-height:60px;margin:0 0 12px;padding:12px 16px;font:bold 18px/1.3 Arial,Helvetica,sans-serif;text-align:left;color:#14171f;background:#fff;border:2px solid #14171f;border-radius:10px;cursor:pointer}' +
  'button.main{background:#14171f;color:#fff}button.no{color:#a11212;border-color:#a11212}button small{display:block;font-weight:normal;font-size:16px}' +
  'button:focus-visible,input:focus-visible{outline:4px solid #2563eb;outline-offset:2px}button:disabled{opacity:.5}' +
  'h1{font-size:24px;margin:0 0 12px}h2{font-size:20px;margin:0 0 6px}label,legend{display:block;font-weight:bold;margin:0 0 6px;padding:0}fieldset{border:0;margin:0 0 12px;padding:0}' +
  'input[type=text]{width:100%;min-height:54px;font-size:20px;padding:10px;border:2px solid #14171f;border-radius:10px;margin:0 0 14px}' +
  '.pick{font-weight:normal;padding:12px 0;margin:0;border-bottom:1px solid #d0d5dd}.pick input{width:24px;height:24px;vertical-align:middle;margin:0 12px 0 0}' +
  '#msg{white-space:pre-wrap;overflow-wrap:anywhere;padding:14px;margin:0 0 16px;background:#fef9c3;border-left:6px solid #14171f}#msg:empty,[hidden]{display:none!important}' +
  '.card{border:2px solid #14171f;border-radius:10px;padding:14px;margin:0 0 18px;overflow-wrap:anywhere}.card ul,ol{padding-left:22px;margin:10px 0 14px}li{margin:0 0 10px}p{margin:0 0 8px}a{color:#1d4ed8}';

// runs in the browser: data from the server is only ever set as text, never as html
const PANEL_SCRIPT = `
var $ = function (id) { return document.getElementById(id); }, busy = false, chosen = null;
function el(tag, text, cls) { var n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; }
function say(t) { $('msg').textContent = t || ''; if (t) window.scrollTo(0, 0); }
function lock(on) { busy = on; [].forEach.call(document.querySelectorAll('button'), function (b) { b.disabled = on; }); }
function ask(action, input, done, failed) {
  if (busy) return;
  lock(true); say('Un momento…');
  google.script.run
    .withSuccessHandler(function (r) { lock(false); say(r.message); if (r.home) facts(r.home); done && done(r); })
    .withFailureHandler(function (e) {
      lock(false);
      say(/Non autorizzato/.test(e && e.message) ? e.message : failed || 'Qualcosa non ha funzionato. Riprovare tra un minuto; se succede ancora, avvisare chi segue il sito.');
    }).pannello(action, input === undefined ? null : input);
}
function facts(r) {
  $('facts').textContent = 'Ultima pubblicazione: ' + r.published + '\\nModifiche da pubblicare: ' + (r.changed ? 'sì' : 'no') + ' · Testi da tradurre: ' + r.waiting +
    '\\nCodici da riordinare: ' + r.low + '\\nRichieste da confermare: ' + r.requests;
}
function show(view, keep) {
  ['home', 'stock', 'requests', 'help'].forEach(function (v) { $(v).hidden = v !== view; });
  $('back').hidden = view === 'home';
  if (!keep) say('');
  if (view === 'home' && !keep) ask('home', null, facts);
  if (view === 'requests') ask('requests', null, list);
  if (view === 'stock') { $('move').hidden = true; $('found').textContent = ''; }
}
function pieces(n) { return n === null ? 'giacenza non seguita' : 'giacenza ' + n; }
function found(r) {
  $('found').textContent = ''; $('move').hidden = true;
  r.items.forEach(function (i) {
    var b = el('button', i.code + ' · ' + i.name);
    b.appendChild(el('small', (i.detail ? i.detail + ' · ' : '') + pieces(i.stock)));
    b.onclick = function () {
      chosen = i.code; $('found').textContent = ''; $('move').hidden = false; say('');
      $('which').textContent = i.code + ' · ' + i.name; $('now').textContent = (i.detail ? i.detail + ' · ' : '') + pieces(i.stock);
    };
    $('found').appendChild(b);
  });
}
function list(r) {
  $('requests').textContent = '';
  r.items.forEach(function (q) {
    var c = el('div', '', 'card');
    c.appendChild(el('h2', q.who)); c.appendChild(el('p', q.id + ' · ' + q.date + (q.place ? ' · ' + q.place : '')));
    var p = el('p'), a = el('a', q.email); a.href = 'mailto:' + encodeURIComponent(q.email) + '?subject=' + encodeURIComponent('Ascenso ' + q.id); a.target = '_top'; p.appendChild(a); c.appendChild(p);
    if (q.phone) { p = el('p'); a = el('a', q.phone); a.href = 'tel:' + q.phone.replace(/[^+0-9]/g, ''); a.target = '_top'; p.appendChild(a); c.appendChild(p); }
    var u = el('ul');
    q.lines.forEach(function (l) { u.appendChild(el('li', l.qty + ' × ' + (l.code ? l.code + ' ' : '') + l.name + (l.variant ? ' (' + l.variant + ')' : '') + (l.note ? ' [' + l.note + ']' : '') + ' · ' + pieces(l.stock))); });
    c.appendChild(u);
    if (q.notes) c.appendChild(el('p', 'Note: ' + q.notes));
    [['Confermata', 'Conferma', 'main'], ['Annullata', 'Annulla la richiesta', 'no']].forEach(function (d) {
      var b = el('button', d[1], d[2]), sure = false;
      b.onclick = function () {
        if (!sure) { sure = true; b.textContent = 'Toccare ancora per ' + (d[0] === 'Confermata' ? 'confermare' : 'annullare'); setTimeout(function () { sure = false; b.textContent = d[1]; }, 5000); return; }
        ask('decide', { id: q.id, status: d[0] }, function (r) { if (r.ok) c.remove(); }, 'Non so se la richiesta è stata aggiornata. Riaprire l’elenco e controllare.');
      };
      c.appendChild(b);
    });
    $('requests').appendChild(c);
  });
}
[].forEach.call(document.querySelectorAll('[data-view]'), function (b) { b.onclick = function () { show(b.getAttribute('data-view')); }; });
[].forEach.call(document.querySelectorAll('[data-do]'), function (b) { b.onclick = function () { ask(b.getAttribute('data-do')); }; });
$('find').onsubmit = function (e) { e.preventDefault(); ask('search', $('q').value, found); };
$('move').onsubmit = function (e) {
  e.preventDefault();
  ask('move', { code: chosen, qty: $('qty').value, note: $('note').value, kind: document.querySelector('input[name=kind]:checked').value }, function (r) {
    if (r.ok) { $('qty').value = $('note').value = $('q').value = ''; $('move').hidden = true; }
  }, 'Non so se la giacenza è stata salvata. Cercare di nuovo il codice e controllare prima di riprovare.');
};
show(document.body.getAttribute('data-start'));
`;

function panelHtml_(view) {
  return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><base target="_top"><style>' + PANEL_STYLE + '</style></head><body data-start="' + view + '"><main>' +
    '<button type="button" id="back" data-view="home" hidden>← Indietro</button><div id="msg" role="status" aria-live="polite"></div>' +
    '<section id="home" hidden><h1>Ascenso</h1><p id="facts" style="white-space:pre-line"></p>' +
    '<button type="button" data-view="requests">Richieste da confermare</button><button type="button" data-view="stock">Aggiorna giacenza</button>' +
    '<button type="button" data-do="check">Controlla i dati</button><button type="button" data-do="publish" class="main">Pubblica sul sito</button>' +
    '<button type="button" data-do="state">Com’è andata la pubblicazione?</button><button type="button" data-do="translate">Traduci i testi nuovi</button><button type="button" data-view="help">Istruzioni</button></section>' +
    '<section id="stock" hidden><h1>Aggiorna giacenza</h1><form id="find"><label for="q">Codice o nome del prodotto</label><input type="text" id="q" autocomplete="off" autocapitalize="off"><button>Cerca</button></form><div id="found"></div>' +
    '<form id="move" hidden><h2 id="which"></h2><p id="now"></p><fieldset><legend>Che cosa è successo?</legend>' +
    '<label class="pick"><input type="radio" name="kind" value="carico" checked>È arrivata merce (aggiungi)</label>' +
    '<label class="pick"><input type="radio" name="kind" value="scarico">È uscita merce (togli)</label>' +
    '<label class="pick"><input type="radio" name="kind" value="conta">Ho contato i pezzi (sostituisci)</label></fieldset>' +
    '<label for="qty">Quanti pezzi</label><input type="text" id="qty" inputmode="decimal" autocomplete="off"><label for="note">Nota (facoltativa)</label><input type="text" id="note" maxlength="200" autocomplete="off">' +
    '<button class="main">Salva</button></form></section>' +
    '<section id="requests" hidden></section>' +
    '<section id="help" hidden><h1>Istruzioni</h1><ol>' + INSTRUCTIONS.map(function (t) { return '<li>' + esc_(t) + '</li>'; }).join('') + '</ol></section>' +
    '</main><script>' + PANEL_SCRIPT + '</script></body></html>';
}
