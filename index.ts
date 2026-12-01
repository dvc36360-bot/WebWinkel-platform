
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-push-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    if (req.method !== "POST") {
      return json({ error: "POST requests only." }, 405);
    }

    const expectedSecret = Deno.env.get("PUSH_FUNCTION_SECRET");
    const receivedSecret = req.headers.get("x-push-secret");

    if (!expectedSecret || receivedSecret !== expectedSecret) {
      return json({ error: "Unauthorised." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const secretKeys = JSON.parse(
      Deno.env.get("SUPABASE_SECRET_KEYS") || "{}",
    );
    const serviceKey =
      secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidSubject = Deno.env.get("VAPID_SUBJECT");

    if (
      !supabaseUrl || !serviceKey || !vapidPublic ||
      !vapidPrivate || !vapidSubject
    ) {
      return json({ error: "A required server secret is missing." }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    webpush.setVapidDetails(
      vapidSubject,
      vapidPublic,
      vapidPrivate,
    );

    const body = await req.json();
    const action = body.action;

    let userType = "admin";
    let orderId: string | null = null;
    let title = "WebWinkel";
    let message = "You have a new update.";
    let url = "admin/orders.html";

    // TEST NOTIFICATION
    if (action === "test") {
      title = "WebWinkel";
      message = "Your WebWinkel push notifications are working!";
      url = "admin/login.html";
    }

    // ADMIN: NEW ORDER
    else if (action === "admin_new_order") {
      if (!body.order_id) {
        return json({ error: "order_id is required." }, 400);
      }

      const { data: order, error } = await supabase
        .from("orders")
        .select(`
          id,
          order_number,
          customer_name,
          customer_email,
          customer_phone,
          package_name,
          package_price,
          package_currency,
          created_at
        `)
        .eq("id", body.order_id)
        .single();

      if (error || !order) {
        return json({ error: "Order not found." }, 404);
      }

      const amount = new Intl.NumberFormat("en-ZA", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(order.package_price || 0));

      const orderTime = order.created_at
        ? new Date(order.created_at).toLocaleString("en-ZA", {
            timeZone: "Africa/Johannesburg",
            dateStyle: "medium",
            timeStyle: "short",
          })
        : "Not available";

      title = "WebWinkel - New Order";

      message = [
        `Customer: ${order.customer_name || "Unknown"}`,
        `Package: ${order.package_name || "Unknown"}`,
        `Amount: ${order.package_currency || "ZAR"} ${amount}`,
        `Time: ${orderTime}`,
        `Client email: ${order.customer_email || "Not provided"}`,
        `Client number: ${order.customer_phone || "Not provided"}`,
        "",
        "Please contact the client for more information.",
      ].join("\n");

      url = "admin/orders.html";
    }

    // CUSTOMER: MESSAGE FROM ADMIN
    else if (action === "customer_notification") {
      if (!body.notification_id) {
        return json({ error: "notification_id is required." }, 400);
      }

      const { data: notification, error } = await supabase
        .from("notifications")
        .select("id, recipient_type, order_id, title, message")
        .eq("id", body.notification_id)
        .single();

      if (
        error || !notification ||
        notification.recipient_type !== "customer" ||
        !notification.order_id
      ) {
        return json({ error: "Customer notification not found." }, 404);
      }

      userType = "customer";
      orderId = notification.order_id;

      title = "WebWinkel";

      message = [
        "From Admin",
        "",
        `Message: ${notification.title || "New message"}`,
        `Message: ${notification.message || "You have a new update."}`,
      ].join("\n");

      url = "notifications.html";
    }

    // PAYMENT REMINDER (EXISTING ADMIN FUNCTION)
    else if (action === "payment_reminder") {
      if (!body.website_id) {
        return json({ error: "website_id is required." }, 400);
      }

      const { data: website, error } = await supabase
        .from("websites")
        .select("id, website_name, customer_name, next_payment_date")
        .eq("id", body.website_id)
        .single();

      if (error || !website) {
        return json({ error: "Website not found." }, 404);
      }

      title = "Website payment reminder";

      message =
        `${website.website_name}: payment for ${website.customer_name} is due on ${website.next_payment_date}.`;

      url = "admin/web-management.html";
    }

    else {
      return json({ error: "Unknown action." }, 400);
    }

    // LOAD SUBSCRIPTIONS
    let query = supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_type", userType);

    if (userType === "customer") {
      query = query.eq("order_id", orderId);
    }

    const { data: subscriptions, error: subscriptionError } = await query;

    if (subscriptionError) {
      return json({ error: "Could not load push subscriptions." }, 500);
    }

    let sent = 0;
    let failed = 0;
    let removed = 0;

    for (const item of subscriptions || []) {
      const subscription = {
        endpoint: item.endpoint,
        keys: {
          p256dh: item.p256dh,
          auth: item.auth,
        },
      };

      try {
        await webpush.sendNotification(
          subscription,
          JSON.stringify({
            title,
            body: message,
            url,
          }),
          { TTL: 3600, urgency: "high" },
        );

        sent++;
      } catch (error) {
        failed++;

        const statusCode = (error as { statusCode?: number }).statusCode;

        if (statusCode === 404 || statusCode === 410) {
          await supabase
            .from("push_subscriptions")
            .delete()
            .eq("id", item.id);

          removed++;
        }
      }
    }

    return json({
      success: true,
      action,
      sent,
      failed,
      removed,
      message: sent > 0
        ? "Push notification sent."
        : "No push notifications were delivered. Check subscriptions and logs.",
    });
  } catch (_error) {
    return json({ error: "Unexpected server error." }, 500);
  }
});
