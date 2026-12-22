# Razorpay integration setup

The backend creates every Razorpay order from MongoDB product prices or a validated recharge amount. The browser only receives Razorpay's public key and order details. A purchase or wallet credit is applied after Razorpay reports a captured payment and the server verifies the order, amount, currency, and payment signature.

## Local setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI`, JWT secrets, and Razorpay credentials. Never commit `.env` or put `RAZORPAY_KEY_SECRET` in the frontend.
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to matching **test-mode** credentials for development. The provided local `.env` currently uses live-mode credentials; do not make test payments with it.
3. Configure `RAZORPAY_WEBHOOK_SECRET` from the Razorpay Dashboard webhook configuration. Do not send this secret to the browser.
4. Seed the current HomePage plans once for each MongoDB database:

   ```powershell
   cd C:\path\to\amulbackend-main
   npm install
   npm run seed:products
   npm start
   ```

   Seeding is insert-only: existing products with these catalog IDs are preserved.
5. In the frontend project, set `VITE_API_BASE=http://localhost:5000` in a local `.env` if you want to override the development default, then run:

   ```powershell
   cd C:\path\to\amulfrontend
   npm install
   npm run dev
   ```

The configured recharge range defaults to ₹150–₹50,000. Set `RECHARGE_MIN_AMOUNT` and `RECHARGE_MAX_AMOUNT` in the backend environment to change it; keep the recharge UI limits in sync.

## Razorpay Dashboard

1. Use test-mode keys for development and live-mode keys only after production verification.
2. Enable the payment methods available to the merchant account, including UPI. Standard Checkout presents UPI Intent or QR when supported by the device, browser, and merchant configuration.
3. Enable automatic payment capture so successful payments reach the `captured` state.
4. Create a webhook pointing to `https://<backend-host>/api/payment/webhook`, configure a strong webhook secret, and subscribe to `payment.captured`, `payment.failed`, and `order.paid`.
5. Store that webhook secret as `RAZORPAY_WEBHOOK_SECRET` in the backend host's secret environment settings. The webhook must use HTTPS in production.

### UPI app redirection troubleshooting

The product and recharge Checkouts enable UPI using Razorpay Standard Checkout. On supported Android and iOS mobile browsers, Checkout handles UPI Intent and launches the selected supported app automatically; the website should not construct or force UPI deep links itself. On desktop web, Razorpay does not support UPI Intent and displays a QR code instead. A narrow desktop window or mobile-device emulation does not make the browser a mobile device.

If a real supported phone still shows no UPI app handoff, confirm UPI Intent is enabled for the merchant account with Razorpay Support, use a supported mobile browser (not an app WebView without Razorpay's native WebView integration), and test with test-mode keys before going live. App availability and merchant eligibility are controlled by Razorpay and the device; this application cannot guarantee a particular PSP app is installed or available.

## API endpoints

- `POST /api/payment/create-order` — authenticated; accepts `{ "type": "product", "productId": "...", "quantity": 1 }` or `{ "type": "recharge", "amount": 285 }`.
- `POST /api/payment/verify` — authenticated; verifies the Checkout signature and confirms captured payment details with Razorpay.
- `POST /api/payment/webhook` — raw-body webhook signature verification.
- `GET /api/payment/status/:orderId` — authenticated status and receipt details.
- `POST /api/payment/cancel/:orderId` — authenticated checkout dismissal; checks Razorpay before marking cancelled.
- `GET /api/payment/history` — authenticated transaction history.

The existing `/api/recharge/create-order` and `/api/recharge/verify` paths remain as aliases for older clients. Product orders and recharge wallet credits are idempotent; failed or cancelled payments do not activate an order or credit a wallet.

## Production deployment

1. Deploy the backend to the existing Node.js host and set `NODE_ENV=production`, `MONGODB_URI` (a reachable Atlas connection string), strong JWT secrets, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, recharge limits, and `CORS_ORIGIN=https://amulfrontend-gilt.vercel.app` (or a comma-separated list of exact trusted frontend origins) as host secrets/configuration. Render assigns `PORT`; do not set it to a fixed local port.
2. Run `npm run seed:products` against the intended production database once. Do not run it against an unintended database.
3. Leave the frontend host's `VITE_API_BASE` unset; the Vercel rewrite proxies same-origin `/api/*` requests to the Render backend. Build/deploy the Vite app (for example, on Vercel).
4. Set backend `CORS_ORIGIN` to the exact deployed frontend origin(s), and configure the Razorpay live webhook URL and secret.
5. Verify health, catalog, authenticated order creation, webhook delivery, and transaction history in staging/test mode before switching to live keys. Never validate the live flow by charging a real payment.
