// Order request page: shows the lines kept in the browser, lets the visitor edit them and sends the request.
import { read, write, type Item } from './cart';
import { money, currency, units, refresh } from './site';
import { send, mailto, formValues } from './send';
import { tiersFor, unitPrice, type Tier } from '../lib/pricing';
import { loadStock, stockText, type Stock } from './stock';

interface Rate { days: [number, number]; steps: [number, number][] } // steps: [up to kg, price in EUR]
interface Ship {
  test: boolean; packagingGrams: number; defaultItemGrams: number; maxKg: number; services: string[];
  eu: string[]; countries: Record<string, string>; zones: Record<string, Record<string, Rate>>;
}
interface Data {
  index: Record<string, { s: string; v: string; p: number | null; w: number | null }>; // by item code: product slug, description, price in EUR, weight in grams
  names: Record<string, string>; // product names by slug
  s: Record<string, string>; // interface text
  endpoint: string;
  email: string;
  locale: string;
  ship: Ship | null; // shipping estimate data, null when the estimate is switched off
  tiers: Tier[]; // quantity discounts
  stock: Record<string, string>; // availability wording
}
const data: Data = JSON.parse(document.getElementById('order-data')!.textContent!);
const S = data.s;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lines = $<HTMLTableSectionElement>('order-lines');
const form = $<HTMLFormElement>('order-form');
const status = $('order-status');
const started = Date.now();

// price is the unit price for the line's quantity, base the one without discount
interface Line extends Item { name: string; variant: string; base: number | null; price: number | null; grams: number | null }
const describe = (i: Item): Line => {
  const info = i.code ? data.index[i.code] : undefined;
  const base = info?.p ?? null;
  const price = unitPrice(base, i.qty, tiersFor(data.tiers, i.slug, i.code ?? ''));
  return { ...i, name: data.names[i.slug] ?? i.slug, variant: info?.v ?? '', base, price, grams: info?.w ?? null };
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function row(i: Line): HTMLTableRowElement {
  const qty = el('input', { type: 'number', min: '1', max: '99999', step: '1', value: String(i.qty), 'aria-label': S.qty, class: 'qty' });
  qty.addEventListener('change', () => {
    update(i.id, { qty: Math.max(1, Math.floor(Number(qty.value) || 1)) });
    const text = [...lines.querySelectorAll<HTMLElement>('[data-stock-line]')].find((x) => x.dataset.stockLine === i.id)?.textContent;
    if (text) $('stock-status').textContent = `${i.code}: ${text}`;
  });
  const note = el('input', { type: 'text', maxlength: '300', value: i.note ?? '', placeholder: S.notePh, 'aria-label': S.note, class: 'note' });
  note.addEventListener('change', () => update(i.id, { note: note.value.trim() || undefined }, false));
  const remove = el('button', { type: 'button', class: 'linkbtn' }, S.remove);
  remove.addEventListener('click', () => write(read().filter((x) => x.id !== i.id)));
  const price = el('td', { class: 'num cell-price' });
  if (i.price === null) price.textContent = S.onRequest;
  else price.append(el('span', { 'data-eur': String(i.price * i.qty) }, money(i.price * i.qty)));
  if (i.price !== null && i.base !== null && i.price < i.base) {
    const [before, after = ''] = S.discounted.split('{price}');
    price.append(el('span', { class: 'sub' }, before, el('span', { 'data-eur': String(i.price) }, money(i.price)), after));
  }
  const avail = el('span', { class: 'sub stock', 'data-stock-line': i.id });
  avail.hidden = true;
  return el('tr', {},
    el('td', { class: 'mono notranslate', translate: 'no' }, i.code ?? '—'),
    el('td', {}, el('strong', {}, i.name), i.variant ? el('span', { class: 'sub' }, i.variant) : '', avail, note),
    el('td', { class: 'cell-qty' }, qty),
    price,
    el('td', { class: 'cell-remove' }, remove),
  );
}

function update(id: string, patch: Partial<Item>, rerender = true): void {
  const items = read();
  const item = items.find((x) => x.id === id);
  if (!item) return;
  Object.assign(item, patch);
  skipRender = !rerender;
  write(items);
  skipRender = false;
}

// ---- Availability -------------------------------------------------------------------------------
// Filled in place when the reply arrives, so that a visitor typing in a line keeps the cursor there.
let stock: Stock | null = null;
function paintStock(items: Line[]): void {
  lines.querySelectorAll<HTMLElement>('[data-stock-line]').forEach((node) => {
    const item = items.find((x) => x.id === node.dataset.stockLine);
    const code = item?.code;
    const entry = stock && code && Object.hasOwn(stock, code) ? stock[code] : undefined;
    node.hidden = !entry;
    node.textContent = entry ? stockText(data.stock, entry, item!.qty) : '';
  });
}

// ---- Shipping estimate -------------------------------------------------------------------------
// Weight of the request (item weights, or the default when an item has none, plus packaging) is looked
// up in the price steps of the destination's zone. Everything is computed here in the browser.
const ship = data.ship;
const shipCountry = document.getElementById('ship-country') as HTMLSelectElement | null;
const saved = {
  get(key: string): string { try { return localStorage.getItem(`ascenso.ship.${key}`) || ''; } catch { return ''; } },
  set(key: string, value: string): void { try { localStorage.setItem(`ascenso.ship.${key}`, value); } catch { /* storage unavailable */ } },
};
interface Choice { country: string; countryName: string; service: string; price: number | null; days: [number, number] | null; grams: number }
let choice: Choice | null = null;
let goods: { items: Line[]; total: number | null } = { items: [], total: null };

function weightText(grams: number): string {
  const unit = (value: number, name: string) => new Intl.NumberFormat(data.locale, { style: 'unit', unit: name, maximumFractionDigits: 1 }).format(value);
  return units() === 'imperial' ? unit(grams / 453.59237, 'pound') : unit(grams / 1000, 'kilogram');
}
function daysText(d: [number, number]): string {
  if (d[1] === 1) return S.ship_dayOne;
  return (d[0] === d[1] ? S.ship_daysSame : S.ship_days).replace('{min}', String(d[0])).replace('{max}', String(d[1]));
}

function renderShipping(focus = false): void {
  if (!ship || !shipCountry) return;
  const { items, total } = goods;
  const box = $('ship-options');
  const message = $('ship-message');
  const sum = $('ship-total');
  const code = shipCountry.value;
  const grams = items.reduce((g, i) => g + i.qty * (i.grams ?? ship.defaultItemGrams), ship.packagingGrams);
  $('ship-weight').textContent = S.ship_weight.replace('{weight}', weightText(grams));
  $('ship-duties').hidden = !code || code === 'other' || ship.eu.includes(code);
  box.hidden = message.hidden = sum.hidden = true;
  choice = null;
  if (!code || !items.length) return;
  const countryName = shipCountry.selectedOptions[0]?.textContent ?? code;
  const zone = ship.zones[ship.countries[code]];
  const kg = grams / 1000;
  const options = zone && kg <= ship.maxKg
    ? ship.services.filter((s) => zone[s]).map((s) => ({ id: s, days: zone[s].days, price: zone[s].steps.find((step) => kg <= step[0])?.[1] }))
      .filter((o): o is { id: string; days: [number, number]; price: number } => o.price !== undefined)
    : [];
  if (!options.length) {
    // No rate on file (another country, or a request beyond the heaviest step): the office quotes it.
    message.textContent = zone ? S.ship_heavy.replace('{kg}', String(ship.maxKg)) : S.ship_quote;
    message.hidden = false;
    choice = { country: code, countryName, service: '', price: null, days: null, grams };
    return;
  }
  const picked = options.find((o) => o.id === saved.get('service')) ?? options.find((o) => o.id === 'standard') ?? options[0];
  $('ship-list').replaceChildren(...options.map((o) => {
    const input = el('input', { type: 'radio', name: 'ship-service', value: o.id });
    input.checked = o.id === picked.id;
    input.addEventListener('change', () => { saved.set('service', o.id); renderShipping(true); });
    return el('label', { class: 'ship-option' }, input,
      el('span', { class: 'ship-name' }, S[`ship_${o.id}`] ?? o.id),
      el('span', { class: 'ship-days' }, daysText(o.days)),
      el('span', { class: 'ship-price', 'data-eur': String(o.price) }, money(o.price)));
  }));
  box.hidden = false;
  if (focus) box.querySelector<HTMLInputElement>('input:checked')?.focus();
  choice = { country: code, countryName, service: picked.id, price: picked.price, days: picked.days, grams };
  sum.textContent = total === null ? `${S.ship_line}: ${money(picked.price)}` : `${S.ship_totalWith}: ${money(total + picked.price)}`;
  sum.hidden = false;
}

if (ship && shipCountry) {
  const country = form.elements.namedItem('country') as HTMLInputElement;
  let filled = '';
  const sync = () => {
    // The destination also fills the "Country" box of the form, unless the visitor typed something else there.
    const code = shipCountry.value;
    if (code && code !== 'other' && (country.value === '' || country.value === filled)) {
      filled = shipCountry.selectedOptions[0]?.textContent ?? '';
      country.value = filled;
    }
  };
  if ([...shipCountry.options].some((o) => o.value === saved.get('country'))) shipCountry.value = saved.get('country');
  sync();
  shipCountry.addEventListener('change', () => { saved.set('country', shipCountry.value); sync(); renderShipping(); });
}

let skipRender = false;
function render(): void {
  if (skipRender) return;
  const items = read().map(describe);
  $('order-empty').hidden = items.length > 0;
  $('order-full').hidden = items.length === 0;
  lines.replaceChildren(...items.map(row));
  const priced = items.filter((i) => i.price !== null);
  const total = priced.reduce((sum, i) => sum + (i.price as number) * i.qty, 0);
  $('order-total').textContent = priced.length ? `${S.total}: ${money(total)}` : S.noPrices;
  // A total with shipping is shown only when every line has a price; otherwise the shipping cost alone.
  goods = { items, total: priced.length === items.length && items.length ? total : null };
  renderShipping();
  paintStock(items);
  refresh(lines);
}

function payload() {
  const f = formValues(form);
  return {
    type: 'order',
    locale: data.locale,
    units: units(),
    currency: currency(),
    page: location.href,
    elapsed_ms: Date.now() - started,
    website: f.website ?? '', // honeypot: must stay empty
    consent: (form.elements.namedItem('consent') as HTMLInputElement).checked,
    customer: {
      company: f.company, name: f.contact, email: f.email, phone: f.phone, vat: f.vat, sdi: f.sdi,
      address: f.address, zip: f.zip, city: f.city, country: f.country,
    },
    notes: f.notes,
    shipping: choice && { country: choice.country, country_name: choice.countryName, service: choice.service, estimate_eur: choice.price, days: choice.days, weight_g: Math.round(choice.grams), test: Boolean(ship?.test) },
    items: read().map(describe).map((i) => ({ code: i.code ?? '', slug: i.slug, name: i.name, variant: i.variant, qty: i.qty, note: i.note ?? '', price_eur: i.price, list_eur: i.base })),
  };
}

function asText(p: ReturnType<typeof payload>): string {
  const c = p.customer;
  return [
    S.emailIntro, '',
    ...p.items.map((i) => `${i.qty} × ${i.code ? i.code + ' ' : ''}${i.name}${i.variant ? ' (' + i.variant + ')' : ''}${i.note ? ' [' + i.note + ']' : ''}`),
    ...(choice ? ['', `${S.ship_line}: ${[choice.countryName, choice.service && S[`ship_${choice.service}`], choice.days && daysText(choice.days), choice.price !== null && money(choice.price)].filter(Boolean).join(' · ')}`] : []),
    '', p.notes, '',
    [c.company, c.name, c.email, c.phone, c.vat, c.sdi].filter(Boolean).join('\n'),
    [c.address, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', '),
  ].join('\n');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!form.reportValidity()) { status.textContent = S.invalid; return; }
  const p = payload();
  if (!p.items.length) return;
  const mail = mailto(data.email, S.emailSubject, asText(p));
  if (!data.endpoint) { location.href = mail; return; }
  const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  button.disabled = true;
  status.textContent = S.sending;
  try {
    const reply = await send(data.endpoint, p);
    if (!reply.ok) throw new Error(reply.error || 'error');
    write([]);
    $('order-full').hidden = true;
    $('order-empty').hidden = true;
    const done = $('order-success');
    done.querySelector('p')!.textContent = S.successText.replace('{id}', reply.id ?? '');
    done.hidden = false;
    done.focus();
  } catch {
    status.replaceChildren(S.error + ' ', el('a', { href: mail }, S.mailto));
    button.disabled = false;
  }
});

$('order-clear').addEventListener('click', () => write([]));
document.addEventListener('cart:change', render);
document.addEventListener('settings:change', render);
render();
loadStock(data.endpoint).then((reply) => {
  stock = reply;
  paintStock(read().map(describe));
  if (lines.querySelector('[data-stock-line]:not([hidden])')) $('stock-status').textContent = data.stock.shown;
});
