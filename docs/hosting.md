# Hosting: GitHub Pages for review, Cloudflare for the public site

Checked against the providers' documentation on 24 Dec 2026 (links at the end). Neither workflow has been run yet:
treat the first run of each as a test.

The two workflow files are delivered in `docs/workflows/`. GitHub only runs workflows found in `.github/workflows/`,
so move them there before the first push: `mkdir -p .github/workflows && mv docs/workflows/*.yml .github/workflows/`.

## Which one

| | GitHub Pages | Cloudflare (Workers static assets) |
|---|---|---|
| Cost | Free | Free plan |
| Limits | 1 GB site, 100 GB/month bandwidth (soft), 10 min deploy | Requests for static files free and unlimited; 20,000 files, 25 MiB per file |
| Business use | **Not allowed as free hosting for an online business or e-commerce site** (GitHub Pages limits and GitHub's additional product terms) | Terms do not bar business use of the free plan; they do bar taking card data on it (this site takes none) |
| Repository | Must be public on a free organisation | Can be private |
| Domain | Any registrar, a few DNS records | Simplest with `ascenso.it` nameservers moved to Cloudflare |

Recommendation: use GitHub Pages now, as a draft that only you and Paola open (it carries `noindex`), and put the
public site on Cloudflare. A catalogue whose cart collects orders for the business is the kind of site the GitHub
Pages terms rule out, even with no payment taken. This is my reading of the terms, not legal advice.

Not recommended: Vercel's free Hobby plan is for non-commercial use only. Netlify's free plan pauses the site when its
monthly credits run out.

## A. GitHub Pages (review site)

1. Create the organisation `Ascenso-IT` (free) in the browser, then push this repository as
   `Ascenso-IT/ascenso-it.github.io` (commands in the README).
2. Repository > Settings > Pages > Build and deployment > Source: **GitHub Actions**.
3. Push to `main`. The workflow `deploy-pages.yml` builds the site and the PDFs and publishes to
   `https://ascenso-it.github.io/`.
4. Optional repository variables (Settings > Secrets and variables > Actions > Variables):
   `PUBLIC_ORDER_ENDPOINT` (the Apps Script URL). Leave `PUBLIC_INDEXABLE` unset so the review site stays a draft.

Because the repository is named `<organisation>.github.io`, the site is served from the root and needs no `BASE_PATH`.

If you ever point a domain at Pages: verify the domain in the organisation settings first (Settings > Pages > Add a
domain, add the TXT record GitHub shows), set the custom domain in the repository's Pages settings, then add the DNS
records from GitHub's guide (four A records for the apex, a CNAME from `www` to `ascenso-it.github.io`), and tick
Enforce HTTPS when it becomes available. Set the variable `SITE_URL` to the new address.

## B. Cloudflare (public site)

The build runs on GitHub Actions (it needs Chrome for the PDFs) and uploads `dist/` to Cloudflare.

1. Create a free Cloudflare account for the business.
2. Create an API token: My Profile > API Tokens > Create Token > template **Edit Cloudflare Workers**. Copy the token
   and the Account ID (shown on the Workers & Pages overview).
3. In the GitHub repository > Settings > Secrets and variables > Actions:
   - Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
   - Variables: `CLOUDFLARE_DEPLOY` = `true`; `CLOUDFLARE_SITE_URL` = the address the site will have
     (start with the `workers.dev` address Cloudflare gives you, later `https://www.ascenso.it`);
     `CLOUDFLARE_INDEXABLE` = `true` only on launch day; `PUBLIC_ORDER_ENDPOINT` = the Apps Script URL.
4. Run the workflow **Deploy to Cloudflare** (Actions tab > Run workflow). It publishes a Worker named `ascenso-site`
   (see `wrangler.jsonc`) at `https://ascenso-site.<your-subdomain>.workers.dev`.
5. Check the site there, including an order request.

### Moving ascenso.it

Workers custom domains need the domain's DNS (nameservers) on Cloudflare. The `.it` registration itself stays with the
current registrar: Cloudflare does not register `.it` domains.

1. **Write down every existing DNS record first**, above all the mail records (MX, SPF/TXT, DKIM, DMARC, anything for PEC).
   If these are lost, email stops.
2. In Cloudflare: Add a site > `ascenso.it` > Free plan. Compare the records it imports with your list and add any missing.
3. At the registrar, replace the nameservers with the two Cloudflare gives you. Wait for Cloudflare to show the domain as active.
4. Workers & Pages > `ascenso-site` > Settings > Domains & Routes > Add > Custom domain: `www.ascenso.it` and `ascenso.it`.
   Remove any old A/CNAME record for those names if Cloudflare reports a conflict.
5. Set `CLOUDFLARE_SITE_URL` to `https://www.ascenso.it`, set `CLOUDFLARE_INDEXABLE` to `true`, run the workflow again.
6. Redirect the old pages: the current site's addresses (`/tappi-haurio/`, `/tubi-anas-107/` …) differ from the new ones.
   Add a `public/_redirects` file (one line per old address, `/tappi-haurio/ /prodotti/tappo-haurio/ 301`) before launch so
   links and search results keep working.
7. Switch off the old WordPress hosting only after email and the new site have both been checked.

If the nameservers must stay where they are: Cloudflare Pages (the older product) accepts a `www` subdomain through a
single CNAME record at the registrar, but not the bare `ascenso.it`. You would deploy with
`wrangler pages deploy dist --project-name=<name>` instead; ask before going this way.

Cloudflare's own Git integration (Workers Builds) also exists, but its build machines may not have Chrome for the PDF
step (not checked), so this repository builds on GitHub Actions instead.

### Free extras on Cloudflare

- Web Analytics: free, no cookies. Not installed here; adding it changes the privacy page.
- Turnstile (spam check for forms): free. Not installed; the forms use a hidden field, a time check and a per-address
  limit. Add Turnstile if spam appears.

## Launch checklist

- [ ] Data points in README "To verify with Paola" resolved; `todo:` lists emptied.
- [ ] Real photos in place (draft images disappear from the public build).
- [ ] Translations read by native speakers, or the unread languages removed from `src/i18n/config.ts`.
- [ ] Privacy page reviewed; terms of sale confirmed current.
- [ ] Apps Script deployed, test order received in the sheet and by email.
- [ ] `_redirects` from the old addresses.
- [ ] `CLOUDFLARE_INDEXABLE=true`, deploy, then check `robots.txt` and one page's source for the absence of `noindex`.

## Sources

- GitHub Pages limits: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub terms for additional products (Pages): https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features
- GitHub Pages custom domains: https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site
- Astro on GitHub Pages: https://docs.astro.build/en/guides/deploy/github/
- Astro on Cloudflare Workers: https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/
- Workers static assets billing and limits: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ and https://developers.cloudflare.com/workers/platform/limits/
- Pages versus Workers, custom domains: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
- Deploying from GitHub Actions: https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/ and https://github.com/cloudflare/wrangler-action
- Cloudflare terms: https://www.cloudflare.com/terms/ ; supported registrar TLDs: https://www.cloudflare.com/tld-policies
- Vercel terms (Hobby plan): https://vercel.com/legal/terms ; Netlify pricing: https://www.netlify.com/pricing/
