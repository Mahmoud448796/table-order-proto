# table-order-proto — prototype

QR table ordering for a restaurant. Prototype only, no real venue data.

- Customer: `/t/<table>` (e.g. `/t/7`) — menu, cart, confirm. No app, no login.
- Cashier: `/cashier` — staff PIN, orders with sound, approve, bill, mark paid.
- Kitchen: `/kitchen` — approved orders, «جاهز» when a dish is done.
- Bill: `/print/<order id>` — 80mm receipt, browser print.

Staff PIN: `1234` by default, set with the `CASHIER_PIN` environment variable.

## What is real
- Order goes to the cashier over SSE in a few ms, beep repeats every 4s until approved.
- «خلص» removes an item from every open customer page instantly and refuses it at confirm time.
- Approve → kitchen queue → «جاهز» → customer sees it. «الفاتورة» prints. «تم الدفع» closes the order.
- Session cookie (HMAC signed, HttpOnly, Secure over https), 12h, 6 wrong PINs per IP per minute.

## What is faked
- One shared staff PIN, no accounts per person or per venue.
- No payment. «الدفع كاش» is a label; «تم الدفع» just marks the order.
- Printing uses the browser's print dialog; no printer driver, no kitchen ticket printer.
- No admin screen for the menu; menu lives in menu.js.
- Data in data.json on the instance disk: resets on redeploy.

## Run
    npm install && npm start        # http://127.0.0.1:4173
    node test/drive.mjs             # slice-1 checks
    node test/drive2.mjs            # login, kitchen, bill, paid, refusal, logout
