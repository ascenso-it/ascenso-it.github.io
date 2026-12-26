import type { APIRoute } from 'astro';
import { getCatalog, dimKeys } from '../../lib/catalog';
import { getShipping } from '../../lib/shipping';
import pricing from '../../data/pricing.json';

// The site's current data in the shape of the sheet export (docs/sheet-contract.md): it fills an empty sheet.
interface Tier { product: string; code: string; minQty: number; discountPct: number; priceEur?: number }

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
    images: [],
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
