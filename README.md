# WebWinkel-platform

## Customer shop, push notifications and payment proofs (December 2026)

- Client shop: `client/shop.html` reads active packages from `products`, lets signed-in customers build a cart and submits one order per selected package through the existing `create_customer_order` RPC.
- Client notifications: `client/notifications.html` loads the signed-in customer's own notifications. Admin notifications: `admin/notifications.html`.
- Push: customers can request permission during registration and finish linking the device after signing in; admin can enable push from the dashboard or admin Notifications page. Push delivery still depends on browser/device support and notification permission.
- Proof of payment: customers upload to the existing `webwinkel-assets` Storage bucket; admin reviews and approves from `admin/proof-of-payments.html`.
- **Required Supabase setup:** run `database/2026-12-customer-push-and-payment-proofs.sql` in Supabase SQL Editor before using customer push subscriptions and payment-proof uploads. It adds the proof path column, customer insert/storage policies and payment-proof notification trigger.
- Existing order and notification RPCs remain in use. The customer-facing pages no longer ask for or display order access tokens; customer data loads through the signed-in Supabase account and existing RLS policies.
