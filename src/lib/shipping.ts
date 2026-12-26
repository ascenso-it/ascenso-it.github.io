// Shipping estimate: destinations, speeds and price steps come from src/data/shipping.json.
// The page computes the estimate in the browser from the weight of the request (see src/scripts/order.ts).
import data from '../data/shipping.json';
import type { Locale } from '../i18n';

export interface Rate { days: [number, number]; steps: [number, number][] } // steps: [up to kg, price in EUR]
export interface Shipping {
  enabled: boolean;
  test: boolean;
  packagingGrams: number;
  defaultItemGrams: number;
  maxKg: number;
  services: string[];
  eu: string[];
  countries: Record<string, string>; // ISO country code -> zone
  zones: Record<string, Record<string, Rate>>; // zone -> speed -> rate
}

let checked = false;
export function getShipping(): Shipping {
  const s = data as unknown as Shipping;
  if (checked) return s;
  const file = 'src/data/shipping.json';
  // Placeholder rates must never reach the public site.
  if (s.enabled && s.test && import.meta.env.PUBLIC_INDEXABLE === 'true') {
    throw new Error(`${file}: "test" is still true. Enter the real courier rates and item weights and set "test" to false, or set "enabled" to false to leave the shipping estimate out, then build the public site.`);
  }
  for (const [country, zone] of Object.entries(s.countries)) {
    if (!s.zones[zone]) throw new Error(`${file}: country ${country} uses zone "${zone}", which is not listed under "zones"`);
  }
  for (const [zone, speeds] of Object.entries(s.zones)) {
    for (const [speed, rate] of Object.entries(speeds)) {
      const where = `${file}: zones.${zone}.${speed}`;
      if (!s.services.includes(speed)) throw new Error(`${where}: "${speed}" is not listed under "services"`);
      if (!(rate.days[0] >= 0 && rate.days[0] <= rate.days[1])) throw new Error(`${where}: "days" must be [shortest, longest]`);
      if (!rate.steps.length || rate.steps.some((x, i) => !(x[1] >= 0) || (i > 0 && x[0] <= rate.steps[i - 1][0]))) throw new Error(`${where}: "steps" must be [up to kg, price] pairs with rising weights`);
    }
  }
  checked = true;
  return s;
}

/** Countries offered in the estimate, named and sorted in the page language. */
export function destinations(locale: Locale): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return Object.keys(getShipping().countries)
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}
