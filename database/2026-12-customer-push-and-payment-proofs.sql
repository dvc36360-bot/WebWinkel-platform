-- WebWinkel customer push + proof-of-payment support
-- Run once in Supabase SQL Editor. This is additive; it does not delete existing data.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS proof_url text;

-- Customers may attach a payment proof only to an order belonging to their verified email.
DROP POLICY IF EXISTS "Customers submit own payment proofs" ON public.payments;
CREATE POLICY "Customers submit own payment proofs"
ON public.payments FOR INSERT TO authenticated
WITH CHECK (
  status = 'pending'
  AND order_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = payments.order_id
      AND lower(o.customer_email) = lower(auth.jwt() ->> 'email')
  )
);

-- A customer push subscription is attached to each of that customer's own orders.
DROP POLICY IF EXISTS "Customers read own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Customers read own push subscriptions"
ON public.push_subscriptions FOR SELECT TO authenticated
USING (
  user_type = 'customer'
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND lower(o.customer_email) = lower(auth.jwt() ->> 'email')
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
      AND lower(o.customer_email) = lower(auth.jwt() ->> 'email')
  )
);

DROP POLICY IF EXISTS "Customers update own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Customers update own push subscriptions"
ON public.push_subscriptions FOR UPDATE TO authenticated
USING (
  user_type = 'customer'
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND lower(o.customer_email) = lower(auth.jwt() ->> 'email')
  )
)
WITH CHECK (
  user_type = 'customer'
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = push_subscriptions.order_id
      AND lower(o.customer_email) = lower(auth.jwt() ->> 'email')
  )
);

-- Allow signed-in customers to upload only into their own payment-proof folder.
DROP POLICY IF EXISTS "Customers upload own payment proof files" ON storage.objects;
CREATE POLICY "Customers upload own payment proof files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'webwinkel-assets'
  AND (storage.foldername(name))[1] = 'payment-proofs'
  AND (storage.foldername(name))[2] = auth.uid()::text
);

-- Admins can create signed URLs to inspect payment proof files.
DROP POLICY IF EXISTS "Admins read payment proof files" ON storage.objects;
CREATE POLICY "Admins read payment proof files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'webwinkel-assets'
  AND (storage.foldername(name))[1] = 'payment-proofs'
  AND EXISTS (SELECT 1 FROM public.admin_users a WHERE a.id = auth.uid())
);

-- Notify the admin and customer when a new proof is submitted.
CREATE OR REPLACE FUNCTION public.webwinkel_notify_payment_proof()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid;
  v_order_number text;
BEGIN
  IF NEW.status = 'pending' AND NEW.proof_url IS NOT NULL AND NEW.order_id IS NOT NULL THEN
    SELECT id INTO v_admin_id
    FROM public.admin_users
    ORDER BY created_at ASC
    LIMIT 1;

    SELECT order_number INTO v_order_number
    FROM public.orders WHERE id = NEW.order_id;

    INSERT INTO public.notifications
      (recipient_type, admin_user_id, order_id, title, message, notification_type, is_read)
    VALUES
      ('admin', v_admin_id, NEW.order_id, 'New Proof of Payment',
       'A customer submitted payment proof for order ' || COALESCE(v_order_number, NEW.order_id::text) || '.',
       'new_order', false);

    INSERT INTO public.notifications
      (recipient_type, admin_user_id, order_id, title, message, notification_type, is_read)
    VALUES
      ('customer', NULL, NEW.order_id, 'Payment Pending',
       'Your payment proof has been received and is awaiting verification.',
       'payment', false);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS webwinkel_payment_proof_notifications ON public.payments;
CREATE TRIGGER webwinkel_payment_proof_notifications
AFTER INSERT ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.webwinkel_notify_payment_proof();


-- Enable realtime notification refresh if the table is not already published.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;


-- Track the 7-day reminder and due-date reminder independently.
ALTER TABLE public.websites
  ADD COLUMN IF NOT EXISTS reminder_7day_sent_for date,
  ADD COLUMN IF NOT EXISTS reminder_due_sent_for date;
