# TakaFlow — production-oriented sandbox starter

This is a **sandbox-only software prototype**, not a bank, MFS operator, payment processor, or live-money wallet. It does not integrate with bKash, Nagad, banks, cards, or any real payment rails. The only credit/debit endpoints are explicitly named `/api/sandbox/transactions` and use fictional test balances.

## Included
- Responsive PWA web client (installable from a compatible browser)
- Node.js + Express API
- PostgreSQL schema with integer poisha balances and transaction records
- Password hashing (bcrypt), short-lived signed JWTs, Helmet, CORS allowlist, rate limiting
- Transaction row locking and database transactions for sandbox ledger operations
- Basic audit events

## Requirements
- Node.js 20+
- PostgreSQL 14+

## Run locally
1. Create a PostgreSQL database named `takaflow`.
2. Run `psql "$DATABASE_URL" -f db/schema.sql` after setting your connection string, or execute `db/schema.sql` in your DB console.
3. Copy `.env.example` to `.env`; set `DATABASE_URL`, `ALLOWED_ORIGIN`, and a random `JWT_SECRET` of at least 32 characters. Keep `SANDBOX_MODE=true`.
4. Run `npm install`.
5. Run `npm run dev` and open `http://localhost:3000`.

## Android
The PWA can be installed from Chrome's browser menu (Add to Home screen / Install app) after deploying it over HTTPS. This creates an app-like installation, not a Play Store APK. A signed Android APK requires an Android build workflow, package signing, privacy policy, security review, and distribution checks. Do not publish this sandbox as a real financial app.

## Before any legitimate live financial product
A qualified adult team and appropriately authorized financial institution/legal counsel must determine the permitted business model and Bangladesh regulatory requirements. Use an institution's approved sandbox and documented API contract first. Live financial functionality is intentionally absent here. Do not collect NID images, OTPs, card details, bank credentials, or real PINs in this starter.

## Security limitations
This starter is not independently audited or production-certified. Before any public deployment, commission security review and penetration testing; add verified phone/email flows, recovery, session revocation, MFA, device/risk controls, monitoring, backups, key rotation, privacy/retention controls, fraud operations, reconciliation, and tested incident response. Configure HTTPS and a strict production origin. Do not expose database credentials or JWT secrets in frontend code.
