# Order requests: Google Sheet + Apps Script

The site has no server. The order request and contact forms post to a small Google Apps Script that lives inside a
Google Sheet in the company's Google account. For each request the script:

1. adds a row to the tab **Richieste** and one row per item to **Righe**;
2. emails the office an organised summary (customer details, table of quantities, codes and notes), with the customer
   as reply-to, so answering the email answers the customer;
3. sends the customer a short confirmation in the language of the page they used.

The first version of the script is deployed on Google: an order and a contact message sent from the live site filled
the sheet and were confirmed by email (26 Dec 2026). After any change to the script or its URL, repeat the test in step 7.

`Code.gs` has since grown into the office's tool for prices, stock and publishing. That version has not run on Google
yet; installing it over this one is described in [sheet-backend.md](sheet-backend.md). The steps below still set up
a new sheet from nothing, with one addition: run `configura` (not only `testEmail`) in step 4.

## Setup (about 10 minutes)

1. In the Google account that should own the orders (ideally the one behind `commerciale@ascenso.it`), create a
   Google Sheet named for example "Ascenso richieste sito".
2. Extensions > Apps Script. Delete the sample code, paste the whole of `apps-script/Code.gs`, save.
3. If requests should go to an address other than `commerciale@ascenso.it`: Project Settings (gear) > Script
   properties > add `ORDER_EMAIL` with the address.
4. Choose the function `testEmail` in the toolbar and press Run. Google asks for permission (to edit this
   spreadsheet and send email as you): accept. A sample request email should arrive.
5. Deploy > New deployment > type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the
   web app URL (it ends in `/exec`). The current one, public by nature:

   ```
   https://script.google.com/macros/s/AKfycbzWBIO-xVy_B89yoUtY41mB0cAYr5LHvTbwe8v_W4EmfdfGBcKSZwjjUfiAZKof8yih2w/exec
   ```

   Opening it in a browser should show `{"ok":true,"service":"ascenso-requests"}`.
6. Give the URL to the site, either as the repository variable `PUBLIC_ORDER_ENDPOINT` (Settings > Secrets and
   variables > Actions > Variables) or in `src/data/site.json` under `orders.endpoint`.
   **Then rebuild the site**: the URL is written into the pages at build time, so saving the variable changes nothing
   by itself. Actions > Deploy to GitHub Pages > Run workflow, or `gh workflow run deploy-pages.yml`.
7. When the deploy has finished, reload the order page, add an item and send a request with your own email: check the
   sheet, the office email and the copy. The office email goes to `commerciale@ascenso.it` unless step 3 changed it.

**"Send the request" does nothing?** If the order page says "Automatic sending is not active yet", that build has no
URL: the button tries to open the visitor's mail program instead, and nothing visible happens when none is set up.
Run the deploy in step 6 and reload the page.

To change the script later: edit, then Deploy > Manage deployments > pencil > Version: New version > Deploy.
That keeps the same URL. ("New deployment" would create a different URL.)

## What the script checks

- A hidden field that people never see must be empty, and the form must have been open for at least 3 seconds.
- Name, a plausible email and the privacy tick are required; an order needs at least one item.
- One request per email address every 30 seconds.
- Text lengths are capped; text that looks like a spreadsheet formula is stored as plain text; everything is escaped in the email.
- The request is saved to the sheet before any email is sent, so a mail problem never loses an order.

The address is public (it has to be, the browser calls it), so some junk can still arrive. If it becomes a nuisance,
add Cloudflare Turnstile to the forms and verify its token in `doPost`.

## Sending from a company address (mail stays at Aruba)

By default the emails leave from the Google account that owns the script, shown as "Ascenso Articoli Tecnici", with
replies going to the office address. To make them leave from, say, `commerciale@ascenso.it` without moving the
company's mail away from its provider:

1. Use a Google account kept for the office (a free one is enough), owner of the sheet and the script.
2. In that account's Gmail: Settings > Accounts > "Send mail as" > Add another email address. Enter the company
   address, then the provider's outgoing (SMTP) server and that mailbox's user name and password. For Aruba take the
   server name and port from Aruba's help pages (believed to be `smtps.aruba.it`, port 465; not checked). Confirm
   with the code Gmail sends to that mailbox.
3. In the script: Project Settings > Script properties > add `SENDER_EMAIL` with the same address.
4. Run `testEmail` from the editor and accept the new permission, then Deploy > Manage deployments > New version.

The mail then really leaves through the provider's server, so no DNS record changes and the domain's SPF already
covers it. Incoming mail is untouched.

- **Permission.** Sending from another address needs Google's Gmail service, which asks for full access to that
  account's Gmail (read, write, send, delete), not only "send email as you". Every person who opens the phone panel
  is asked for the same on their own account. This is why the account should be the office's, not a personal one.
- **Never loses a message.** If `SENDER_EMAIL` is not one of the account's "Send mail as" addresses, or Gmail refuses,
  the message leaves from the Google account as before and the reason is in the script's log (Executions).
- The restock email and messages started from the phone panel by another person leave from that person's account
  unless they have the same "Send mail as" address.
- Not tried on Google yet (26 Dec 2026): in particular that Gmail routes a script's message through the provider's
  server. Check the headers of the first test message.

## Limits and notes

- Google's daily email quota: 100 recipients per day on a free Google account, 1,500 on Google Workspace. Each
  request uses two (office and customer). Set `SEND_CUSTOMER_COPY: false` in `CONFIG` to halve that.
- Amounts are not recalculated by the script: the site does not charge anything, and the office confirms prices by email.
- Request numbers look like `A-20261224-0007` (orders) and `C-…` (contact messages).
- Customer data now sits in a Google Sheet and in Gmail: say so in the privacy page (the draft does) and keep the
  sheet shared only with people who handle orders.
- Sources: https://developers.google.com/apps-script/guides/web and https://developers.google.com/apps-script/guides/services/quotas
