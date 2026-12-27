# Office sheet: tests still to run on Google

What has not yet been tried on the real sheet, with the steps and the result to expect. Tick a line in README.md
("What has been tested") only after running it. Background: [sheet-backend.md](sheet-backend.md).

Before starting: paste the current `apps-script/Code.gs`, run `configura`, publish a new version on both deployments.
Leave "Dati di prova" on Sì while testing.

| # | Test | Steps | Expected |
|---|---|---|---|
| 1 | Stock on the site | Open a product page and add a code to the request with a quantity above its stock | The page shows "N in stock"; the order page says how many days the rest takes (`Giorni di riordino`) |
| 2 | Order and contact with the current script | Send an order request and a contact message from the live site | Rows in `Richieste` and `Righe`; office email; the customer's confirmation in their language, the contact one repeating their message |
| 3 | Confirm and cancel a request | `Ascenso > Richieste da confermare`, confirm the request of test 2, then set its `Stato` to `Annullata` | `Giacenza` of each code goes down once, then back; two entries in `Movimenti` |
| 4 | Restock email | In `Codici` set a `Giacenza` below its `Scorta minima`, then `Ascenso > Controlla le scorte adesso` | An email to the office address listing that code; `Inizio` shows the count; a second run within a week sends nothing for it |
| 5 | Swap a picture | In the Drive folder rename one picture (add "vecchia"), upload another file under the original name, open the panel | `Modifiche da pubblicare: sì`; after publishing, the site shows the new picture and `src/data/sheet-images.json` has a new commit |
| 6 | Remove a picture | With `Immagini solo dal foglio` on Sì, empty one `Foto` cell, publish | That product shows the other picture or the family icon; the file is removed from `src/assets/products/` by the bot commit |
| 7 | Empty picture | Upload a 0-byte file, type its name in a `Disegno` cell, `Ascenso > Controlla i dati` | A message naming the file as empty; `Pubblica sul sito` refuses. Put the cell back afterwards |
| 8 | Price, discount, shipping | Change one `Prezzo (EUR)`, add a row in `Sconti` for one product, change one price in `Spedizioni`, publish | Product page, order total and shipping estimate show the new figures |
| 9 | Currency markup and rates | Set `Maggiorazione cambio (%)` to 3, `Manutenzione > Aggiorna i cambi`, publish | `Cambi` shows both rates with today's date; the price note on the site mentions the markup |
| 10 | Text and translation | Change one Italian cell in `Testi` and one product description, publish | The five other languages change on the site; `Traduzioni` has a new row marked `Automatica`, the old one `Non usata` and gone from `src/i18n/catalog/` |
| 11 | Company details | Change the fax in `Azienda`, publish | Footer and contact page show it |
| 12 | Automatic publishing | Set `Pubblicazione automatica` to Sì, change a cell, wait for the next morning | `Com'è andata la pubblicazione?` reports a publish made at night; a "Sheet data" commit on `main` |
| 13 | Automatic publishing with an error | With it still on, type a letter in a price cell, wait for the next morning | No publish; one email to the office listing the problem. Fix the cell and set the setting back to No |
| 14 | Company sender address | Follow "Sending from a company address" in [order-backend.md](order-backend.md), then repeat test 2 | The emails arrive from the company address |
| 15 | Panel in Safari | iPhone with one Google account signed in: open the panel address, Share > Add to Home Screen | The panel opens from the icon and its buttons work |
| 16 | Sign-in check | Open the panel address with a Google account that does not edit the sheet | A refusal in plain text, no data |
| 17 | A build that fails | Not something to provoke: when it happens, `Com'è andata la pubblicazione?` | It says the publish failed and the site stayed as it was |

The nightly check runs on a time trigger and cannot be started by hand, which is why tests 12 and 13 wait for the morning.

Not covered here: the Cloudflare deployment ([hosting.md](hosting.md)).
