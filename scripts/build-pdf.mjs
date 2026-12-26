#!/usr/bin/env node
// Turns the printable catalogue pages of the built site (dist/) into PDF files, one per language.
// Runs after `astro build` (see "build" in package.json). Needs a local Chrome, Chromium or Edge:
// it is found automatically on macOS, Linux and GitHub's runners; otherwise set CHROME_PATH.
import { createServer } from 'node:http';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import puppeteer from 'puppeteer-core';

const dist = path.resolve('dist');
const base = (process.env.BASE_PATH || '/').replace(/\/$/, '');
const optional = process.env.PDF_OPTIONAL === '1';

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find((p) => p && existsSync(p));
}

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function serve() {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (base && p.startsWith(base)) p = p.slice(base.length);
      let file = path.join(dist, p);
      if (!file.startsWith(dist)) throw new Error('outside dist');
      if (p.endsWith('/')) file = path.join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const manifestFile = path.join(dist, 'pdf-manifest.json');
if (!existsSync(manifestFile)) {
  console.error('build-pdf: dist/pdf-manifest.json not found. Run `npm run build:site` first.');
  process.exit(1);
}
const chrome = findChrome();
if (!chrome) {
  const msg = 'build-pdf: no Chrome/Chromium/Edge found. Install Google Chrome or set CHROME_PATH=/path/to/chrome.';
  if (optional) { console.warn(`${msg} Skipping the PDF catalogue (PDF_OPTIONAL=1): its download links will not work.`); process.exit(0); }
  console.error(`${msg} To build the site without the PDF: PDF_OPTIONAL=1 npm run build`);
  process.exit(1);
}

const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}`;
const sandboxOff = process.env.CI || (process.getuid && process.getuid() === 0);
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: sandboxOff ? ['--no-sandbox', '--disable-setuid-sandbox'] : [] });

try {
  for (const entry of manifest) {
    const page = await browser.newPage();
    const response = await page.goto(origin + entry.page + (process.env.PDF_UNITS === 'imperial' ? '?units=imperial' : ''), { waitUntil: 'networkidle0' });
    if (!response || !response.ok()) throw new Error(`build-pdf: ${entry.page} answered ${response?.status()}`);
    await page.evaluate(() => document.fonts.ready);
    const out = path.join(dist, entry.file);
    await mkdir(path.dirname(out), { recursive: true });
    // Page size, margins and the running footer are set in src/styles/print.css (@page rules).
    await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
    await page.close();
    // Copy for `npm run dev`, which serves public/ and has no dist/ (git-ignored).
    const devCopy = path.join('public', entry.file);
    await mkdir(path.dirname(devCopy), { recursive: true });
    await copyFile(out, devCopy);
    console.log(`build-pdf: ${entry.file}`);
  }
} finally {
  await browser.close();
  server.close();
}
