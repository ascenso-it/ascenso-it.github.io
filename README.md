# Ascenso Articoli Tecnici: website

Multilingual catalogue site for [Ascenso Articoli Tecnici](http://www.ascenso.it) (Milan): 35 products, 496 item codes,
an order-request cart that emails the office, a PDF catalogue per language, and visitor settings for language,
units (metric / imperial) and currency. Static site built with [Astro](https://astro.build); no server to run.

**Status: draft for internal review.** Product data was copied from the current ascenso.it pages on 24 Dec 2026.
French, German, Spanish and Korean are machine drafts. Product images are AI concept drafts. Nothing here is published until you deploy it.

## Quick start

Needs Node 22.23.4 or newer, and Google Chrome (only for the PDF catalogue).

```bash
npm install
npm run dev          # http://localhost:4321, reloads as you edit
npm run build        # site in dist/ plus dist/downloads/*.pdf
npm run preview      # serve dist/ locally
npm run check        # type and template check
npm run i18n:check   # what is still untranslated, per language
npm test             # unit tests: discounts, sheet sync, Apps Script on a stand-in for Google
npm run sheet:pull   # copy the office sheet's data into the files here (see docs/sheet-backend.md)
```

Before committing, run `npm run check && npm run build && npm run i18n:check && npm test` (the type check must be clean), then open
the pages you touched.

No Chrome on this machine? `PDF_OPTIONAL=1 npm run build` builds the site without the PDFs.

The PDF catalogues are made by `npm run build`, not by `npm run dev`. The build also copies them to
`public/downloads/` (git-ignored) so the dev server can serve them afterwards. Until a build has run on a machine,
the "Download PDF" links in `npm run dev` open the print layout (`/print/it/`, `/print/en/` …) instead.

## Where things live

| You want to change | Edit |
|---|---|
| A product's text (Italian) | `src/content/products/<slug>.yaml` |
| Sizes, item codes, prices | `src/data/variants.csv` (one row per code; opens in Excel/Numbers; separator `;`) |
| Company name, address, phone, currencies | `src/data/site.json` |
| Minimum order, quantity discounts, currency markup, test-price switch | `src/data/pricing.json` |
| Interface text and page copy | `src/i18n/ui/<language>.json` |
| Translations of product text | `src/i18n/catalog/<language>.json` (keyed by the Italian text) |
| Chemical resistance table | `src/data/elastomer-guide.csv`, names translated in `src/i18n/guide/<language>.json` |
| Material property tables | `src/data/materials.json` |
| Customer quotes | `src/data/testimonials.json` (section stays hidden while the list is empty) |
| Product and page images | `src/assets/products/`, `src/assets/site/` (by file name, see below) |
| Languages and URL names | `src/i18n/config.ts` |
| Look (colours, type, spacing) | `src/styles/global.css`; PDF look in `src/styles/print.css` |
| Page templates | `src/views/*.astro`, shared parts in `src/components/` |
| Cart and forms | `src/scripts/*.ts`; the receiving script is `apps-script/Code.gs` |

Content and presentation are separate on purpose: editing a YAML, CSV or JSON file never requires touching a template.

**The office can edit the content rows of this table in a Google Sheet instead** (not the languages, the look, the
templates, the scripts or the home page graphics): products, codes, prices,
discounts, stock, shipping, product pictures, company details, every interface and page text, translations, the
guide, the material tables and customer quotes, with a publish button and automatic translation:
[docs/sheet-backend.md](docs/sheet-backend.md). Its first runs on Google are done and the rest is still to test (see
"What has been tested"). Once the sheet is in use, each build takes that data from the sheet, the files here become its
copy, and the deploy commits them back: pull before editing.

What a cell of the sheet becomes on the site (test prices and test stock; the sheet side is a drawing, and two more
pictures are in [docs/sheet-backend.md](docs/sheet-backend.md#what-a-cell-becomes-on-the-site)):

![Rows of the Codici and Sconti tabs above the size table of a product page: code, diameters, price, stock and quantity discounts carry the same numbers in both](docs/guide/foglio-sito-codici.png)

## Ground rules

1. **Do not invent product facts.** No prices, dimensions, weights, shipping rates, certifications, patent claims, usage
   steps, customer names or quotes that are not in the data or confirmed by Paola Ascenso, the owner (shipping rates come
   from the courier). If something is unknown, leave the field empty and add a line to the product's `todo:` list.
   Claims must match what suppliers document.
2. **Italian is the source.** Edit Italian first, then `catalog/en.json`, then the other languages. Keep brand names
   unchanged (ANAS/107®, Silikone HW/55®, Viton®, Haurio, Guko, Sil-Food) and keep `{placeholders}` intact.
3. **Draft by default.** Anything unverified (AI images, machine translations, placeholder copy) must be visibly draft and
   excluded from the public build. Do not remove the draft banner or the `noindex` logic.
4. **No secrets in the repository.** API keys and Cloudflare tokens go in GitHub secrets or a local `.env` (git-ignored).
   The Apps Script URL is public by nature.
5. **Keep it static and light.** No client framework, no analytics or third-party scripts, self-hosted fonts
   (`@fontsource`). The site must work with JavaScript off, except for the cart, search, the settings toggles and the
   stock figures.
6. **Keep it accessible.** Real buttons and labels, visible focus, tables with headers, alt text on images.
7. **Leave the legal pages' meaning alone.** Terms and privacy are the company's text, or drafts for an adviser.

## Everyday edits

**Add a product.** Copy an existing file in `src/content/products/`, name it `<slug>.yaml` (the slug becomes the URL),
write the Italian text, then add its codes to `variants.csv` with the same slug in the `product` column.
The build stops with a clear message if a row points to a product that does not exist or a code appears twice.

**Sizes.** Measurement columns are in millimetres (`inner_mm`, `outer_mm`, `top_mm`, `bottom_mm`, `height_mm`, `bore_mm`,
`a_mm` … `d_mm`, `size_mm`, `length_mm`, `width_mm`, `thickness_mm`) plus `volume_ml`. Fill only the ones that apply; the table
shows the columns that have values. `group` splits a product into several tables; `label` is free text for the row.
Decimals may use a point or a comma.

**Prices.** Fill `price_eur` (VAT excluded). Empty means "on request". Once any price exists, product pages show a price
column, the order page shows an indicative total, and the currency selector converts it.
Note: anything in this repository and on the site is public. Leave the column empty if the price list must stay private.

**Quantity discounts.** `tiers` in `src/data/pricing.json`: from `minQty` pieces, `discountPct` off or a fixed `priceEur`,
for every product (`"product": "*"`), one product or one code. The most specific set that exists replaces the others.
Product pages list the breaks and the order page applies them.

**Test prices are on right now.** Every code carries 9.99 and the discounts are 5, 10 and 15% from 10, 50 and 100
pieces, so the cart and totals can be tried. While `test` is `true` in `src/data/pricing.json`, pages show a test note,
the PDF leaves prices out, and the public build (`PUBLIC_INDEXABLE=true`) stops with an error. Put in the real prices
and discounts or empty them, then set it to `false`.

**Images.** Drop files in `src/assets/products/` named after the product slug:

```
tappo-haurio.photo.jpg            real photo
tappo-haurio.illustration.png     drawing
tappo-haurio.photo.draft.jpg      placeholder or AI concept image
```

Files with `.draft` show a "draft" badge and are left out of the public build. Use it for any picture that stands in
for a real product (AI concept images, placeholders). The home page graphics in `src/assets/site/` (`hero`, `lab`) are
decorative drawings made for the site, not pictures of a product, so they are not marked draft. When a product has both a photo and an
illustration, its picture carries a small "Photo / Drawing" switch (home cards and product page) that changes that
picture only; nothing is saved. Which kind shows first, and which one the catalogue thumbnails and the PDF use, is
`images.default` in `site.json` (`photo` or `illustration`). A product without any image shows a family icon.

### Concept images with AI

For internal review only: they carry the "draft" badge and never reach the public build. The prompts, one photo and one
illustration per product with the generator recommended for each, are in [docs/image-prompts.md](docs/image-prompts.md).

**What is there now.** Every product has a concept photo and a concept illustration. 24 photos were generated by Google
from the real product photo on the current ascenso.it, the other 11 by Recraft from a description only; all 35
illustrations were generated by Google from a description. Details and caveats: [docs/concept-photos.md](docs/concept-photos.md).

**By hand, no setup**

1. Save a photo of the real product: the one on the current ascenso.it page, or a phone photo on a plain background.
2. Open the generator named for that product in `docs/image-prompts.md` (the Gemini app or Google AI Studio for photos,
   recraft.ai for line drawings). Attach the photo and paste the photo style block, the reference sentence and the
   product's `Subject:` line.
3. Save the result as `src/assets/products/<slug>.photo.draft.png` (or `<slug>.illustration.draft.png`). PNG, JPG and
   WebP work; export Recraft drawings as PNG and keep the SVG for later. `npm run dev` shows it on the product page.
   When a draft for that product and kind already exists, delete the old `….draft.jpg` when you add yours, so only one
   file per product and kind remains.

**In a batch, with a Google AI Studio API key**

```bash
cp .env.example .env                                          # once, then set GEMINI_API_KEY_FILE in it (see below)
npm run images:generate -- --dry-run                          # lists what would be requested, sends nothing
npm run images:generate -- --only tappo-haurio --kind illustration --force   # one image first
npm run images:generate -- --kind illustration --force        # all illustrations (34 requests)
npm run images:references                                     # real product photos from ascenso.it -> scripts/reference/
npm run images:generate -- --kind photo --referenced --force  # photos redone from those references (24 products)
cp ~/Pictures/haurio.jpg scripts/reference/tappo-haurio.jpg   # or your own photo of an item, named by slug (git-ignored)
```

Keep the key in a text file outside the project that holds nothing but the key, and name that file in `.env`
(`"~/"` is your home folder; quote the path if it has spaces):

```bash
GEMINI_API_KEY_FILE="~/Library/CloudStorage/GoogleDrive-you@example.com/My Drive/private/aistudio api-key.txt"
```

The script reads the first line of that file and never prints it; the key is not copied into the project.

Options: `--only slug,slug`, `--kind photo|illustration`, `--referenced` (only products with a photo in
`scripts/reference/`; the list of source photos is `scripts/reference-sources.json`), `--model <id>`, `--force` (replace existing drafts; real
images are never replaced). A prompt that says "as in the reference photo" is skipped until that photo is in
`scripts/reference/`. The key comes from Google AI Studio (aistudio.google.com/apikey). A Google Workspace Gemini licence covers the Gemini app, not the API,
and these image models have no free tier, so the key's project needs billing: about $0.13 per image on Nano Banana Pro
and $0.07 on Nano Banana 2 at the 1K size the script requests (checked 25 Dec 2026): about $4.60 for the 34 illustrations.
Try one product first. Without a reference photo the
result is a plausible object, not Ascenso's. To change a prompt, edit `scripts/image-prompts.mjs` and run `npm run images:prompts`.

## Languages

Italian is the source language. Live: `it` (no URL prefix), `en`, `fr`, `de`, `es`, `ko`. Korean pages use the English
words in their addresses (`/ko/products/…`) and the Hangul fonts already on the visitor's device.

- Interface text: `t(locale, 'nav.products')` reads `src/i18n/ui/<locale>.json`.
- Product text: written once in Italian; `tr(locale, text)` looks it up in `src/i18n/catalog/<locale>.json`.
  If you change an Italian sentence, its translations fall back to English, then Italian, until you add the new sentence
  to the catalogue files. `npm run i18n:check` lists what is missing.
- Add a language: add its code, names, URL words and PDF file name in `src/i18n/config.ts`, add it to the `units` and
  `currency` defaults in `src/data/site.json`, then create `ui/<code>.json`, `catalog/<code>.json` and `guide/<code>.json`
  (copy the English ones and translate), and add a block to `COPY` in `apps-script/Code.gs` for the confirmation email.

The French, German, Spanish and Korean files were drafted by AI and need a native reader, above all the terms of sale
(marked as courtesy translations) and the chemical names in the guide.

## Units and currency

Settings sit in the dark bar at the top of every page: language, `mm | in`, and currency. They are remembered in the
visitor's browser. A link can preset them: `?units=imperial&currency=USD`.

- **Units.** Data is stored in metric. Tables, temperatures and volumes are converted on screen (inches to 3 decimals,
  °F, US fl oz) by `src/lib/units.ts` and the `<M>` component. Measurements written inside sentences stay metric.
  Inch values are rounded conversions, not nominal inch sizes; the page says so when inches are selected.
- **Currency.** Prices are stored in euros. EUR, GBP, CHF, USD, JPY, SGD and KRW are offered (`site.json`; Korean pages
  start in won); currencies other than the euro are shown
  as "≈" indicative amounts using the ECB reference rates in `src/data/rates.json`, refreshed on each deploy
  (`npm run rates`). `fxMarkupPct` in `pricing.json` adds a percentage to those amounts, and the price note says so.
  Invoices stay in euros.
- **Imperial PDF edition.** `PDF_UNITS=imperial npm run build:pdf` prints the catalogue in inches.

## Order requests

"Add" on any code puts it in the request (kept in the browser, no account). The request page collects company and
delivery details and posts to a Google Apps Script web app, which logs it in a Google Sheet, emails the office an
organised summary with the customer as reply-to, and sends the customer a confirmation in their language. No payment
is taken online. Until the endpoint is configured, the form opens the visitor's mail program with the request filled in.
Setup: [docs/order-backend.md](docs/order-backend.md).

**Stock.** When the script serves stock (`?q=stock`, see [docs/sheet-backend.md](docs/sheet-backend.md)), product and
order pages show "N in stock", or how long the rest takes when a line asks for more. It is information only and never
blocks a request; with no answer from the script nothing is shown.

## Shipping estimate

The order page lets the visitor pick a destination country and a delivery speed and shows an indicative cost and delivery
time, worked out in the browser from the weight of the request. Destinations, speeds, delivery days and price steps are in
`src/data/shipping.json`; item weights go in the `weight_g` column of `src/data/variants.csv`. The choice travels with the
order request to the sheet and the office email. **The figures there now are public list prices of Poste Italiane and DHL,
kept only to try the calculator** (`"test": true` shows a notice and blocks the public build). What to ask Paola, how
to enter her courier's rates and how to switch the estimate off: [docs/shipping.md](docs/shipping.md).

## PDF catalogue

`/print/<language>/` is a print layout of the whole catalogue; `scripts/build-pdf.mjs` prints it to
`dist/downloads/` with a local Chrome, one file per language (`ascenso-catalogo-it.pdf`, `ascenso-catalogue-en.pdf`,
`-fr`, `ascenso-katalog-de.pdf`, `-es`, `-ko`). It always matches the site's data. Each product shows its picture
(the kind set in `site.json` `images.default`, else the other one); draft pictures carry a "draft" tag and are left
out of public builds, like on the site. The running footer uses CSS page-margin boxes, which need Chrome 131 or newer.

## Draft and public builds

By default every build is a draft: a yellow banner, `noindex`, `robots.txt` that blocks crawlers, draft images, and the
"to check" notes on product pages. Set `PUBLIC_INDEXABLE=true` (repository variable or `.env`) for the public build:
no banner, indexable, sitemap advertised, draft images and notes removed.

The public build is refused while `test` is still true in `pricing.json` or in `shipping.json`. Until
real photos replace the draft images, a public build shows a family icon in place of each product picture.

## How the code works

For anyone changing templates or scripts; content edits do not need this.

- **Pages.** `src/pages/[...path].astro` generates every page in every language from the route table in
  `src/i18n/config.ts` and renders one template from `src/views/`. Do not add per-language page files.
- **Print pages.** `src/pages/print/[locale].astro` is separate on purpose: all views in one route share one CSS bundle,
  and the print styles must not leak into the site. Only `src/layouts/Print.astro` may import `print.css`.
- **Catalogue data.** `src/lib/catalog.ts` joins the product files, `variants.csv` and the JSON data, and does the build
  checks. `src/lib/images.ts` finds images by file name.
- **Text.** Besides `t()` and `tr()` (see Languages), `trFluid()` translates the chemical names in the guide.
- **Units.** `<M locale mm|ml|c />` renders a span with both values and `src/scripts/site.ts` swaps the text. Never
  hard-code a unit in a template, and never store inches.
- **Money.** `data-eur` spans are reformatted in the browser. Quantity discounts are pure functions in
  `src/lib/pricing.ts`, used by the build and by the order page.
- **Sheet.** `scripts/sheet-pull.mjs` (checks in `scripts/sheet/validate.mjs`) writes the data files from the office
  sheet, and `src/data/sheet-images.json`, its record of which Drive file each picture came from; `src/pages/data/seed.json.ts` is the reverse; `src/scripts/stock.ts` shows live stock. Shapes:
  `docs/sheet-contract.md`.
- **Cart.** `src/scripts/cart.ts` keeps the request in localStorage (`ascenso.cart.v1`), `src/scripts/order.ts` runs the
  order page and the shipping estimate (data validated by `src/lib/shipping.ts`), and `src/scripts/send.ts` posts to
  `apps-script/Code.gs` as text/plain, which avoids a CORS preflight.
- **Clickable boxes.** A box that leads to one page is clickable as a whole: the link sits in the heading with class
  `stretched` inside a `card-link` / `aside-link` box, with no second link inside. Catalogue rows use `data-href` plus a
  real link on the name. Controls inside such a box (the switch in `Pic.astro`) need `z-index: 2` to stay usable.
- **Phones (700 px and less).** Size tables and order lines turn into stacked blocks, so they do not scroll sideways; each
  size cell repeats its name and unit in `.cell-label` / `.cell-unit`, hidden on wider screens. Only the wide tables of
  the elastomer guide scroll sideways.

## Deploy

Two workflows in `.github/workflows/`:

- `deploy-pages.yml`: builds the site and PDFs and publishes `dist/` to <https://ascenso-it.github.io/> on every push to
  `main`. Good for the review stage (the site asks search engines to stay away, but anyone with the address can open it).
- `deploy-cloudflare.yml`: Cloudflare (free plan), off until you switch it on. Recommended for the public site, because
  GitHub Pages' terms do not allow using it as free hosting for an online business.

Step by step, with DNS for `ascenso.it`: [docs/hosting.md](docs/hosting.md).

## GitHub Pages setting

In the repository: Settings > Pages > Build and deployment > Source must be **GitHub Actions**. With "Deploy from a
branch", GitHub runs Jekyll on the source files and fails on the `.astro` pages. A `.nojekyll` file does not fix that:
it would publish the source instead of the built site. (GitHub Pages on a free organisation needs a public repository.)

A public repository also makes the draft AI concept images in `src/assets/products/` public, even though the draft
site itself asks search engines to stay away. To keep the review private, keep the repository private and deploy the
review site with the Cloudflare workflow instead (see [docs/hosting.md](docs/hosting.md)), or leave the `.draft` images
out of the repository.

## What has been tested

Last full local pass: 25 Dec 2026, on a fresh copy installed with `npm ci`.

- **Tested:** type check, translation check, build of 271 pages and 6 PDFs; cart, order request and shipping estimate
  against a mock of the Apps Script (`doPost` run in Node with stand-in Google services); prices in every currency; 404
  pages; every internal link and asset; an axe-core scan (WCAG 2.1 A and AA) of 16 key pages at desktop and phone width
  with no issues; pages with JavaScript off; keyboard focus; no sideways scrolling of size tables on phones.
- **Public build, rehearsed in a temporary copy:** refused while test prices or test shipping figures are in; with those
  cleared, no draft banner, notes or draft images, `noindex` only on the order request, print layout and 404, and a
  sitemap of the indexable pages only.
- **Image script:** `images:generate` was tested against a mock and has run against the live Gemini API.
- **Exchange rates:** `scripts/update-rates.mjs` has run against the live ECB feed (26 Dec 2026).
- **GitHub Pages:** `deploy-pages.yml` has run on GitHub (26 Dec 2026); every page in the sitemap loads on the live site.
- **Order requests on Google:** an order and a contact message sent from the live site reached the first version of
  `Code.gs`, filled the Google Sheet and were confirmed by email (26 Dec 2026).
- **Sheet back end, locally only (26 Dec 2026):** `npm test` (131 tests: discount rule, sheet pull including refusals
  and pictures, and the extended `Code.gs` on a stand-in for Google's services); type check, build and translation
  check with it in place; `/data/seed.json` pulled back through `sheet-pull.mjs` changes two number formats and nothing
  else; discounts, currency markup and stock wording checked in a headless browser at desktop and phone width against
  a stand-in stock server.
- **Sheet back end on Google, first runs (26 to 27 Dec 2026):** setting up the tabs, the import from the site, the
  picture copy to Drive, test stock and the phone panel (Chrome on an iPhone) ran; the live script serves stock for
  496 codes and an export with every section and 70 pictures. Two of the 70 copied pictures arrived empty in Drive, so
  the first publish was refused by the build's checks and the site stayed as it was; the script was then changed to
  catch that (that change has not run on Google). With the two files replaced, two publishes from the sheet completed:
  an Italian sentence changed in the sheet was machine-translated into the five other languages, the site was built
  from the sheet, and the deploy committed the data back to `main` (`1ff89a1`, `b63ba81`).
- **Not tested yet:** on Google, automatic nightly publishing, confirming a request, the restock email, swapping a
  picture, sending from a company address, the panel in Safari, the change that leaves unused translations out of
  the site's files; and the Cloudflare workflow and deployment. Treat their first runs as tests and read the logs.
  The tests to run on Google, with steps and expected results: [docs/sheet-tests.md](docs/sheet-tests.md).
- **Office guide:** the Italian guide for the office is a Google Doc in the company's Drive folder, not in this
  repository; the pictures it shows are here, in [docs/guide/](docs/guide/README.md), and were inserted into it from
  there (27 Dec 2026).

## Known gaps

- No server-side price check: totals on the order page are indicative, and the office confirms by email.
- Item weights are missing, so the shipping estimate uses a default weight.
- Measurements inside sentences are not converted to imperial units.
- Translations, images and shipping figures are still drafts or test data, as described in their sections above.
- The office sheet's limits (stock a minute old, forecast needs history, pictures removed from the sheet stay) are
  listed in `docs/sheet-backend.md`.

## To verify with Paola before going public

Each product file has a `todo:` list shown on draft pages. The main points:

- Founding year: the current site says 1945, the anniversary logo implies 1944 (`site.json` uses 1944).
- Tappo Haurio: patent year and status before the word "brevettato" stays; what types 60/80/100 mean; how-to-use steps.
- Codes that look like typos on the current site and were copied as found: `070713`, `062030`, `062535`, `308306`,
  `100710`, `030811`, `480507`, conical stoppers `4001B`, `41101`, `4011`, `2121`. Two rows were adjusted or left out and
  are flagged in their files: silicone 5x7 (duplicate code `370508`) and sheet `42101202`.
- Postcode of the Milan address (`zip` in `site.json`), and whether the fax number should be shown.
- The privacy page is a draft for an adviser to review.
- Real photos, and customer quotes with consent.
- Shipping: which courier and services Ascenso uses, its rates by destination and weight, the weight of each item, and
  whether prices abroad are quoted with or without duties (see `docs/shipping.md`).
- A Korean reader for the Korean pages, as for the other translations.

© Ascenso Articoli Tecnici. Product data and texts belong to the company.
