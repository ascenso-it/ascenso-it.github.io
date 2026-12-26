// Languages, in the order shown in the top bar. To add one: add it here (with its route
// names and PDF file name), then add src/i18n/ui/<code>.json, catalog/<code>.json and guide/<code>.json.
export const locales = ['it', 'en', 'fr', 'de', 'es', 'ko'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'it';

export const localeNames: Record<Locale, string> = {
  it: 'Italiano',
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ko: '한국어',
};

export type PageKey =
  | 'home' | 'catalog' | 'product' | 'order' | 'company' | 'dealers'
  | 'guide' | 'contact' | 'terms' | 'privacy';

// URL segment of each page in each language (the default language has no /it/ prefix).
// Korean uses the English words: Hangul in an address turns into long %-codes when it is shared.
export const routes: Record<PageKey, Record<Locale, string>> = {
  home: { it: '', en: '', fr: '', de: '', es: '', ko: '' },
  catalog: { it: 'catalogo', en: 'catalogue', fr: 'catalogue', de: 'katalog', es: 'catalogo', ko: 'catalogue' },
  product: { it: 'prodotti', en: 'products', fr: 'produits', de: 'produkte', es: 'productos', ko: 'products' },
  order: { it: 'richiesta-ordine', en: 'order-request', fr: 'demande-de-commande', de: 'bestellanfrage', es: 'solicitud-de-pedido', ko: 'order-request' },
  company: { it: 'azienda', en: 'company', fr: 'entreprise', de: 'unternehmen', es: 'empresa', ko: 'company' },
  dealers: { it: 'rivenditori', en: 'dealers', fr: 'revendeurs', de: 'haendler', es: 'distribuidores', ko: 'dealers' },
  guide: { it: 'guida-elastomeri', en: 'elastomer-guide', fr: 'guide-elastomeres', de: 'elastomer-leitfaden', es: 'guia-elastomeros', ko: 'elastomer-guide' },
  contact: { it: 'contatti', en: 'contact', fr: 'contact', de: 'kontakt', es: 'contacto', ko: 'contact' },
  terms: { it: 'condizioni-di-vendita', en: 'terms-of-sale', fr: 'conditions-de-vente', de: 'verkaufsbedingungen', es: 'condiciones-de-venta', ko: 'terms-of-sale' },
  privacy: { it: 'privacy', en: 'privacy', fr: 'confidentialite', de: 'datenschutz', es: 'privacidad', ko: 'privacy' },
};

export const pdfFile: Record<Locale, string> = {
  it: 'ascenso-catalogo-it.pdf',
  en: 'ascenso-catalogue-en.pdf',
  fr: 'ascenso-catalogue-fr.pdf',
  de: 'ascenso-katalog-de.pdf',
  es: 'ascenso-catalogo-es.pdf',
  ko: 'ascenso-catalogue-ko.pdf',
};
