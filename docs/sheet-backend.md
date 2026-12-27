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
| `Azienda` | Company name, address, phone, VAT number; which currencies the site offers; which picture kind shows first |
| `Testi` | Every interface and page text in the six languages, grouped by page (company, dealers, terms, privacy …) |
| `Traduzioni` | Translations of product and guide text, each marked `Automatica`, `Rivista` or `Non usata` |
| `Guida elastomeri`, `Materiali`, `Testimonianze` | The chemical resistance table, the material property tables, customer quotes |
| `Cambi` | For information: the European Central Bank rate of each currency, with and without the markup, refreshed daily |

Actions, from the `Ascenso` menu, the side panel (`Ascenso > Apri il pannello`) or the phone panel:

- **Pubblica sul sito**: checks the data, then starts the site build. The site changes a few minutes later.
  A problem in the data stops the publish and is listed with its tab and row.
- **Aggiorna giacenza**: find a code, then load, unload or set the count.
- **Richieste da confermare**: setting a request to `Confermata` takes its quantities out of stock, once;
  `Annullata` afterwards puts them back. An incoming request never changes stock, because anyone can send one.
- **Restock email**: every morning the script lists the codes at or below their minimum, and those that recent
  confirmed orders would exhaust before a reorder arrives. A code is not repeated within 7 days unless its stock changed.

- **Translations are automatic.** Before each publish, every night, and from "Traduci i testi nuovi", Italian text
  that is new or changed is machine-translated into the other five languages (Google's translator, built into Apps
  Script). A translation someone has typed is never overwritten in `Traduzioni`; in `Testi` a changed Italian text is
  translated again, legal pages included, and the row is flagged. Placeholders like `{year}` and the brand names must
  come back unchanged, or the result is discarded and reported. A failed translation never stops a publish: the site
  shows English, then Italian. A row marked `Non usata` (its Italian text is no longer on the site) stays in the
  sheet but is left out of the site's files; if the same Italian text comes back, its translations are used again.
- **Automatic publishing**, off by default (`Impostazioni > Pubblicazione automatica`): at night the sheet publishes by
  itself when something changed and the checks pass; if they fail it emails the office the problems instead.
- **The repository follows the sheet.** After each publish the deploy commits the sheet's data back to `main` (author
  `github-actions[bot]`, message `Sheet data … [skip ci]`), so the files here are a current copy and their history is
  the undo log. Pull before working on the repository.

The sheet itself stays private. The site reads only what it shows: `?q=stock` gives codes, pieces and lead days.

### What a cell becomes on the site

The same pictures are in the office's Italian guide. The numbers pair a cell of the sheet with the place where it
shows on the site. The site side is the review site on 27 Dec 2026, with test prices and test stock; the sheet side is
a drawing of the sheet's rows, not a screenshot.

A row of `Prodotti` and the top of that product's page:

![A row of the Prodotti tab above the Tubo ANAS/107 page: name, short description, material, features and picture carry the same numbers in both](guide/foglio-sito-prodotto.png)

Rows of `Codici` and `Sconti` and the size table of the same page. Stock reaches the site by itself within about a
minute; the rest after `Pubblica sul sito`:

![Rows of the Codici and Sconti tabs above the size table of the page: code, diameters, price, stock and quantity discounts carry the same numbers in both](guide/foglio-sito-codici.png)

One price, before the change, after typing it in the sheet, and after publishing (12,50 is a made-up example):

![The price of code 040610 on the site stays 9,99 after 12,50 is typed in the sheet and becomes 12,50 after Pubblica sul sito](guide/prezzo-prima-dopo.png)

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
5. Reload the sheet (the browser tab), then use `Ascenso > Manutenzione > Importa i dati dal sito`. It fills the tabs
   with the site's current data. There is no file to find or upload: the script reads
   <https://ascenso-it.github.io/data/seed.json>, a page the site build makes from the data files (it is not in the
   repository or in Drive). It only has to answer, which it does after any deploy from this version on.
6. `Manutenzione > Copia le immagini del sito in Drive` copies the product pictures the site has today (read from
   this public repository) into a Drive folder and writes their names in the `Foto` and `Disegno` columns. With
   "Cartella immagini" empty it creates the folder "Immagini sito Ascenso" next to the sheet. It skips files already
   there, so if it stops for time (about 70 files), run it again. From then on a picture is changed in Drive: put the
   new file in the folder, type its name in the product's `Foto` or `Disegno` cell, publish. A file with `draft` in
   its name shows the "draft" badge. When the copy finishes without errors it sets `Immagini solo dal foglio` to Sì:
   from then on the site shows only the pictures named in the sheet, and emptying a cell removes that picture.
   While it is No, pictures named in the sheet replace the site's and the others stay.

   **Swapping a picture.** The name in the `Foto` / `Disegno` cell is the tag, so the cell does not need to change.
   Put the new file in the folder under the same name, in any of these ways, then publish:
   - rename the old file (for example `tappo-haurio.photo vecchia.jpg`) or move it to a subfolder, then upload the new
     one with the original name;
   - upload the new one and choose "Replace existing file" when Drive asks, or use "Manage versions > Upload new
     version" on the old one (Drive then keeps the old version itself);
   - leave both in the folder under the same name: the one changed most recently is used.

   The sheet notices the swap from the Drive file's identity, size and time of last change: `Inizio` and the panel
   show changes to publish, and automatic publishing, when on, picks it up at night. If Drive names the upload
   `… (1).jpg` because "Keep both files" was chosen, that file is not the tagged one: rename it.
7. For a demo, `Manutenzione > Riempi i codici senza giacenza con giacenze di PROVA` gives every code without a stock
   figure an invented one, with a minimum of 5 and 10 days to reorder (only while "Dati di prova" is Sì).

**Phone panel**

1. Deploy > New deployment > Web app. Execute as: **User accessing the web app**. Who has access: **Anyone with
   Google account**. Copy the URL.
   ```
   https://script.google.com/macros/s/AKfycbwyN0RbNqHEbLItk4SjTR2Qno48_dpI90DEelLXnvbw_Kfio3LCM3z4-GDkD5ZU-rQ/exec
   ```
2. Share the sheet with the person by name, as editor (access by link or by group is refused).
3. On the phone open `<that URL>?q=panel`, sign in, accept the permissions.
   ```
   https://script.google.com/macros/s/AKfycbwyN0RbNqHEbLItk4SjTR2Qno48_dpI90DEelLXnvbw_Kfio3LCM3z4-GDkD5ZU-rQ/exec?q=panel
   ```
4. Put it on the Home Screen. iPhone, Safari: Share > Add to Home Screen. iPhone, Chrome: the share icon next to the
   address > scroll down > Add to Home Screen (not in the "…" menu). Android: Chrome menu > Add to Home screen.

**"Impossibile aprire il file in questo momento" / "Sorry, unable to open the file at this time"** (a Google Drive
error page in place of the panel): that browser is signed in to more than one Google account, and Apps Script web
apps then open with the wrong one, even when the right one is also signed in. It is a long-standing limit of Google's,
not of the sheet's sharing. In that browser sign out of every Google account (accounts.google.com > Sign out of all
accounts), sign in with the one that edits the sheet only, and open the address again. A private tab with that one
account shows the same thing quickly. A phone with a single Google account, which is the usual case, does not meet it.

After any later change to the script, both deployments need a new version.

**Updating a sheet set up with an earlier version** (for the tabs added later): deploy the site first, paste the new
`Code.gs`, run `configura`, publish a new version on both deployments, then `Ascenso > Manutenzione > Importa i dati
dal sito` and answer **No**: that fills only the tabs that are still empty and leaves the others alone. The same
import, answered No, adds the `Testi` rows for interface texts added later in the site's code; until then a publish
stops with a message naming the missing keys.

**To test on Google first:** the panel URL from a plain Gmail account and from a Workspace account; an account that
is not an editor (must be refused); the public URL with `?q=panel` in a private window (must show the refusal text);
one publish; one confirm and cancel; the restock email; a picture from the Drive folder. The full list, with the steps
and the result to expect for each, is in [sheet-tests.md](sheet-tests.md).

## How the site uses it

- `scripts/sheet-pull.mjs` (`npm run sheet:pull`) asks the web app for `?q=export` and writes `src/data/variants.csv`,
  `pricing.json`, `shipping.json`, the product YAML files and the pictures. Both deploy workflows run it before the
  build. It does nothing while the sheet is not set up, and stops the build when the sheet's data is wrong, so a
  failed publish is visible in the sheet instead of old data going online quietly.
- The reverse is `/data/seed.json`, built with the site, which "Importa i dati dal sito" reads.
- The shapes are fixed in [sheet-contract.md](sheet-contract.md).
- **Once the office uses the sheet, edit there, not in the repository files**: each build replaces them with the
  sheet's data, and the Pages deploy commits that data back. This now covers the interface text
  (`src/i18n/ui/*.json`), the translation files, `site.json`'s company details, the elastomer guide, the material
  tables and the customer quotes. A new interface text added in code must also reach the sheet (see "Updating" above).
- Quantity discounts: `src/lib/pricing.ts` (rule in the contract). Live stock: `src/scripts/stock.ts`.

## Limits to know

- Stock on the site can be about a minute old.
- The forecast reads too optimistic for the first 90 days, while there is little order history.
- The pull refuses a sheet that removes more than a quarter of the products, codes, interface texts or guide rows
  compared with the repository's copy (a half-filled sheet looks like that). For a real removal of that size run it
  by hand with `--allow-shrink` and commit.
- Machine translations go online without a person reading them. `Traduzioni > Stato` shows which ones are still
  `Automatica`. Ground rule 3 asks for unverified translations to be visibly draft: the draft banner covers the review
  site, and this needs a decision before the public launch.
- The number of sections on a page is fixed by its template: the texts can be changed, not added or removed.
- Drive does keep a checksum of each file, but the simple Drive service of Apps Script does not give it, and the
  advanced one would be a further thing to switch on at install. Identity, size and time of last change find the same
  swaps; the cost is that renaming a file and renaming it back counts as a change, and that publish downloads it again
  to find the same picture.
- The first picture copy on Google (26 Dec 2026) left 2 of 70 files empty in Drive, and the publish then failed on
  GitHub. The script now bins an empty copy and reports it as not copied, the next run copies it again, and
  "Controlla i dati" and "Pubblica" stop on an empty picture with a message in the sheet.
- A publish whose build fails on GitHub still counts as published for the automatic publishing, which does not try
  again until something else changes. "Com'è andata la pubblicazione?" shows the failure.
- Exchange rates on the site are those of the last publish; `Cambi` shows today's.
- The confirmation of a contact message now repeats the visitor's own text to the address they typed. Someone could
  use the form to send text to a stranger from the office address; only the spam checks and Google's daily mail limit
  stand in the way. Set `SEND_CUSTOMER_COPY: false` in `CONFIG` if that becomes a problem.
- Moving to another Google account: repeat the install there, import from the site, set the new URL in
  `PUBLIC_ORDER_ENDPOINT` and rebuild.
