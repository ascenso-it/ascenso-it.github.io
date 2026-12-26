# Sheet backend: data contract (working draft)

The Google Sheet is where the office edits prices, quantity discounts, stock, shipping rates, product text and images.
`apps-script/Code.gs` (bound to the sheet, deployed as the web app the order form already posts to) serves that data;
`scripts/sheet-pull.mjs` turns it into the files the site builds from. This file fixes the shapes both sides use.

## Web app (GET, no key: everything served here is shown on the site anyway)

| Request | Answer |
|---|---|
| `<endpoint>` | `{ "ok": true, "service": "ascenso-requests" }` (unchanged; an old script answers this to every GET) |
| `<endpoint>?q=stock` | `{ "ok": true, "at": "<ISO time>", "stock": { "<code>": [<pieces in stock>, <lead days or null>] } }`; only codes whose stock cell holds a number |
| `<endpoint>?q=export` | the **export object** below, or `{ "ok": false, "error": "not_configured" }` before the tabs exist |
| `<endpoint>?q=image&id=<Drive file id>` | `{ "ok": true, "name", "mime", "size", "base64" }`, only for a file listed in `images` of the export |

POST is unchanged (order requests and contact messages).

## Export object (also the shape of the site's `/data/seed.json`, which fills an empty sheet)

```jsonc
{
  "ok": true, "version": 1, "at": "<ISO time>",
  "settings": {
    "testData": true,            // prices, discounts and stock are placeholders: site shows the test note, public build refused
    "minimumEur": 60,
    "fxMarkupPct": 0,            // added to amounts shown in currencies other than the euro
    "shippingEnabled": true, "shippingTest": true,
    "packagingGrams": 200, "defaultItemGrams": 100, "maxKg": 30
  },
  "products": [                  // fields of src/content.config.ts; slug = file name
    { "slug": "tappo-haurio", "family": "stoppers", "order": 180, "featured": true, "name": "…", "summary": "…",
      "material": "…", "use": "…", "temperature": { "min": -40, "max": 80 },   // or null
      "features": ["…"], "howto": ["…"], "related": ["slug"], "todo": ["…"] }
  ],
  "variants": [                  // columns of src/data/variants.csv; numbers as numbers, empty as null
    { "product": "tubo-lattice", "code": "010305", "group": "", "label": "", "inner_mm": 3, "outer_mm": 5, "…": null,
      "price_eur": 9.99, "weight_g": null }
  ],
  "tiers": [                     // quantity discounts, see the rule below
    { "product": "*", "code": "", "minQty": 10, "discountPct": 5, "priceEur": null }
  ],
  "shipping": {
    "services": ["economy", "standard", "express"],
    "eu": ["IT", "…"],
    "countries": [ { "country": "IT", "zone": "it" } ],
    "rates": [ { "zone": "it", "service": "standard", "daysMin": 5, "daysMax": 5, "upToKg": 3, "priceEur": 10.3 } ]
  },
  "images": [                    // empty in seed.json
    { "slug": "tappo-haurio", "kind": "photo", "draft": false, "id": "<Drive id>", "name": "…", "mime": "image/jpeg", "size": 123456,
      "updated": 1798300000000 }   // optional: when the Drive file last changed, in ms
  ],
  "pictures": [                  // seed.json only: files in src/assets/products, for the sheet's "copy the pictures" command
    { "slug": "tappo-haurio", "kind": "photo", "draft": true, "name": "tappo-haurio.photo.draft.jpg" }
  ]
}
```

Codes are strings and keep their leading zeros everywhere (`"010305"`).

## Quantity discount rule

For code `c` of product `p` at quantity `q`: take the most specific scope that has any tier rows (rows with `code == c`,
else rows with `product == p` and empty code, else rows with `product == "*"`). Within that scope take the row with the
largest `minQty <= q`. Unit price = that row's `priceEur` if set, else base price × (1 − `discountPct`/100), rounded to
cents. No matching row, or no base price: the base price. A product opts out of the default with one row
`minQty 1, discountPct 0`.

## Site files written by `scripts/sheet-pull.mjs`

- `src/data/variants.csv`: same header and `;` separator as today.
- `src/data/pricing.json`: `{ "test", "minimumEur", "fxMarkupPct", "tiers": [{ "product", "code", "minQty", "discountPct", "priceEur"? }] }`.
- `src/data/shipping.json`: today's structure (`zones.<zone>.<service> = { days: [min, max], steps: [[upToKg, priceEur]] }`), keeping `about`/`source`/`checked`.
- `src/content/products/<slug>.yaml`: today's fields.
- `src/assets/products/<slug>.<photo|illustration>[.draft].<ext>`: images listed in `images`.
- `src/data/sheet-images.json`: for each picture, the Drive file it came from (`id`, `size`, `updated`). A picture is
  downloaded again when its file is missing, its size differs, or its `id` or `updated` differ from this record: that
  is how a picture swapped in Drive under the same name reaches the site. Written only when the export sends `updated`.

## Second part: the rest of the site (all sections optional)

Version stays 1. Each section below may be missing from an export (an older script) or from a seed: the pull then leaves
the matching files alone. `seed.json` carries all of them.

```jsonc
{
  "site": {                      // company details -> same keys of src/data/site.json (other keys of that file are kept)
    "name": "…", "shortName": "…", "legalName": "…", "founded": 1944, "street": "…", "zip": "", "city": "…",
    "country": "IT", "phone": "…", "phoneIntl": "…", "fax": "…", "email": "…", "website": "…", "vat": "…", "rea": "…",
    "imagesDefault": "photo",    // -> images.default: "photo" | "illustration"
    "currencies": ["EUR", "GBP"] // -> currency.available, EUR always first; a default that is no longer offered falls back to EUR
  },
  "ui": {                        // interface and page text -> src/i18n/ui/<locale>.json; flat keys, dots = nesting
    "it": { "nav.products": "Prodotti", "terms.p1": "…" }, "en": { }, "fr": { }, "de": { }, "es": { }, "ko": { }
  },
  "translations": {              // keyed by the Italian text -> src/i18n/catalog/<locale>.json and src/i18n/guide/<locale>.json
    "catalog": { "en": { "Tubo Lattice": "Latex tubing" }, "fr": { }, "de": { }, "es": { }, "ko": { } },
    "guide":   { "en": { "Acetaldeide": "Acetaldehyde" }, "fr": { }, "de": { }, "es": { }, "ko": { } }
  },
  "guide": [                     // -> src/data/elastomer-guide.csv, same columns
    { "fluid": "Acetaldeide", "anas": "C", "neoprene": "C-X", "grey": "A", "silikone": "A-B", "viton": "X" }
  ],
  "materials": {                 // -> src/data/materials.json, same structure
    "materials": ["…"], "mechanical": [ { "label": "…", "values": ["…"], "translate": true } ], "resistance": [ ]
  },
  "testimonials": [              // -> src/data/testimonials.json
    { "quote": { "it": "…", "en": "…" }, "author": "…", "role": { "it": "…" } }
  ],
  "imagesManaged": true          // true once the sheet names pictures: a product picture (slug + kind) that the export
                                 // does not list is then removed from the build
}
```

Rules for text:

- A `ui` text keeps the `{placeholders}` of its Italian text; an export that loses one is refused.
- Brand names stay as written in Italian: ANAS/107®, Silikone HW/55®, Viton®, Haurio, Guko, Sil-Food.
- An empty translation is left out of the file, so the site falls back to English, then Italian.
- `ui.it` must contain every key the site has today (a missing key would show the key name on the page): the pull
  refuses an export whose Italian text lacks keys that `src/i18n/ui/it.json` has.
