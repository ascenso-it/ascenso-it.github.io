#!/usr/bin/env node
// Saves the photos of the real products listed in scripts/reference-sources.json into scripts/reference/,
// named by product (tappo-haurio.jpg). The image generator sends such a photo along with the prompt, so the
// concept photo copies the real item instead of a description. The folder is git-ignored.
//
//   npm run images:references              downloads the ones that are missing
//   npm run images:references -- --force   downloads them all again
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';

const sources = JSON.parse(readFileSync(process.env.REFERENCE_SOURCES || 'scripts/reference-sources.json', 'utf8')).photos;
const force = process.argv.includes('--force');
const dir = 'scripts/reference';
mkdirSync(dir, { recursive: true });
let saved = 0, kept = 0, failed = 0;
for (const [slug, url] of Object.entries(sources)) {
  const have = readdirSync(dir).find((f) => f.replace(/\.[a-z]+$/i, '') === slug);
  if (have && !force) { kept++; continue; }
  try {
    const res = await fetch(url);
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) throw new Error(`answered ${res.status} ${type}`);
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type.split(';')[0]];
    if (!ext) throw new Error(`unsupported image type ${type}`);
    const file = `${dir}/${slug}.${ext}`;
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log(`saved ${file}`);
    saved++;
  } catch (err) {
    console.error(`FAILED ${slug}: ${url} (${err.cause?.code ?? err.message})`);
    failed++;
  }
}
console.log(`${saved} saved, ${kept} already there, ${failed} failed`);
if (failed) process.exitCode = 1;
