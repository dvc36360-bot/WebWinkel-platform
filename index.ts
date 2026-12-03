
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  if (req.method !== "POST") {
    return respond({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");

    if (!supabaseUrl || !supabaseKey || !resendKey) {
      return respond({ error: "Required secrets are missing" }, 500);
    }

    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      return respond({ error: "Authentication required" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: { Authorization: authHeader },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: userData, error: userError } =
      await supabase.auth.getUser(token);

    const user = userData?.user;

    if (userError || !user) {
      return respond({ error: "Invalid login session" }, 401);
    }

    const { data: admin, error: adminError } = await supabase
      .from("admin_users")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (adminError || !admin) {
      return respond({ error: "Admin access required" }, 403);
    }

    const body = await req.json();
    const to = body.to;

    if (
      typeof to !== "string" ||
      !user.email ||
      to.trim().toLowerCase() !== user.email.toLowerCase()
    ) {
      return respond({
        error: "Test emails may only be sent to your own admin email",
      }, 400);
    }

    const subject = "WebWinkel Email Test";

    const { data: log, error: logError } = await supabase
      .from("email_logs")
      .insert({
        recipient_email: to,
        subject,
        status: "pending",
      })
      .select("id")
      .single();

    if (logError || !log) {
      return respond({ error: "Could not create email log" }, 500);
    }

    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: "WebWinkel Test <onboarding@resend.dev>",
        to: [to],
        subject,
        html: `
          <div style="font-family:Arial,sans-serif;padding:24px">
            <h2>WebWinkel Email Test</h2>
            <p>Your Resend connection is working!</p>
            <p>WebWinkel email system test successful.</p>
          </div>
        `,
      }),
    });

    const responseData = await result.json();

    if (!result.ok) {
      await supabase
        .from("email_logs")
        .update({
          status: "failed",
          error_message: JSON.stringify(responseData).slice(0, 2000),
        })
        .eq("id", log.id);

      return respond({
        error: "Resend could not send the email",
        details: responseData,
      }, result.status);
    }

    await supabase
      .from("email_logs")
      .update({
        status: "sent",
        provider_reference: responseData.id ?? null,
        error_message: null,
      })
      .eq("id", log.id);

    return respond({
      success: true,
      message: "Test email accepted by Resend",
      email_id: responseData.id,
      log_id: log.id,
    });
  } catch (error) {
    console.error("send-email error:", error);

    return respond({
      error: "Internal server error",
    }, 500);
  }
});
