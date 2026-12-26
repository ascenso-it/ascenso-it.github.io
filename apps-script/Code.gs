/**
 * Ascenso: order requests and contact messages from the website.
 *
 * This script lives inside a Google Sheet (Extensions > Apps Script). The site's forms post JSON to it;
 * it writes the request to the sheet, emails it to the office in an organised layout and sends the
 * customer a short confirmation. Setup steps are in docs/order-backend.md.
 */

const CONFIG = {
  // Where requests are emailed. Override without editing code: Project Settings > Script properties > ORDER_EMAIL.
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
  'Sped. paese', 'Sped. tempi', 'Sped. stima EUR', 'Sped. giorni', 'Peso stimato g'];
// Speed chosen in the shipping estimate, as shown to the office.
const SPEEDS = { economy: 'Economica', standard: 'Standard', express: 'Espresso' };
const LINE_HEADERS = ['ID', 'Data', 'Codice', 'Prodotto', 'Descrizione', 'Quantità', 'Nota', 'Prezzo EUR'];

// Text of the confirmation sent to the customer, in the language of the page they used.
const COPY = {
  it: { subject: 'Abbiamo ricevuto la vostra richiesta', hello: 'Buongiorno', body: 'abbiamo ricevuto la vostra richiesta n. {id}. Vi rispondiamo al più presto con prezzi, disponibilità e tempi di consegna.', items: 'Articoli richiesti', bye: 'Cordiali saluti' },
  en: { subject: 'We have received your request', hello: 'Hello', body: 'we have received your request no. {id}. We will reply shortly with prices, availability and delivery times.', items: 'Items requested', bye: 'Kind regards' },
  fr: { subject: 'Nous avons bien reçu votre demande', hello: 'Bonjour', body: 'nous avons bien reçu votre demande n° {id}. Nous vous répondrons au plus vite avec les prix, la disponibilité et les délais de livraison.', items: 'Articles demandés', bye: 'Cordialement' },
  de: { subject: 'Wir haben Ihre Anfrage erhalten', hello: 'Guten Tag', body: 'wir haben Ihre Anfrage Nr. {id} erhalten. Wir melden uns in Kürze mit Preisen, Verfügbarkeit und Lieferzeiten.', items: 'Angefragte Artikel', bye: 'Mit freundlichen Grüßen' },
  ko: { subject: '요청이 접수되었습니다', hello: '안녕하세요', body: '요청 번호 {id}이(가) 접수되었습니다. 가격, 재고 및 납기를 확인하여 빠른 시일 내에 회신드리겠습니다.', items: '요청 품목', bye: '감사합니다' },
  es: { subject: 'Hemos recibido su solicitud', hello: 'Buenos días', body: 'hemos recibido su solicitud n.º {id}. Le responderemos lo antes posible con precios, disponibilidad y plazos de entrega.', items: 'Artículos solicitados', bye: 'Atentamente' },
};

function doGet() {
  return json_({ ok: true, service: 'ascenso-requests' });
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
      const price = Number(i.price_eur);
      return {
        code: text_(i.code, 40), name: text_(i.name, 160), variant: text_(i.variant, 200), note: text_(i.note, 300),
        qty: Math.min(99999, Math.max(1, Math.floor(Number(i.qty) || 1))), price: i.price_eur === null || !isFinite(price) ? '' : price,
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
      id = (type === 'order' ? 'A-' : 'C-') + Utilities.formatDate(now, 'Europe/Rome', 'yyyyMMdd') + '-' + ('000' + requests.getLastRow()).slice(-4);
      requests.appendRow([id, now, type, locale, customer.company, customer.name, customer.email, customer.phone, customer.vat, customer.sdi,
        customer.address, customer.zip, customer.city, customer.country, reason, notes, items.length, text_(data.units, 12), text_(data.currency, 5), text_(data.page, 300),
        shipping ? shipping.country : '', shipping ? shipping.speed : '', shipping ? shipping.estimate : '', shipping ? shipping.days : '', shipping ? shipping.grams : ''].map(cell_));
      if (items.length) {
        const lines = sheet_(book, CONFIG.SHEET_LINES, LINE_HEADERS);
        const rows = items.map(function (i) { return [id, now, i.code, i.name, i.variant, i.qty, i.note, i.price].map(cell_); });
        lines.getRange(lines.getLastRow() + 1, 1, rows.length, LINE_HEADERS.length).setValues(rows);
      }
    } finally {
      lock.releaseLock();
    }

    // The request is already saved: a mail problem (for example the daily quota) must not lose it.
    try {
      notifyOffice_(id, type, locale, customer, reason, notes, items, shipping);
      if (CONFIG.SEND_CUSTOMER_COPY) confirmCustomer_(id, type, locale, customer, items);
    } catch (mailError) {
      console.error('Mail not sent for ' + id + ': ' + mailError);
    }
    return json_({ ok: true, id: id });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function notifyOffice_(id, type, locale, customer, reason, notes, items, shipping) {
  const to = PropertiesService.getScriptProperties().getProperty('ORDER_EMAIL') || CONFIG.ORDER_EMAIL;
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
  MailApp.sendEmail({ to: to, subject: subject, body: plain, htmlBody: html, replyTo: customer.email, name: 'Sito Ascenso' });
}

/** One line for the office: destination, speed, days, estimated cost and weight shown to the customer. */
function shippingText_(s) {
  return [s.country, s.speed, s.days ? s.days + ' gg lavorativi' : '', s.estimate === '' ? 'costo da comunicare' : 'EUR ' + Number(s.estimate).toFixed(2),
    s.grams === '' ? '' : (s.grams / 1000).toFixed(1) + ' kg', s.test ? 'VALORI DI PROVA' : ''].filter(String).join(' · ');
}

function confirmCustomer_(id, type, locale, customer, items) {
  const t = COPY[locale];
  const lines = [t.hello + ',', '', t.body.replace('{id}', id)];
  if (type === 'order' && items.length) {
    lines.push('', t.items + ':');
    items.forEach(function (i) { lines.push('  ' + i.qty + ' × ' + (i.code ? i.code + ' ' : '') + i.name + (i.variant ? ' (' + i.variant + ')' : '')); });
  }
  lines.push('', t.bye, CONFIG.SENDER_NAME, 'Via Privata Oslavia 17, Milano · +39 02 4221371');
  const office = PropertiesService.getScriptProperties().getProperty('ORDER_EMAIL') || CONFIG.ORDER_EMAIL;
  MailApp.sendEmail({ to: customer.email, subject: t.subject + ' (' + id + ')', body: lines.join('\n'), replyTo: office, name: CONFIG.SENDER_NAME });
}

/** Returns the tab with that name, creating it with a header row the first time. */
function sheet_(book, name, headers) {
  let sheet = book.getSheetByName(name);
  if (!sheet) {
    sheet = book.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < headers.length) {
    // Columns added in a later version of this script: complete the header row of an existing tab.
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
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
  const customer = { company: 'Prova S.r.l.', name: 'Cliente di prova', email: Session.getActiveUser().getEmail(), phone: '', vat: '', sdi: '', address: '', zip: '', city: 'Milano', country: 'Italia' };
  notifyOffice_('A-TEST', 'order', 'it', customer, '', 'Messaggio di prova.', [{ code: '2806009', name: 'Tappo Haurio', variant: 'Tipo 60 · foro 9 mm', qty: 2, note: '', price: '' }], null);
}
