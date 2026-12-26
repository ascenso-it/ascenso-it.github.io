// All measurements are stored in metric units (mm, °C, ml). These helpers produce the
// text for both systems; the page shows one or the other according to the visitor's choice.
export type UnitSystem = 'metric' | 'imperial';
export interface Pair { m: string; i: string }

export function fmt(n: number, locale: string, maxDigits = 2): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxDigits, useGrouping: false }).format(n);
}

/** Length given in mm: metric value in mm, imperial value in inches (rounded conversion). */
export function length(mm: number, locale: string): Pair {
  const inches = mm / 25.4;
  return { m: fmt(mm, locale), i: fmt(inches, locale, inches < 10 ? 3 : 2) };
}

/** Volume given in ml: metric in ml, imperial in US fluid ounces. */
export function volume(ml: number, locale: string): Pair {
  return { m: fmt(ml, locale), i: fmt(ml / 29.5735, locale, 1) };
}

/** Temperature given in °C, with sign and unit: "−40 °C" / "−40 °F". */
export function temperature(c: number, locale: string): Pair {
  const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');
  const f = Math.round((c * 9) / 5 + 32);
  return { m: `${sign(c)}${fmt(Math.abs(c), locale)} °C`, i: `${sign(f)}${fmt(Math.abs(f), locale)} °F` };
}

export const unitLabels = {
  length: { m: 'mm', i: 'in' },
  volume: { m: 'ml', i: 'fl oz' },
} as const;
