import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Sign in required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const token = authHeader.slice("Bearer ".length);
  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [{ data: userData, error: userError }, { data: claimsData, error: claimsError }] = await Promise.all([
    authClient.auth.getUser(token),
    authClient.auth.getClaims(token),
  ]);

  if (userError || !userData.user || claimsError || !claimsData?.claims) {
    return json({ error: "Invalid session" }, 401);
  }

  const claims = claimsData.claims as Record<string, unknown>;
  if (claims.sub !== userData.user.id) return json({ error: "Invalid session" }, 401);
  if (claims.aal !== "aal2") {
    return json({ error: "Admin actions require an MFA-verified AAL2 session." }, 403);
  }

  let payload: { action?: string; tournament_id?: string; reason?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (payload.action === "list_drafts") {
    const { data, error } = await admin.rpc("admin_list_tournament_drafts", {
      p_actor_id: userData.user.id,
    });
    if (error) {
      return json({ error: error.code === "42501" ? "Active tournament moderator access is required." : "Could not load the review queue." }, error.code === "42501" ? 403 : 400);
    }
    return json({ drafts: data ?? [] });
  }

  if (payload.action === "publish") {
    if (!payload.tournament_id || !uuidPattern.test(payload.tournament_id)) {
      return json({ error: "A valid tournament_id is required." }, 400);
    }
    const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
    if (reason.length < 5 || reason.length > 500) {
      return json({ error: "Enter a review reason between 5 and 500 characters." }, 400);
    }

    const requestId = crypto.randomUUID();
    const { data, error } = await admin.rpc("admin_publish_tournament", {
      p_actor_id: userData.user.id,
      p_tournament_id: payload.tournament_id,
      p_reason: reason,
      p_request_id: requestId,
    });
    if (error) {
      const denied = error.code === "42501";
      return json({ error: denied ? "Active tournament moderator access is required." : (error.message || "Could not publish this tournament.") }, denied ? 403 : 400);
    }
    return json({ result: data, request_id: requestId });
  }

  return json({ error: "Unsupported review action" }, 400);
});
