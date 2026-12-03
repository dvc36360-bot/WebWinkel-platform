import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
    const fromEmail = Deno.env.get("RESEND_FROM_EMAIL") || "WebWinkel <onboarding@resend.dev>";

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !resendKey) {
      return respond({ error: "Required Edge Function secrets are missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return respond({ error: "Authentication required" }, 401);
    }

    const token = authHeader.slice("Bearer ".length);
    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user?.email) {
      return respond({ error: "A valid signed-in admin session is required" }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: admin, error: adminError } = await adminClient
      .from("admin_users")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (adminError || !admin) {
      return respond({ error: "Admin access required" }, 403);
    }

    const html = `<!doctype html><html><body style="margin:0;padding:24px 10px;background:#F7F5EF;font-family:Arial,sans-serif;color:#30312D">
      <div style="max-width:560px;margin:0 auto;background:#FFFEFB;border:1px solid #DDD8CC;border-radius:18px;overflow:hidden">
        <div style="padding:24px;background:#EAE6DC;text-align:center;font-size:12px;letter-spacing:2px;color:#626C52;font-weight:bold">WEBWINKEL</div>
        <div style="padding:28px"><h1 style="font-family:Georgia,serif;font-size:28px;margin:0 0 12px">Your email connection works.</h1>
        <p style="line-height:1.7;color:#77786F">This is a test email sent from your authenticated WebWinkel admin account.</p>
        <p style="line-height:1.7;color:#77786F">If you received this message, the WebWinkel test-email Edge Function successfully reached the email provider.</p>
        <p style="margin-top:24px;font-size:12px;color:#77786F">WebWinkel · South Africa</p></div>
      </div></body></html>`;

    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
      body: JSON.stringify({
        from: fromEmail,
        to: [user.email],
        subject: "WebWinkel — Email Connection Test",
        html,
      }),
    });

    const responseData = await result.json().catch(() => ({}));
    if (!result.ok) {
      return respond({ error: "The email provider could not send the test email", details: responseData }, result.status);
    }

    return respond({ success: true, message: "Test email accepted by Resend", email_id: responseData.id ?? null });
  } catch (error) {
    console.error("send-test-email error:", error);
    return respond({ error: "Internal server error" }, 500);
  }
});
