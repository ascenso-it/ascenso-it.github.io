// in-memory stand-in for the google services used by Code.gs. only what the script calls exists here, so a
// misspelt method fails; cells convert text like the real sheet does ("010305" becomes 10305 unless the cell is "@").
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../Code.gs', import.meta.url), 'utf8');
const chain = (target, names) => { for (const n of names) target[n] = () => target; return target; };

class Range {
  constructor(sheet, row, col, rows = 1, cols = 1) {
    if (!(row >= 1 && col >= 1 && rows >= 1 && cols >= 1) || row + rows - 1 > sheet.maxRows || col + cols - 1 > sheet.maxCols) {
      throw new Error(`range outside the sheet: ${sheet.name} ${row},${col},${rows},${cols}`);
    }
    Object.assign(this, { sheet, row, col, rows, cols });
    chain(this, ['setBackground', 'setFontColor', 'setFontWeight', 'setFontSize', 'setWrap', 'setVerticalAlignment', 'setHorizontalAlignment']);
  }
  each(fn) { for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) fn(this.row + r, this.col + c, r, c); return this; }
  getSheet() { return this.sheet; }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getLastRow() { return this.row + this.rows - 1; }
  getLastColumn() { return this.col + this.cols - 1; }
  getValues() { return Array.from({ length: this.rows }, (_, r) => Array.from({ length: this.cols }, (_, c) => this.sheet.cells.get(`${this.row + r},${this.col + c}`) ?? '')); }
  getValue() { return this.getValues()[0][0]; }
  setValues(grid) {
    if (grid.length !== this.rows || grid.some((r) => r.length !== this.cols)) throw new Error('setValues: wrong size');
    return this.each((row, col, r, c) => this.sheet.put(row, col, grid[r][c]));
  }
  setValue(v) { return this.each((row, col) => this.sheet.put(row, col, v)); }
  clearContent() { return this.each((row, col) => this.sheet.cells.delete(`${row},${col}`)); }
  setNumberFormat(f) { return this.each((row, col) => this.sheet.formats.set(`${row},${col}`, f)); }
  setNote(n) { return this.each((row, col) => this.sheet.notes.set(`${row},${col}`, n)); }
  setDataValidation(rule) { return this.each((row, col) => this.sheet.rules.set(`${row},${col}`, rule)); }
  protect() {
    const p = { description: '', warningOnly: false };
    Object.assign(p, { setDescription: (d) => { p.description = d; return p; }, setWarningOnly: (w) => { p.warningOnly = w; return p; }, getDescription: () => p.description });
    this.sheet.protections.push(p);
    return p;
  }
}

class Sheet {
  constructor(name) {
    Object.assign(this, { name, cells: new Map(), formats: new Map(), notes: new Map(), rules: new Map(), protections: [], conditional: [], maxRows: 1000, maxCols: 26 });
    chain(this, ['setFrozenRows', 'setFrozenColumns', 'setTabColor', 'setColumnWidth']);
  }
  put(row, col, value) {
    const key = `${row},${col}`;
    const rule = this.rules.get(key);
    if (value !== '' && rule?.list && !rule.allow && !rule.list.includes(value)) throw new Error(`validation refused "${value}" at ${this.name} ${key}`);
    let v = value;
    if (v === undefined) throw new Error(`undefined written to ${this.name} ${key}`);
    if (typeof v === 'string' && this.formats.get(key) !== '@') {
      if (v.startsWith("'")) v = v.slice(1);
      else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
      else if (v.startsWith('=')) v = '#FORMULA';
    }
    if (v === '' || v === null) this.cells.delete(key); else this.cells.set(key, v);
  }
  edge(i) { return Math.max(0, ...[...this.cells.keys()].map((k) => Number(k.split(',')[i]))); }
  getName() { return this.name; }
  getLastRow() { return this.edge(0); }
  getLastColumn() { return this.edge(1); }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsAfter(after, n) {
    if (after < this.maxRows) this.shift((row) => (row > after ? row + n : row));
    this.maxRows += n;
    return this;
  }
  deleteRow(gone) { this.shift((row) => (row === gone ? null : row > gone ? row - 1 : row)); this.maxRows--; return this; }
  shift(to) {
    for (const map of ['cells', 'formats', 'notes', 'rules']) {
      const moved = new Map();
      for (const [key, v] of this[map]) { const [row, col] = key.split(',').map(Number), r = to(row); if (r !== null) moved.set(`${r},${col}`, v); }
      this[map] = moved;
    }
  }
  insertColumnsAfter(_, n) { this.maxCols += n; return this; }
  getRange(...a) { return new Range(this, ...a); }
  getProtections() { return this.protections; }
  getConditionalFormatRules() { return this.conditional; }
  setConditionalFormatRules(r) { this.conditional = r; }
}

export function makeWorld({ sender = 'owner@example.com', runner = 'owner@example.com', editors = ['paola@example.com'] } = {}) {
  const w = {
    active: sender, runner, canOpen: true, uiOpen: true, answer: 'YES', now: Date.parse('2027-01-10T09:00:00Z'),
    sheets: [], props: {}, cache: new Map(), mails: [], fetches: [], alerts: [], toasts: [], triggers: [], sidebars: [], logs: [], locked: false, files: [], created: [], menu: [],
    respond: () => ({ code: 404, body: '' }),
    // LanguageApp: "[en] text", paragraph by paragraph in html. translate = 'lose' changes braces and brand names, 'throw' fails,
    // or a function (html, lang) of the test; each call takes translateMs
    translate: 'ok', translateMs: 0, translated: [],
  };
  const languageApp = {
    translate: (text, from, to, options = {}) => {
      if (typeof text !== 'string' || from !== 'it' || !['en', 'fr', 'de', 'es', 'ko'].includes(to) || !['text', 'html', undefined].includes(options.contentType)) throw new Error('Invalid argument');
      w.translated.push({ text, to });
      w.now += w.translateMs;
      if (w.translate === 'throw') throw new Error('Service invoked too many times for one day: translate.');
      if (typeof w.translate === 'function') return w.translate(text, to);
      const out = text.includes('<p id=') ? text.replace(/(<p id="t\d+">)/g, `$1[${to}] `) : `[${to}] ${text}`;
      return w.translate === 'lose' ? out.replace(/\{\w+\}/g, '{ anno }').replace(/Haurio/g, 'Aurio') : out.replace(/'/g, '&#39;');
    },
  };
  const user = (email) => ({ getEmail: () => email });
  // one Drive folder: w.files are its files; w.created counts folders made by the script
  const folder = {
    getFiles: () => { let i = 0; return { hasNext: () => i < w.files.length, next: () => w.files[i++] }; },
    // w.emptyUploads: names Drive stores without content, as it has done
    createFile: (blob) => { w.file('new-' + String(w.files.length).padStart(8, '0'), blob.name, blob.type, (w.emptyUploads ?? []).includes(blob.name) ? [] : blob.bytes); return w.files.at(-1); },
    createFolder: (name) => { w.created.push(name); return folder; },
    getUrl: () => 'https://drive.google.com/drive/folders/folder12345',
  };
  const book = {
    getSheetByName: (n) => w.sheets.find((s) => s.name === n) ?? null,
    insertSheet: (n, i) => { const s = new Sheet(n); w.sheets.splice(i ?? w.sheets.length, 0, s); return s; },
    getId: () => 'book-id', getUrl: () => 'https://docs.google.com/spreadsheets/d/x', toast: (t) => { w.toasts.push(t); },
    getOwner: () => user('owner@example.com'), getEditors: () => editors.map(user),
  };
  const ui = {
    ButtonSet: { OK: 'OK', YES_NO: 'YES_NO' }, Button: { YES: 'YES', NO: 'NO' },
    alert: (title, text) => { w.alerts.push({ title, text }); return w.answer; },
    showSidebar: (h) => { w.sidebars.push(h); },
    createMenu: () => { const m = { addItem: (t, f) => { w.menu.push(f); return m; }, addSeparator: () => m, addSubMenu: () => m, addToUi: () => {} }; return m; },
  };
  const rule = () => {
    const r = {};
    return Object.assign(r, { requireValueInList: (l) => { r.list = l; return r; }, requireValueInRange: () => r, requireNumberGreaterThanOrEqualTo: () => r, setAllowInvalid: (a) => { r.allow = a; return r; }, setHelpText: () => r, build: () => r });
  };
  const format = () => {
    const f = {};
    return Object.assign(f, { whenTextEqualTo: (t) => { f.text = t; return f; }, setBackground: () => f, setFontColor: () => f, setRanges: () => f, build: () => f, getBooleanCondition: () => ({ getCriteriaValues: () => [f.text] }) });
  };
  const output = (kind, body) => { const o = { kind, body, meta: {}, setMimeType: (m) => { o.mime = m; return o; }, setTitle: (t) => { o.title = t; return o; }, addMetaTag: (k, v) => { o.meta[k] = v; return o; } }; return o; };
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [w.now])); } static now() { return w.now; } }

  const context = vm.createContext({
    console: { log: (m) => w.logs.push(String(m)), error: (m) => w.logs.push(String(m)) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => { if (!w.canOpen) throw new Error('no permission'); return book; },
      getUi: () => { if (!w.uiOpen) throw new Error('no ui'); return ui; }, flush: () => {}, newDataValidation: rule, newConditionalFormatRule: format, ProtectionType: { RANGE: 'RANGE' },
    },
    Session: { getActiveUser: () => user(w.active), getEffectiveUser: () => user(w.runner) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => w.props[k] ?? null, setProperty: (k, v) => { if (typeof v !== 'string' || Buffer.byteLength(v) > 9 * 1024) throw new Error('bad property value'); w.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => w.cache.get(k) ?? null, put: (k, v) => { w.cache.set(k, v); }, remove: (k) => { w.cache.delete(k); } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { if (w.locked) throw new Error('nested lock'); w.locked = true; }, releaseLock: () => { w.locked = false; } }) },
    LanguageApp: languageApp,
    MailApp: { sendEmail: (m) => { w.mails.push(m); } },
    // w.aliases: the account's "Send mail as" addresses; w.gmailDown makes the Gmail service throw
    GmailApp: {
      getAliases: () => { if (w.gmailDown) throw new Error('Gmail service not available'); return w.aliases ?? []; },
      sendEmail: (to, subject, body, options = {}) => { if (w.gmailDown) throw new Error('Gmail service not available'); w.mails.push({ to, subject, body, ...options, via: 'gmail' }); },
    },
    UrlFetchApp: { fetch: (url, options = {}) => { w.fetches.push({ url, options }); const r = w.respond(url, options); return { getResponseCode: () => r.code, getContentText: () => r.body, getContent: () => r.bytes ?? [] }; } },
    ScriptApp: {
      getProjectTriggers: () => w.triggers,
      newTrigger: (fn) => { const t = { getHandlerFunction: () => fn, getUniqueId: () => String(w.triggers.length + 1000), create: () => { const id = t.getUniqueId(); t.getUniqueId = () => id; w.triggers.push(t); return t; } }; return chain(t, ['forSpreadsheet', 'onEdit', 'timeBased', 'everyDays', 'atHour', 'inTimezone']); },
    },
    DriveApp: {
      getFolderById: (id) => { if (id !== 'folder12345') throw new Error('no folder'); return folder; },
      getRootFolder: () => folder,
      getFileById: (id) => { if (id === 'book-id') return { getParents: () => { let done = false; return { hasNext: () => !done, next: () => { done = true; return folder; } }; } }; const f = w.files.find((x) => x.getId() === id); if (!f) throw new Error('no file'); return f; },
    },
    HtmlService: { createHtmlOutput: (html) => output('html', html) },
    ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: (t) => output('text', t) },
    Utilities: {
      formatDate: (d, _tz, f) => { const iso = new RealDate(d.getTime()).toISOString(); return f === 'yyyyMMdd' ? iso.slice(0, 10).replaceAll('-', '') : iso.slice(0, 16).replace('T', ' '); },
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      sleep: (ms) => { w.now += ms; },
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, text, charset) => [...new Int8Array(createHash(algorithm).update(text, charset).digest())],
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
    },
  });
  context.Date = FakeDate;
  vm.runInContext(CODE, context);

  w.g = context;
  w.sheet = (n) => book.getSheetByName(n);
  w.col = (tab, header) => { const s = w.sheet(tab); for (let c = 1; c <= s.getLastColumn(); c++) if (s.getRange(1, c).getValue() === header) return c; throw new Error(`no column ${header}`); };
  w.rowOf = (tab, header, value) => { const s = w.sheet(tab), c = w.col(tab, header); for (let r = 2; r <= s.getLastRow(); r++) if (s.getRange(r, c).getValue() === value) return r; throw new Error(`no row ${value}`); };
  w.cell = (tab, row, header) => w.sheet(tab).getRange(row, w.col(tab, header)).getValue();
  w.set = (tab, row, header, value) => w.sheet(tab).getRange(row, w.col(tab, header)).setValue(value);
  // a change typed by a person: the cell changes, then the installed trigger fires
  w.type = (tab, row, header, value) => {
    const range = w.sheet(tab).getRange(row, w.col(tab, header));
    const oldValue = range.getValue();
    range.setValue(value);
    const t = w.triggers.find((x) => x.getHandlerFunction() === 'alModifica');
    context.alModifica({ triggerUid: t.getUniqueId(), range, oldValue: oldValue === '' ? undefined : oldValue });
  };
  w.rows = (tab) => { const s = w.sheet(tab), n = s.getLastRow() - 1; return n > 0 ? s.getRange(2, 1, n, s.getLastColumn()).getValues() : []; };
  w.get = (parameter) => JSON.parse(context.doGet({ parameter }).body);
  w.post = (data) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(data) } }).body);
  w.dump = () => JSON.stringify([w.sheets.map((s) => [s.name, [...s.cells]]), w.props, w.mails.length, w.fetches.length, w.triggers.length, w.sidebars.length]);
  // updated: time of the last change in Drive, in ms; later files are newer unless given
  w.file = (id, name, mimeType = 'image/jpeg', bytes = [1, 2, 3], updated = 1000 + w.files.length) => w.files.push({ trashed: false, isTrashed() { return this.trashed; }, setTrashed(v) { this.trashed = v; return this; }, getId: () => id, getName: () => name, getMimeType: () => mimeType, getSize: () => bytes.length, getLastUpdated: () => new Date(updated), getBlob: () => ({ getBytes: () => bytes }) });
  return w;
}
