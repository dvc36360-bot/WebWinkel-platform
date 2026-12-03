-- WebWinkel: customer push + private payment proofs + secure payment review
-- Run this complete migration in Supabase SQL Editor.
-- Safe to re-run: policies, functions and trigger are replaced by name.

-- ---------------------------------------------------------------------------
-- 1. Private bucket for payment proof files
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  8388608,
  ARRAY['image/png','image/jpeg','image/webp','application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 8388608,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS proof_url text;

-- Remove the old ZIP's incorrect webwinkel-assets proof policies.
DROP POLICY IF EXISTS "Customers upload own payment proof files" ON storage.objects;
DROP POLICY IF EXISTS "Admins read payment proof files" ON storage.objects;

-- The file path format is: <authenticated-user-uuid>/<random-file-name>.
DROP POLICY IF EXISTS "Customers upload own payment proofs" ON storage.objects;
CREATE POLICY "Customers upload own payment proofs"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Customers view own payment proofs" ON storage.objects;
CREATE POLICY "Customers view own payment proofs"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Admins view payment proofs" ON storage.objects;
CREATE POLICY "Admins view payment proofs"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND public.is_admin()
);

-- Customers must submit through the checked RPC below, not direct table INSERT.
DROP POLICY IF EXISTS "Customers submit own payment proofs" ON public.payments;
DROP POLICY IF EXISTS "Customers submit own pending payments" ON public.payments;

-- ---------------------------------------------------------------------------
-- 2. Secure customer proof submission
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_customer_payment_proof(
  p_order_id uuid,
  p_reference text,
  p_proof_url text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in is required';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Order is required';
  END IF;

  IF p_proof_url IS NULL
     OR p_proof_url = ''
     OR p_proof_url NOT LIKE auth.uid()::text || '/%' THEN
    RAISE EXCEPTION 'Invalid payment proof file path';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects so
    WHERE so.bucket_id = 'payment-proofs'
      AND so.name = p_proof_url
  ) THEN
    RAISE EXCEPTION 'Uploaded payment proof file was not found';
  END IF;

  -- Serialize submissions for one order to prevent simultaneous duplicates.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_order_id::text, 0)
  );

  SELECT o.*
  INTO v_order
  FROM public.orders o
  JOIN public.customer_accounts ca
    ON ca.user_id = auth.uid()
   AND pg_catalog.lower(pg_catalog.btrim(ca.email))
       = pg_catalog.lower(pg_catalog.btrim(o.customer_email))
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or not owned by this customer';
  END IF;

  IF COALESCE(v_order.payment_status, 'unpaid') NOT IN ('unpaid', 'pending') THEN
    RAISE EXCEPTION 'This order is not available for payment';
  END IF;

  IF v_order.package_price IS NULL OR v_order.package_price <= 0 THEN
    RAISE EXCEPTION 'This order has an invalid payment amount';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.order_id = p_order_id
      AND p.status = 'pending'
      AND p.proof_url IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'A payment proof is already awaiting review for this order';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payments p
    WHERE p.proof_url = p_proof_url
  ) THEN
    RAISE EXCEPTION 'This proof file has already been submitted';
  END IF;

  INSERT INTO public.payments (
    order_id,
    website_id,
    amount,
    currency,
    status,
    reference,
    proof_url
  )
  VALUES (
    v_order.id,
    NULL,
    v_order.package_price,
    COALESCE(v_order.package_currency, 'ZAR'),
    'pending',
    NULLIF(pg_catalog.left(pg_catalog.btrim(COALESCE(p_reference, '')), 120), ''),
    p_proof_url
  )
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_customer_payment_proof(uuid,text,text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_customer_payment_proof(uuid,text,text)
TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Admin approval/rejection
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_payment(
  p_payment_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order_id uuid;
  v_payment public.payments%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT p.order_id
  INTO v_order_id
  FROM public.payments p
  WHERE p.id = p_payment_id;

  IF NOT FOUND OR v_order_id IS NULL THEN
    RAISE EXCEPTION 'Payment or order not found';
  END IF;

  -- Lock the order first, then its payment, to serialize reviews for an order.
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  SELECT *
  INTO v_payment
  FROM public.payments p
  WHERE p.id = p_payment_id
    AND p.order_id = v_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;

  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment has already been reviewed';
  END IF;

  IF v_payment.proof_url IS NULL OR v_payment.proof_url = '' THEN
    RAISE EXCEPTION 'This payment has no uploaded proof';
  END IF;

  IF p_decision = 'approve' THEN
    IF COALESCE(v_order.payment_status, 'unpaid') NOT IN ('unpaid', 'pending') THEN
      RAISE EXCEPTION 'This order is not available for approval';
    END IF;

    IF v_payment.amount IS DISTINCT FROM v_order.package_price THEN
      RAISE EXCEPTION 'Payment amount does not match the order amount';
    END IF;

    IF v_payment.currency IS DISTINCT FROM COALESCE(v_order.package_currency, 'ZAR') THEN
      RAISE EXCEPTION 'Payment currency does not match the order currency';
    END IF;

    UPDATE public.payments
    SET status = 'paid',
        paid_at = pg_catalog.now()
    WHERE id = p_payment_id;

    UPDATE public.orders
    SET payment_status = 'paid',
        updated_at = pg_catalog.now()
    WHERE id = v_order_id;

    PERFORM public.send_customer_notification(
      v_order_id,
      'Payment approved',
      'Your payment has been approved. Your order is now marked as paid.',
      'payment_approved'
    );

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'decision', 'approved',
      'payment_id', p_payment_id,
      'order_id', v_order_id
    );
  ELSE
    UPDATE public.payments
    SET status = 'failed'
    WHERE id = p_payment_id;

    -- Never change an order back from paid if another valid payment paid it.
    UPDATE public.orders
    SET payment_status = 'unpaid',
        updated_at = pg_catalog.now()
    WHERE id = v_order_id
      AND payment_status = 'pending';

    PERFORM public.send_customer_notification(
      v_order_id,
      'Payment proof rejected',
      'Your payment proof was not approved. Please contact WebWinkel or submit a new proof of payment.',
      'payment_rejected'
    );

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'decision', 'rejected',
      'payment_id', p_payment_id,
      'order_id', v_order_id
    );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_review_payment(uuid,text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_payment(uuid,text)
TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Customer push-subscription RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Customers read own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Customers read own push subscriptions"
ON public.push_subscriptions FOR SELECT TO authenticated
USING (
  user_type = 'customer'
  AND order_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND pg_catalog.lower(o.customer_email) =
          pg_catalog.lower((SELECT auth.jwt() ->> 'email'))
  )
);

DROP POLICY IF EXISTS "Customers register own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Customers register own push subscriptions"
ON public.push_subscriptions FOR INSERT TO authenticated
WITH CHECK (
  user_type = 'customer'
  AND order_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND pg_catalog.lower(o.customer_email) =
          pg_catalog.lower((SELECT auth.jwt() ->> 'email'))
  )
);

DROP POLICY IF EXISTS "Customers update own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Customers update own push subscriptions"
ON public.push_subscriptions FOR UPDATE TO authenticated
USING (
  user_type = 'customer'
  AND order_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND pg_catalog.lower(o.customer_email) =
          pg_catalog.lower((SELECT auth.jwt() ->> 'email'))
  )
)
WITH CHECK (
  user_type = 'customer'
  AND order_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND pg_catalog.lower(o.customer_email) =
          pg_catalog.lower((SELECT auth.jwt() ->> 'email'))
  )
);

-- ---------------------------------------------------------------------------
-- 5. Notifications when a proof is submitted
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.webwinkel_notify_payment_proof()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_admin_id uuid;
  v_order_number text;
BEGIN
  IF NEW.status = 'pending'
     AND NEW.proof_url IS NOT NULL
     AND NEW.order_id IS NOT NULL THEN

    SELECT a.id
    INTO v_admin_id
    FROM public.admin_users a
    ORDER BY a.created_at ASC
    LIMIT 1;

    SELECT o.order_number
    INTO v_order_number
    FROM public.orders o
    WHERE o.id = NEW.order_id;

    INSERT INTO public.notifications (
      recipient_type, admin_user_id, order_id, title, message,
      notification_type, is_read, created_at
    )
    VALUES (
      'admin', v_admin_id, NEW.order_id, 'New Proof of Payment',
      'A customer submitted payment proof for order ' ||
        COALESCE(v_order_number, NEW.order_id::text) || '.',
      'new_order', false, pg_catalog.now()
    );

    INSERT INTO public.notifications (
      recipient_type, admin_user_id, order_id, title, message,
      notification_type, is_read, created_at
    )
    VALUES (
      'customer', NULL, NEW.order_id, 'Payment Pending',
      'Your payment proof has been received and is awaiting verification.',
      'payment', false, pg_catalog.now()
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS webwinkel_payment_proof_notifications ON public.payments;
CREATE TRIGGER webwinkel_payment_proof_notifications
AFTER INSERT ON public.payments
FOR EACH ROW
EXECUTE FUNCTION public.webwinkel_notify_payment_proof();

-- ---------------------------------------------------------------------------
-- 6. Realtime notifications + website reminder tracking columns
-- ---------------------------------------------------------------------------
DO $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$function$;

ALTER TABLE public.websites
  ADD COLUMN IF NOT EXISTS reminder_7day_sent_for date,
  ADD COLUMN IF NOT EXISTS reminder_due_sent_for date;
