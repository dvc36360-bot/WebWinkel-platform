# WebWinkel Website

## Supabase configuration
The frontend is configured with:
- Project URL: https://xwosloizolfwaihmumbl.supabase.co
- Publishable key: configured in each HTML page

The publishable key is designed for frontend use. Never add a Supabase `service_role` or secret key to this repository.

## Included pages
Public: `index.html`, `pricing.html`, `order.html`, `my-website.html`, `notifications.html`
Admin: `admin/login.html`, `admin/dashboard.html`, `admin/products.html`, `admin/orders.html`, `admin/web-management.html`

## Hosting
Upload the contents of this folder to your GitHub Pages repository or another static host. Keep the folder structure unchanged.

## Important setup notes
1. Create the admin Auth user in Supabase Authentication.
2. Add that user's UUID to `public.admin_users` in both `id` and `user_id`, with role `owner`.
3. Ensure the SQL functions and RLS policies from the setup are present.
4. The public product and payment-method SELECT policies should remain restricted to active rows.
5. The public order pages use `create_customer_order`, `get_customer_order`, and `get_customer_notifications` RPC functions.
6. Push notification delivery and email delivery are not activated by this static website alone. They require a separately deployed, secured server-side sender (for example a Supabase Edge Function) and VAPID/Resend configuration.
7. Storage buckets are created, but Storage policies and upload UI still need to be configured before using private customer uploads.

## Current scope
This is the first integrated frontend build against the schema confirmed in the setup conversation. Payment checkout, subscription billing automation, email sending, push subscription enrollment, file uploads, and customer live chat require their server-side integrations and are not represented as completed features here.
