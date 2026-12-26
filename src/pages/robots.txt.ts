import type { APIRoute } from 'astro';

// Until PUBLIC_INDEXABLE=true the whole site asks search engines to stay away.
export const GET: APIRoute = ({ site }) => {
  const open = import.meta.env.PUBLIC_INDEXABLE === 'true';
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const body = open
    ? `User-agent: *\nAllow: /\nSitemap: ${new URL(`${base}/sitemap-index.xml`, site).href}\n`
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
