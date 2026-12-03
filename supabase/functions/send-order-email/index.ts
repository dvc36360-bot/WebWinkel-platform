import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ADMIN_USER_ID = "38d689a5-d5e3-43a1-8ef5-42472a0404b9";
const FROM_EMAIL = "WebWinkel <onboarding@resend.dev>";
const LOGO_URL = "https://dvc36360-bot.github.io/WebWinkel-platform/client/webwinkel-logo.jpg";

const esc = (value: unknown) => String(value ?? "—").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

const money = (amount: unknown, currency: unknown) =>
  `${esc(currency || "ZAR")} ${Number(amount || 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !resendKey) {
      return respond({ error: "Required Edge Function secrets are missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return respond({ error: "Authentication required" }, 401);

    const token = authHeader.slice("Bearer ".length);
    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user?.email) return respond({ error: "A valid signed-in customer session is required" }, 401);

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => ({}));
    const orderId = body?.order_id;
    if (typeof orderId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
      return respond({ error: "A valid order ID is required" }, 400);
    }

    const { data: order, error: orderError } = await adminClient
      .from("orders")
      .select("id,order_number,customer_name,customer_email,customer_phone,package_name,package_price,package_currency,package_description,package_features,customer_notes,created_at")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError || !order) return respond({ error: "Order not found" }, 404);
    if (String(order.customer_email || "").trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      return respond({ error: "You are not allowed to send an email for this order" }, 403);
    }

    const { data: adminData, error: adminLookupError } = await adminClient.auth.admin.getUserById(ADMIN_USER_ID);
    const adminEmail = adminData?.user?.email;
    if (adminLookupError || !adminEmail) return respond({ error: "The WebWinkel admin email could not be found" }, 500);

    const subject = `New Order Received — ${order.order_number}`;

    // Avoid sending a second email if the same order was already accepted or is still processing.
    const { data: existingLog, error: existingError } = await adminClient
      .from("email_logs")
      .select("id,status")
      .eq("recipient_email", adminEmail)
      .eq("subject", subject)
      .in("status", ["pending", "sent"])
      .limit(1)
      .maybeSingle();
    if (existingError) return respond({ error: "Could not check the email log" }, 500);
    if (existingLog) return respond({ success: true, already_sent: existingLog.status === "sent", already_processing: existingLog.status === "pending" });

    const { data: log, error: logError } = await adminClient
      .from("email_logs")
      .insert({ recipient_email: adminEmail, subject, status: "pending" })
      .select("id")
      .single();
    if (logError || !log) return respond({ error: "Could not create email log" }, 500);

    const features = Array.isArray(order.package_features)
      ? order.package_features.map((feature: unknown) => `<li style="margin:5px 0">${esc(typeof feature === "string" ? feature : (feature as Record<string, unknown>)?.name || (feature as Record<string, unknown>)?.title || "")}</li>`).join("")
      : "";
    const notes = order.customer_notes
      ? `<div style="margin-top:18px;padding:14px 16px;background:#F0EEE7;border-radius:12px"><strong style="color:#30312D">Customer notes</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(order.customer_notes)}</p></div>`
      : "";
    const createdAt = order.created_at ? new Date(order.created_at).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }) : "Just now";

    const html = `<!doctype html><html><body style="margin:0;padding:24px 10px;background:#F7F5EF;font-family:Arial,Helvetica,sans-serif;color:#30312D">
      <div style="max-width:620px;margin:0 auto;background:#FFFEFB;border:1px solid #DDD8CC;border-radius:18px;overflow:hidden">
        <div style="padding:26px 28px;background:#EAE6DC;text-align:center"><img src="${LOGO_URL}" alt="WebWinkel" style="display:block;max-width:170px;max-height:76px;width:auto;height:auto;margin:0 auto 12px"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#626C52;font-weight:bold">New order notification</div></div>
        <div style="padding:28px"><h1 style="font-family:Georgia,serif;font-size:28px;line-height:1.2;margin:0 0 10px;color:#30312D">A new order has arrived.</h1><p style="font-size:15px;line-height:1.7;color:#77786F;margin:0 0 22px">A customer has placed an order through your WebWinkel shop. Here are the order details:</p>
          <div style="padding:17px 18px;background:#F7F5EF;border:1px solid #DDD8CC;border-radius:13px;margin-bottom:18px"><div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#77786F">Order number</div><div style="font-size:20px;font-weight:bold;color:#626C52;margin-top:4px">${esc(order.order_number)}</div></div>
          <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px"><tr><td style="padding:9px 0;color:#77786F;border-bottom:1px solid #EEEAE1">Customer</td><td style="padding:9px 0;text-align:right;font-weight:bold;border-bottom:1px solid #EEEAE1">${esc(order.customer_name)}</td></tr><tr><td style="padding:9px 0;color:#77786F;border-bottom:1px solid #EEEAE1">Email</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #EEEAE1"><a href="mailto:${esc(order.customer_email)}" style="color:#626C52">${esc(order.customer_email)}</a></td></tr><tr><td style="padding:9px 0;color:#77786F;border-bottom:1px solid #EEEAE1">Contact number</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #EEEAE1">${esc(order.customer_phone)}</td></tr><tr><td style="padding:9px 0;color:#77786F;border-bottom:1px solid #EEEAE1">Package</td><td style="padding:9px 0;text-align:right;font-weight:bold;border-bottom:1px solid #EEEAE1">${esc(order.package_name)}</td></tr><tr><td style="padding:12px 0;color:#77786F">Order total</td><td style="padding:12px 0;text-align:right;font-size:18px;font-weight:bold;color:#626C52">${money(order.package_price, order.package_currency)}</td></tr></table>
          ${features ? `<div style="margin-top:18px"><strong>Package features</strong><ul style="padding-left:20px;color:#77786F;font-size:13px;line-height:1.6">${features}</ul></div>` : ""}${notes}
          <p style="font-size:12px;color:#77786F;margin:22px 0 0">Placed: ${esc(createdAt)}</p>
          <div style="margin-top:24px;padding-top:18px;border-top:1px solid #DDD8CC;font-size:13px;line-height:1.7;color:#77786F">Please sign in to your WebWinkel admin dashboard to review and manage this order.</div>
        </div><div style="padding:18px 28px;background:#EAE6DC;text-align:center;font-size:12px;color:#626C52">WebWinkel · South Africa<br>Professional websites, thoughtfully made.</div>
      </div></body></html>`;

    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify({ from: FROM_EMAIL, to: [adminEmail], subject, html }),
    });
    const responseData = await result.json().catch(() => ({}));

    if (!result.ok) {
      await adminClient.from("email_logs").update({ status: "failed", error_message: JSON.stringify(responseData).slice(0, 2000) }).eq("id", log.id);
      return respond({ error: "Resend could not send the order email", details: responseData }, result.status);
    }

    await adminClient.from("email_logs").update({ status: "sent", provider_reference: responseData.id ?? null, error_message: null }).eq("id", log.id);
    return respond({ success: true, message: "New order email accepted by Resend", email_id: responseData.id, log_id: log.id });
  } catch (error) {
    console.error("send-order-email error:", error);
    return respond({ error: "Internal server error" }, 500);
  }
});
