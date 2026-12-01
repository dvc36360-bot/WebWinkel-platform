WebWinkel Website

Supabase
- Project URL and publishable key are configured in the frontend pages.
- The publishable key is intended for frontend use.
- Never add a Supabase service_role key or secret key to this project.

Pages
Public: index.html, pricing.html
Client: client/login.html, client/register.html, client/portal.html, client/shop.html, client/notifications.html, client/proof-of-payment.html
Admin: admin/login.html, admin/dashboard.html, admin/products.html, admin/orders.html, admin/notifications.html, admin/web-management.html, admin/proof-of-payments.html, admin/send-notification.html

Required database setup
Before using customer push enrollment and payment proof uploads, run:
database/2026-12-customer-push-and-payment-proofs.sql
in Supabase SQL Editor. This migration is additive and does not delete existing data.

Existing integrations
- Customer orders are submitted through the existing create_customer_order RPC.
- Customer and admin portal data are loaded through the signed-in Supabase Auth session and existing Row Level Security policies.
- Customer-facing pages no longer ask for or display order access tokens.
- Push enrollment uses the existing VAPID public key and the deployed send-push backend. Device/browser permission and support are still required; push delivery cannot be guaranteed on every device.
- Payment proofs are uploaded to the existing webwinkel-assets Storage bucket under payment-proofs/<auth-user-id>/.
- Payment proof approval updates the payment and uses the existing send_customer_notification RPC.
- Payment reminder checks currently run when the admin opens Website Management. Fully automatic reminders while the admin site is closed still require a scheduled server-side job.

Hosting
Upload the contents of this folder to the GitHub Pages repository or another HTTPS static host. Keep the folder structure unchanged. Service workers and Web Push require HTTPS (localhost is also supported for development).
