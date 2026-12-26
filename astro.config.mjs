import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// SITE_URL and BASE_PATH come from the environment so the same code deploys to
// GitHub Pages (https://ascenso-it.github.io), Cloudflare or the final domain.
const site = process.env.SITE_URL || 'https://ascenso-it.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  build: { format: 'directory' },
  // Pages that ask search engines to stay away are left out of the sitemap: the print layout and the order request
  // (its address in each language, as in src/i18n/config.ts).
  integrations: [sitemap({ filter: (page) => !/\/(print|richiesta-ordine|order-request|demande-de-commande|bestellanfrage|solicitud-de-pedido)\//.test(page) })],
});
