# PayU integration setup

The backend creates every PayU payment order from MongoDB product prices or a validated recharge amount. The browser only receives PayU's merchant key and order details. A purchase or wallet credit is applied after PayU reports a successful payment and the server verifies the response hash.

## Local setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI`, JWT secrets, and PayU credentials. Never commit `.env` or put `PAYU_MERCHANT_SALT` in the frontend.
2. Set `PAYU_MERCHANT_KEY` and `PAYU_MERCHANT_SALT` to your PayU test-mode credentials for development.
3. Seed the current HomePage plans once for each MongoDB database:

   ```powershell
   cd C:\path\to\amulbackend-main
   npm install
   npm run seed:products
   npm start
   ```

   Seeding is insert-only: existing products with these catalog IDs are preserved.
4. In the frontend project, leave `VITE_API_BASE` unset (or blank) in `.env` for local development if you want to use the Vite proxy, or set it to `http://localhost:5000` to call the backend directly, then run:

   ```powershell
   cd C:\path\to\amulfrontend
   npm install
   npm run dev
   ```

The configured recharge range defaults to ₹150–₹50,000. Set `RECHARGE_MIN_AMOUNT` and `RECHARGE_MAX_AMOUNT` in the backend environment to change it; keep the recharge UI limits in sync.

## PayU Dashboard

1. Use test-mode keys for development and live-mode keys only after production verification.
2. Configure a webhook/callback URL pointing to `https://<backend-host>/api/payment/callback`.
3. Store `PAYU_MERCHANT_KEY`, `PAYU_MERCHANT_SALT`, and `PAYU_WEBHOOK_SECRET` in the backend host's secret environment settings. The callback must use HTTPS in production.

## API endpoints

- `POST /api/payment/create-order` — authenticated; accepts `{ "type": "product", "productId": "...", "quantity": 1 }` or `{ "type": "recharge", "amount": 285 }`. Returns PayU payment details (key, txnid, amount, hash, payuUrl, etc.).
- `POST /api/payment/callback` — PayU redirect callback; verifies hash and finalizes payment.
- `POST /api/payment/verify` — authenticated; returns current payment status.
- `GET /api/payment/status/:orderId` — authenticated status and receipt details.
- `POST /api/payment/cancel/:orderId` — authenticated checkout dismissal.
- `GET /api/payment/history` — authenticated transaction history.

The existing `/api/recharge/create-order` and `/api/recharge/verify` paths remain as aliases for older clients. Product orders and recharge wallet credits are idempotent; failed or cancelled payments do not activate an order or credit a wallet.

## Production deployment

1. Deploy the backend to the existing Node.js host and set `NODE_ENV=production`, `MONGODB_URI` (a reachable Atlas connection string), strong JWT secrets, `PAYU_MERCHANT_KEY`, `PAYU_MERCHANT_SALT`, `PAYU_MODE=production`, recharge limits, `BACKEND_URL`, `FRONTEND_URL`, and `CORS_ORIGIN` (exact trusted frontend origins) as host secrets/configuration. Render assigns `PORT`; do not set it to a fixed local port.
2. Run `npm run seed:products` against the intended production database once. Do not run it against an unintended database.
3. Leave the frontend host's `VITE_API_BASE` unset; the Vercel rewrite proxies same-origin `/api/*` requests to the Render backend. Build/deploy the Vite app (for example, on Vercel).
4. Set backend `CORS_ORIGIN` to the exact deployed frontend origin(s), and configure the PayU callback URL and secret.
5. Verify health, catalog, authenticated order creation, callback delivery, and transaction history in test mode before switching to live keys. Never validate the live flow by charging a real payment.