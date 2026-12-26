# The office sheet: prices, discounts, stock, shipping and publishing from Google Sheets

The Google Sheet that receives order requests can also be where the office edits the catalogue. One script,
`apps-script/Code.gs`, does both. The site stays static: a publish rebuilds it from the sheet.

**Status: built and tested on a stand-in for Google's services only (26 Dec 2026).** Nothing in this document has
run on Google yet. Treat the first run of each step as a test. Until `Code.gs` is updated in the sheet, the site
behaves as before: the build keeps using the files in this repository and no stock is shown.

## What the office gets

Tabs, all in Italian, each column explained in a note on its header:

| Tab | For |
|---|---|
| `Inizio` | Short instructions and status: last publish, codes to reorder, requests waiting |
| `Prodotti` | Product text (Italian), family, order, related products, picture names |
| `Codici` | One row per code: sizes, price, weight, `Giacenza` (stock), `Giorni di riordino`, `Scorta minima` |
| `Sconti` | Quantity discounts: for all products, one product or one code |
| `Spedizioni`, `Paesi` | Shipping rates by zone, speed and weight; which country is in which zone |
| `Impostazioni` | Test data yes/no, minimum order, currency markup, shipping settings, images folder |
| `Richieste`, `Righe` | Incoming requests and their lines, now with a `Stato` column |
| `Movimenti` | Log of every stock change |

Actions, from the `Ascenso` menu, the side panel (`Ascenso > Apri il pannello`) or the phone panel:

- **Pubblica sul sito**: checks the data, then starts the site build. The site changes a few minutes later.
  A problem in the data stops the publish and is listed with its tab and row.
- **Aggiorna giacenza**: find a code, then load, unload or set the count.
- **Richieste da confermare**: setting a request to `Confermata` takes its quantities out of stock, once;
  `Annullata` afterwards puts them back. An incoming request never changes stock, because anyone can send one.
- **Restock email**: every morning the script lists the codes at or below their minimum, and those that recent
  confirmed orders would exhaust before a reorder arrives. A code is not repeated within 7 days unless its stock changed.

The sheet itself stays private. The site reads only what it shows: `?q=stock` gives codes, pieces and lead days.

### On a phone

The Google Sheets phone app has no custom menus or side panels. Typing a stock number or choosing `Confermata` there
works as on a computer; for the rest there is the phone panel, a page served by the same script through a second
deployment that asks for a Google sign-in and opens only for the sheet's owner and the editors added by name.

## Install or update (Ben)

1. Open the sheet > Extensions > Apps Script. Replace the code with the whole of `apps-script/Code.gs`, save.
2. Run `configura` from the editor and accept the permissions (Sheets, send mail, Gmail, external requests, Drive,
   triggers, side panel, your email address). Gmail is asked for because of the optional company sender address,
   see [order-backend.md](order-backend.md). Do this **before** step 4: the new code expects the new columns.
3. Project Settings > Script properties: add `GITHUB_TOKEN`, a fine-grained token limited to this repository with
   Actions read and write. It is what lets "Pubblica" start the build. Anyone who can edit the sheet can open the
   script and read it, so keep it that narrow. Optional: `GITHUB_REPO`, `GITHUB_WORKFLOW`, `SITE_URL`,
   `SENDER_EMAIL`.
4. Deploy > Manage deployments > pencil > Version: New version > Deploy. The public URL stays the same.
5. Once the site has been deployed with `/data/seed.json` (any deploy from this version on), reload the sheet and use
   `Ascenso > Manutenzione > Importa i dati dal sito`. It fills the tabs with the site's current data.
6. `Manutenzione > Copia le immagini del sito in Drive` copies the product pictures the site has today (read from
   this public repository) into a Drive folder and writes their names in the `Foto` and `Disegno` columns. With
   "Cartella immagini" empty it creates the folder "Immagini sito Ascenso" next to the sheet. It skips files already
   there, so if it stops for time (about 70 files), run it again. From then on a picture is changed in Drive: put the
   new file in the folder, type its name in the product's `Foto` or `Disegno` cell, publish. A file with `draft` in
   its name shows the "draft" badge.
7. For a demo, `Manutenzione > Riempi i codici senza giacenza con giacenze di PROVA` gives every code without a stock
   figure an invented one, with a minimum of 5 and 10 days to reorder (only while "Dati di prova" is Sì).

**Phone panel**

1. Deploy > New deployment > Web app. Execute as: **User accessing the web app**. Who has access: **Anyone with
   Google account**. Copy the URL.
2. Share the sheet with the person by name, as editor (access by link or by group is refused).
3. On the phone open `<that URL>?q=panel`, sign in, accept the permissions.
4. iPhone: Safari > Share > Add to Home Screen. Android: Chrome menu > Add to Home screen.

After any later change to the script, both deployments need a new version.

**To test on Google first:** the panel URL from a plain Gmail account and from a Workspace account; an account that
is not an editor (must be refused); the public URL with `?q=panel` in a private window (must show the refusal text);
one publish; one confirm and cancel; the restock email; a picture from the Drive folder.

## How the site uses it

- `scripts/sheet-pull.mjs` (`npm run sheet:pull`) asks the web app for `?q=export` and writes `src/data/variants.csv`,
  `pricing.json`, `shipping.json`, the product YAML files and the pictures. Both deploy workflows run it before the
  build. It does nothing while the sheet is not set up, and stops the build when the sheet's data is wrong, so a
  failed publish is visible in the sheet instead of old data going online quietly.
- The reverse is `/data/seed.json`, built with the site, which "Importa i dati dal sito" reads.
- The shapes are fixed in [sheet-contract.md](sheet-contract.md).
- **Once the office uses the sheet, edit there, not in the repository files**: each build replaces them with the
  sheet's data. The workflows do not commit the result. Run `npm run sheet:pull` and commit now and then to keep the
  repository's copy current.
- Quantity discounts: `src/lib/pricing.ts` (rule in the contract). Live stock: `src/scripts/stock.ts`.

## Limits to know

- Stock on the site can be about a minute old.
- The forecast reads too optimistic for the first 90 days, while there is little order history.
- The pull refuses a sheet that removes more than a quarter of the products or codes compared with the repository's
  copy (a half-filled sheet looks like that). After real removals, pull and commit, or run it with `--allow-shrink`.
- A picture taken out of the sheet stays on the site until its file is deleted from the repository.
- Changed Italian text falls back to English, then Italian, in the other languages until the translation files are
  updated (`npm run i18n:check`).
- The confirmation of a contact message now repeats the visitor's own text to the address they typed. Someone could
  use the form to send text to a stranger from the office address; only the spam checks and Google's daily mail limit
  stand in the way. Set `SEND_CUSTOMER_COPY: false` in `CONFIG` if that becomes a problem.
- Moving to another Google account: repeat the install there, import from the site, set the new URL in
  `PUBLIC_ORDER_ENDPOINT` and rebuild.
