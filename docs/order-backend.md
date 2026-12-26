# Order requests: Google Sheet + Apps Script

The site has no server. The order request and contact forms post to a small Google Apps Script that lives inside a
Google Sheet in the company's Google account. For each request the script:

1. adds a row to the tab **Richieste** and one row per item to **Righe**;
2. emails the office an organised summary (customer details, table of quantities, codes and notes), with the customer
   as reply-to, so answering the email answers the customer;
3. sends the customer a short confirmation in the language of the page they used.

This was tested on a local stand-in for Google's services, not on Google itself: follow the test in step 6.

## Setup (about 10 minutes)

1. In the Google account that should own the orders (ideally the one behind `commerciale@ascenso.it`), create a
   Google Sheet named for example "Ascenso richieste sito".
2. Extensions > Apps Script. Delete the sample code, paste the whole of `apps-script/Code.gs`, save.
3. If requests should go to an address other than `commerciale@ascenso.it`: Project Settings (gear) > Script
   properties > add `ORDER_EMAIL` with the address.
4. Choose the function `testEmail` in the toolbar and press Run. Google asks for permission (to edit this
   spreadsheet and send email as you): accept. A sample request email should arrive.
5. Deploy > New deployment > type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the
   web app URL (it ends in `/exec`).
6. Give the URL to the site, either as the repository variable `PUBLIC_ORDER_ENDPOINT` (Settings > Secrets and
   variables > Actions > Variables) or in `src/data/site.json` under `orders.endpoint`, then deploy the site.
   Open the site, add an item, send a request with your own email: check the sheet, the office email and the copy.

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

## Limits and notes

- Google's daily email quota: 100 recipients per day on a free Google account, 1,500 on Google Workspace. Each
  request uses two (office and customer). Set `SEND_CUSTOMER_COPY: false` in `CONFIG` to halve that.
- Amounts are not recalculated by the script: the site does not charge anything, and the office confirms prices by email.
- Request numbers look like `A-20261224-0007` (orders) and `C-…` (contact messages).
- Customer data now sits in a Google Sheet and in Gmail: say so in the privacy page (the draft does) and keep the
  sheet shared only with people who handle orders.
- Sources: https://developers.google.com/apps-script/guides/web and https://developers.google.com/apps-script/guides/services/quotas
