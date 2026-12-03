# WebWinkel Platform

WebWinkel is a static HTML/CSS/JavaScript client and admin portal backed by Supabase.

## Included pages and services

- Public website, pricing and package catalogue
- Customer registration, sign-in, client portal, Shop/cart and notifications
- Customer proof-of-payment upload to a private Supabase Storage bucket
- Admin dashboard, packages, orders, website management, notifications and payment review
- Browser push registration and service worker
- Supabase Edge Functions for order email and admin test email

## Supabase project

The frontend currently uses the existing WebWinkel project URL and publishable key in the HTML files. The publishable key is intended for browser use; never put a Supabase `service_role` key in frontend code.

## Database migration

Run this file in Supabase SQL Editor:

`database/2026-12-customer-push-and-payment-proofs.sql`

It is designed to be re-runnable and:
- Creates/updates the private `payment-proofs` bucket (8 MB limit; PNG, JPEG, WebP and PDF)
- Replaces the old proof upload policies that pointed to `webwinkel-assets`
- Adds `submit_customer_payment_proof()` so the server checks order ownership, exact order price/currency, paid status and duplicate pending submissions
- Adds/updates `admin_review_payment()` for admin-only approve/reject actions and customer notifications
- Adds customer push-subscription policies and the payment-proof notification trigger
- Adds website reminder tracking columns

The migration expects the existing WebWinkel schema and functions to remain in place, including:
- `public.orders`, `public.payments`, `public.customer_accounts`, `public.admin_users`
- `public.push_subscriptions`, `public.notifications`, `public.websites`
- `public.is_admin()`
- `public.send_customer_notification(uuid,text,text,text)`

It does not recreate the original application schema or existing order-creation functions.

## Supabase Edge Functions

Deploy these folders as functions with the matching names:

- `supabase/functions/send-order-email` → `send-order-email`
- `supabase/functions/send-test-email` → `send-test-email`

Both functions use Supabase's automatic `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` environment values, plus `RESEND_API_KEY`.

Optional:
- `RESEND_FROM_EMAIL` — a sender address on a domain verified in Resend. If omitted, the test sender `WebWinkel <onboarding@resend.dev>` is used. Resend's test sender is not a production sender for arbitrary customer recipients; verify a WebWinkel domain before sending real customer emails.

The existing `send-order-email` function also uses the configured admin user ID in its source to find the admin recipient. Confirm that ID still matches the WebWinkel admin account before deploying.

## Push notifications

The ZIP includes:
- `assets/push.js`
- `sw.js`
- the VAPID public key used by the browser

The live Supabase `send-push` Edge Function and its VAPID private key are not included in this ZIP. Keep the already-deployed function and its secrets in Supabase. Never add the VAPID private key or Supabase service-role key to this repository.

Push delivery depends on browser support, HTTPS, user permission, the live `send-push` function and the database triggers that call it.

## Hosting

Upload the contents of this folder to the root of the GitHub Pages or other HTTPS static-hosting site. Do not upload the outer ZIP folder as an extra nested directory. Keep the `admin`, `client`, `assets`, `database` and `supabase` folders in their existing relative positions.

The included `manifest.json` and root `sw.js` support browser installation and push notifications.

## Final verification checklist

1. Run the database migration and confirm it completes without SQL errors.
2. Deploy both Edge Functions and set the Resend secrets.
3. Confirm the `send-push` function is still deployed and configured.
4. Sign in as a customer, place a test order and confirm it appears in the client portal and admin Orders page.
5. Submit one proof, confirm it appears in admin Proof of Payments and the proof opens from the private bucket.
6. Test Reject on a test payment, then submit a fresh proof and test Approve on another test order.
7. Confirm payment status, order payment status and customer notifications.
8. Test on a supported mobile browser over HTTPS as well as desktop.

A screenshot is not proof that money reached the bank. Admin must verify the actual bank transaction before approving.


## Responsive redesign + portfolio manager
- Updated public homepage: `index.html` with responsive desktop/tablet/mobile layout and genuine Unsplash photography (external image URLs).
- Public portfolio: `portfolio.html` displays published projects.
- Admin portfolio manager: `admin/portfolio.html` supports add, edit, publish/draft and remove.
- Supabase setup: run `database/2026-12-portfolio-management.sql` once in SQL Editor. It creates the `portfolio_projects` table, RLS policies and public image bucket.
- Portfolio images are uploaded to the `portfolio-projects` public bucket; only admins can upload/update/delete.
- The portfolio manager requires an authenticated user listed in `admin_users`, and `public.is_admin()` must already exist.
- Photos on the homepage are served from Unsplash; internet access is required to display them. Replace with your own licensed project screenshots as your portfolio grows.
