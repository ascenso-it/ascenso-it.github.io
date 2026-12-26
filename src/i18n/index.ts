import { existsSync } from 'node:fs';
import { defaultLocale, routes, pdfFile, type Locale, type PageKey } from './config';
export * from './config';

type Dict = Record<string, unknown>;
const ui = import.meta.glob<Dict>('./ui/*.json', { eager: true, import: 'default' });
const catalog = import.meta.glob<Record<string, string>>('./catalog/*.json', { eager: true, import: 'default' });
const guide = import.meta.glob<Record<string, string>>('./guide/*.json', { eager: true, import: 'default' });

function lookup(dict: Dict | undefined, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Dict)[k] : undefined), dict);
}

/** Interface text: t('it', 'nav.products'). Falls back to English, then Italian. {name} placeholders are filled from vars. */
export function t(locale: Locale, key: string, vars: Record<string, string | number> = {}): string {
  let s: unknown;
  for (const l of [locale, 'en', defaultLocale]) {
    s = lookup(ui[`./ui/${l}.json`], key);
    if (typeof s === 'string') break;
  }
  if (typeof s !== 'string') return key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Catalogue text (product names, descriptions, table labels) is written in Italian; tr() returns its translation. */
export function tr(locale: Locale, text: string | undefined): string {
  if (!text) return '';
  if (locale === defaultLocale) return text;
  return catalog[`./catalog/${locale}.json`]?.[text] ?? catalog['./catalog/en.json']?.[text] ?? text;
}

/** Fluid names of the elastomer guide. */
export function trFluid(locale: Locale, name: string): string {
  if (locale === defaultLocale) return name;
  return guide[`./guide/${locale}.json`]?.[name] ?? guide['./guide/en.json']?.[name] ?? name;
}

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Path of a page without the base, e.g. 'en/products/tappo-haurio' ('' for the Italian home). */
export function path(locale: Locale, page: PageKey, slug?: string): string {
  const parts: string[] = [];
  if (locale !== defaultLocale) parts.push(locale);
  if (routes[page][locale]) parts.push(routes[page][locale]);
  if (slug) parts.push(slug);
  return parts.join('/');
}

export function href(locale: Locale, page: PageKey, slug?: string): string {
  const p = path(locale, page, slug);
  return `${base}/${p ? p + '/' : ''}`;
}

/** Link to the PDF catalogue. The PDFs are made by `npm run build`, which also copies them to public/downloads
 *  so that `npm run dev` can serve them; until that has run once, the dev server links to the print page instead. */
export function pdfHref(locale: Locale): string {
  if (import.meta.env.DEV && !existsSync(`public/downloads/${pdfFile[locale]}`)) return `${base}/print/${locale}/`;
  return `${base}/downloads/${pdfFile[locale]}`;
}

export function withBase(p: string): string {
  return `${base}/${p.replace(/^\//, '')}`;
}
