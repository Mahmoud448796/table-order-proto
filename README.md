# فانوس — slice 1 (prototype)

Prototype only. Nothing published, nothing deployed. Runs locally on Node, no dependencies.

## Run
    cd /workspace/fanous
    node server.js            # http://127.0.0.1:4173

- Customer: http://127.0.0.1:4173/t/7   (the number is the table)
- Cashier:  http://127.0.0.1:4173/cashier

Open the cashier first and press «تشغيل صوت التنبيه» once (browsers block audio until a tap).

## What is real
- QR entry: the table number is in the URL, no login, no app.
- Menu, cart, quantities, running total, order sent to the server.
- Server-side order validation; a sold-out item is refused with a message.
- Live push (SSE) to the cashier: order appears in ~1-4 ms, beep on arrival, repeats every 4s until approved.
- Approve → the customer's screen flips to «الكاشير أكّد طلبك» live.
- «خلص» per item on the cashier: the item disappears from every open customer page in ~250 ms with no refresh, and is dropped from an open cart with a message.
- Orders persist in data.json; delete that file to reset (menu sold-out flags live there too).

## What is faked / not built
- No cashier login. Anyone with the URL is the cashier.
- No payment of any kind; «الدفع كاش» is a label only. No bill, no table close.
- No kitchen screen, no printing.
- No voice and no agent suggestions (slice 1).
- Menu is hand-written in menu.js. No admin screen to edit it.
- Alert sound is a synthesized beep, not a recording; it only sounds while the cashier page is open.
- The customer page keeps its order only while the tab is open (a reload loses the status, the order itself stays on the server).

## Test
    node test/drive.mjs     # needs the server running; drives Chrome headless over CDP, writes /downloads/fanous-shots
