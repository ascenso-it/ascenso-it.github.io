#!/usr/bin/env node
// Refreshes src/data/rates.json from the European Central Bank's daily reference rates.
// Run by the deploy workflows before each build; safe to run by hand: npm run rates
import { readFileSync, writeFileSync } from 'node:fs';

const FEED = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export function parseFeed(xml) {
  const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const rates = {};
  for (const [, currency, rate] of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[currency] = Number(rate);
  return { date, rates };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const site = JSON.parse(readFileSync('src/data/site.json', 'utf8'));
  const wanted = site.currency.available.filter((c) => c !== 'EUR');
  const res = await fetch(FEED);
  if (!res.ok) throw new Error(`ECB feed answered ${res.status}`);
  const { date, rates } = parseFeed(await res.text());
  const picked = Object.fromEntries(wanted.map((c) => [c, rates[c]]));
  if (!date || wanted.some((c) => !(picked[c] > 0))) throw new Error('ECB feed: could not read the rates, keeping the previous file');
  writeFileSync('src/data/rates.json', JSON.stringify({ base: 'EUR', date, source: 'ECB euro foreign exchange reference rates', rates: picked }, null, 2) + '\n');
  console.log(`rates.json updated (${date}): ${wanted.map((c) => `${c} ${picked[c]}`).join(', ')}`);
}
