# Shipping estimate

The order page shows an indicative shipping cost and delivery time before the customer sends the request. It is an
estimate for the customer and a note for the office; nothing is charged, and the office confirms the real cost and date
in its reply.

## What the visitor sees

1. A list of destination countries (named in the page language) plus "Other country".
2. For that destination, the delivery speeds on offer, each with working days from dispatch and a cost in the visitor's
   currency.
3. The estimated parcel weight, the total with shipping (when every item has a price) and, outside the EU, a line
   saying import duties and taxes at destination are not included.

"Other country", or a request heavier than the last price step, shows "we will quote shipping in our reply" instead of a
figure. The chosen country, speed, days, cost and weight go to the sheet (five columns at the end of "Richieste") and
into the office email.

## How it is worked out

```
parcel weight = sum of (quantity x weight_g of the item) + packagingGrams
cost          = the first price step whose "up to kg" is at least that weight
```

- `weight_g` is a column of `src/data/variants.csv`: grams per piece, or per metre for tubing sold by length.
  **It is empty for every item today**, so `defaultItemGrams` (100 g) is used instead. Until real weights are entered
  the estimate only demonstrates the mechanism.
- Size is ignored. Couriers charge bulky parcels by volume (DHL Express: length x width x height in cm / 5000), which
  matters for coils of tubing. Either add a margin to the weights or keep the estimate labelled indicative.

## The data file: `src/data/shipping.json`

| Field | Meaning |
|---|---|
| `enabled` | `false` removes the estimate from the order page. |
| `test` | `true` shows the "test figures" notice and stops the public build (`PUBLIC_INDEXABLE=true`). |
| `source`, `checked` | Where the figures came from and when. For people, not used by the site. |
| `packagingGrams`, `defaultItemGrams`, `maxKg` | Box and padding; weight assumed for an item without `weight_g`; heaviest parcel that gets a figure. |
| `services` | The speeds, in display order: `economy`, `standard`, `express` (their names are in `src/i18n/ui/*.json` under `ship`). |
| `countries` | ISO country code -> zone name. Only these countries appear in the list. |
| `eu` | Countries with no duties note. |
| `zones` | Per zone and speed: `days` as `[shortest, longest]` working days and `steps` as `[up to kg, price in EUR]`. |

To add a country, add its code under `countries` with an existing zone, or create a zone for it. The build checks the
file and stops with a message that names the line if something does not fit.

## Where the current figures come from

They are **public list prices, read on 25 December 2026 through a tool that summarises documents, and not yet checked
against the originals**. They are not Ascenso's rates.

| Zone | Speed | Source | Notes |
|---|---|---|---|
| Italy | Standard, Express | Poste Delivery Standard and Poste Delivery Express, prices on poste.it | Express includes VAT; Standard is given as 5 days in 90% of cases. |
| All other countries | Economy | Poste Delivery International Standard, "Tariffe 2025" (May 2025) | Up to 20 kg. Times 10-15 working days in the EU, 10-25 elsewhere, customs excluded. VAT status not stated. |
| All other countries | Express | DHL Express Service and Rate Guide Italy 2026, Express Worldwide | **Excludes VAT and the fuel surcharge**, which a third-party page put near 40% in late December 2026. The table heading was ambiguous between documents and goods. The 1-3 days come from DHL's Express Easy page ("24-72 hours"), not from a per-country table. DHL has announced 2027 prices. |

Links:

- https://www.poste.it/pacchi/poste-delivery-standard and https://www.poste.it/pacchi/poste-delivery-express
- https://www.poste.it/pacchi/poste-delivery-international-standard
- https://www.dhl.com/content/dam/dhl/local/it/dhl-express/documents/pdf/it-dhl-service-and-rate-guide-italy-2026-it.pdf
- https://www.dhl.com/it-it/home/express/privati/express-easy.html

Only the ten countries whose zone could be read with confidence are listed: Italy, Germany, France, Spain, United
Kingdom, Switzerland, United States, Japan, Singapore, South Korea. Austria, Benelux and the rest of the EU fall under
"Other country" until their zones are entered.

## What to ask Paola

1. Which courier(s) Ascenso uses in Italy and abroad, and the contract rates by destination and weight.
2. Which speeds to offer, and how many working days pass between an order and dispatch.
3. The weight of each item (per piece, or per metre for tubing) and of the usual box.
4. Whether foreign customers are quoted "delivered, duties unpaid" (they pay import VAT and any duty on arrival) or
   with everything included.
5. Which countries to list.

## Duties and taxes abroad (background, to confirm with the customs broker)

The site only says that these are not included. For reference, figures found on official pages on 25 December 2026:

- United Kingdom: import VAT 20%; customs duty can apply above GBP 135 (gov.uk). For low-value consignments the seller
  may have to account for the VAT, so the B2B rule needs checking.
- Switzerland: import VAT 8.1% (Federal Office for Customs and Border Security); Swiss Post adds a clearance fee.
- United States: the USD 800 duty-free threshold is suspended (Federal Register, June 2026), so duty is due on
  low-value parcels too. Check the current rate before quoting one.
- Japan: 10% consumption tax plus any duty, waived at a customs value of JPY 10,000 or less (Japan Customs).
- Singapore: GST 9% (IRAS).
- South Korea: 10% VAT on the customs value plus any duty (trade.gov country guide).

## Going live

1. Enter the courier's rates in `zones`, the countries in `countries`, and the weights in `variants.csv`.
2. Check `packagingGrams`, `defaultItemGrams` and `maxKg`.
3. Fill in `source` and `checked`, set `test` to `false`.
4. `npm run build` and try a few requests on the order page.
