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
    { "slug": "tappo-haurio", "kind": "photo", "draft": false, "id": "<Drive id>", "name": "…", "mime": "image/jpeg", "size": 123456 }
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
