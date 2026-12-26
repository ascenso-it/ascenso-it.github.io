import type { APIRoute } from 'astro';
import { locales, withBase, pdfFile } from '../i18n';

// Read by scripts/build-pdf.mjs: which print page becomes which PDF file.
export const GET: APIRoute = () =>
  new Response(JSON.stringify(locales.map((locale) => ({ locale, page: withBase(`print/${locale}/`), file: `downloads/${pdfFile[locale]}` })), null, 1), {
    headers: { 'Content-Type': 'application/json' },
  });
