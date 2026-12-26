import type { APIRoute } from 'astro';
import { getCatalog, dimKeys } from '../../lib/catalog';
import { getShipping } from '../../lib/shipping';
import pricing from '../../data/pricing.json';
import site from '../../data/site.json';
import materials from '../../data/materials.json';
import testimonials from '../../data/testimonials.json';
import guideRaw from '../../data/elastomer-guide.csv?raw';
import { parseCsv } from '../../lib/csv';

// The site's current data in the shape of the sheet export (docs/sheet-contract.md): it fills an empty sheet.
interface Tier { product: string; code: string; minQty: number; discountPct: number; priceEur?: number }

type Texts = Record<string, unknown>;
const byLocale = (files: Record<string, Texts>) =>
  Object.fromEntries(Object.entries(files).map(([file, texts]) => [file.split('/').pop()!.replace('.json', ''), texts]));
const ui = byLocale(import.meta.glob<Texts>('../../i18n/ui/*.json', { eager: true, import: 'default' }));
const catalogTexts = byLocale(import.meta.glob<Texts>('../../i18n/catalog/*.json', { eager: true, import: 'default' }));
const guideTexts = byLocale(import.meta.glob<Texts>('../../i18n/guide/*.json', { eager: true, import: 'default' }));
// interface text goes to the sheet as flat keys: { "nav.products": "..." }
const flatten = (o: Texts, prefix = ''): [string, unknown][] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v as Texts, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));

// names only: the files themselves are read from the repository by the sheet's "copy the pictures" command
const pictureFiles = Object.keys(import.meta.glob('../../assets/products/*.{jpg,jpeg,png,webp}')).map((f) => f.split('/').pop() as string).sort();

export const GET: APIRoute = async () => {
  const catalog = await getCatalog();
  const shipping = getShipping();
  // notes for the team stay out of the public build
  const notes = import.meta.env.PUBLIC_INDEXABLE !== 'true';

  const body = {
    ok: true,
    version: 1,
    at: new Date().toISOString(),
    settings: {
      testData: pricing.test,
      minimumEur: pricing.minimumEur,
      fxMarkupPct: pricing.fxMarkupPct,
      shippingEnabled: shipping.enabled,
      shippingTest: shipping.test,
      packagingGrams: shipping.packagingGrams,
      defaultItemGrams: shipping.defaultItemGrams,
      maxKg: shipping.maxKg,
    },
    products: catalog.map(({ slug, data }) => ({
      slug,
      family: data.family,
      order: data.order,
      featured: data.featured,
      name: data.name,
      summary: data.summary ?? '',
      material: data.material ?? '',
      use: data.use ?? '',
      temperature: data.temperature ?? null,
      features: data.features,
      howto: data.howto,
      related: data.related,
      ...(notes ? { todo: data.todo } : {}),
    })),
    variants: catalog.flatMap((p) =>
      p.variants.map((v) => ({
        product: v.product,
        code: v.code,
        group: v.group,
        label: v.label,
        ...Object.fromEntries(dimKeys.map((k) => [k, v.dims[k] ?? null])),
        price_eur: v.priceEur ?? null,
        weight_g: v.weightG ?? null,
      })),
    ),
    tiers: (pricing.tiers as Tier[]).map((t) => ({
      product: t.product,
      code: t.code,
      minQty: t.minQty,
      discountPct: t.discountPct,
      priceEur: t.priceEur ?? null,
    })),
    shipping: {
      services: shipping.services,
      eu: shipping.eu,
      countries: Object.entries(shipping.countries).map(([country, zone]) => ({ country, zone })),
      rates: Object.entries(shipping.zones).flatMap(([zone, speeds]) =>
        Object.entries(speeds).flatMap(([service, rate]) =>
          rate.steps.map(([upToKg, priceEur]) => ({ zone, service, daysMin: rate.days[0], daysMax: rate.days[1], upToKg, priceEur })),
        ),
      ),
    },
    site: {
      name: site.name, shortName: site.shortName, legalName: site.legalName, founded: site.founded,
      street: site.street, zip: site.zip, city: site.city, country: site.country,
      phone: site.phone, phoneIntl: site.phoneIntl, fax: site.fax, email: site.email, website: site.website,
      vat: site.vat, rea: site.rea,
      imagesDefault: site.images.default,
      currencies: site.currency.available,
    },
    ui: Object.fromEntries(Object.entries(ui).map(([l, texts]) => [l, Object.fromEntries(flatten(texts))])),
    translations: { catalog: catalogTexts, guide: guideTexts },
    guide: parseCsv(guideRaw),
    materials,
    testimonials,
    // the sheet turns this on once it names pictures; a seed lists none, so it must not remove any
    imagesManaged: false,
    images: [],
    pictures: pictureFiles.flatMap((name) => {
      const m = name.match(/^(.+?)\.(photo|illustration)(\.draft)?\.[a-z]+$/);
      return m && catalog.some((p) => p.slug === m[1]) ? [{ slug: m[1], kind: m[2], draft: Boolean(m[3]), name }] : [];
    }),
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
