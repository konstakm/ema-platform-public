// Starts a personal demo account on a public demo installation.
//
// The dashboard's sign-in page calls this when a visitor presses "Start a
// demo". It makes a sign-in with a random address and password, gives it its
// own copy of the example study (create_demo_sandbox), and returns the
// sign-in details. The account and everything in it are deleted after 7 days
// by cleanup_demo_accounts. No email is sent and nothing about the visitor
// is stored except a salted hash of their network address, kept for the
// daily limit and deleted with the account.
//
// Off unless switched on in the database (update public.demo_settings set
// enabled = true) or with the function's secret DEMO_ACCOUNTS=on. Optional secrets:
//   DEMO_SOURCE_STUDY_ID  the study to copy (default: the example study from seed.sql)
//   DEMO_EMAIL_DOMAIN     domain of the generated sign-in addresses (default demo.invalid)
//   DEMO_ALLOWED_ORIGINS  comma-separated dashboard addresses that may call this (default: any)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { clientAddress, randomPassword, randomToken } from "./demo.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const enabledBySecret = Deno.env.get("DEMO_ACCOUNTS") === "on";
const sourceStudy = Deno.env.get("DEMO_SOURCE_STUDY_ID") || "10000000-0000-0000-0000-000000000001";
const emailDomain = Deno.env.get("DEMO_EMAIL_DOMAIN") || "demo.invalid";
const allowedOrigins = (Deno.env.get("DEMO_ALLOWED_ORIGINS") ?? "")
  .split(",").map((o) => o.trim()).filter(Boolean);

// A secret key (sb_secret_...) from SUPABASE_SECRET_KEYS, preferring one named
// "demo", then "default", then any.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    const name = ["demo", "default"].find((n) => keys[n]) ?? Object.keys(keys)[0];
    if (name && keys[name]) return keys[name];
  } catch {
    // Not set or not JSON: use the legacy key below.
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const key = secretKey();
const supabase = createClient(supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = allowedOrigins.length === 0 ? "*" : origin && allowedOrigins.includes(origin) ? origin : "";
  return {
    ...(allow ? { "Access-Control-Allow-Origin": allow, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = { ...corsHeaders(origin), "Content-Type": "application/json" };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const enabled = enabledBySecret || (await supabase.rpc("demo_accounts_enabled")).data === true;
  if (!enabled) return reply(404, { error: "Demo accounts are not available here." });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  if (allowedOrigins.length > 0 && (!origin || !allowedOrigins.includes(origin))) {
    return reply(403, { error: "Start the demo from the demo dashboard." });
  }

  const address = clientAddress(req.headers);
  const clientHash = address ? await sha256(`${address}|${key}`) : null;

  const { data: refusal, error: limitError } = await supabase.rpc("demo_refusal", { p_client_hash: clientHash });
  if (limitError) {
    console.error("demo_refusal failed", limitError.message);
    return reply(500, { error: "The demo could not be started. Please try again later." });
  }
  if (refusal) return reply(429, { error: refusal });

  const email = `demo-${randomToken(10)}@${emailDomain}`;
  const password = randomPassword();
  const { data: created, error: userError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { demo: true },
  });
  if (userError || !created?.user) {
    console.error("createUser failed", userError?.message);
    return reply(500, { error: "The demo could not be started. Please try again later." });
  }

  const { data: sandbox, error: sandboxError } = await supabase.rpc("create_demo_sandbox", {
    p_user: created.user.id,
    p_client_hash: clientHash,
    p_source: sourceStudy,
  });
  const row = Array.isArray(sandbox) ? sandbox[0] : null;
  if (sandboxError || !row) {
    await supabase.auth.admin.deleteUser(created.user.id);
    const message = sandboxError?.message ?? "";
    console.error("create_demo_sandbox failed", message);
    // The limits are checked again inside the database; pass those messages on.
    const isLimit = /demo|try again/i.test(message) && !/missing|No such user/.test(message);
    return reply(isLimit ? 429 : 500, {
      error: isLimit ? message : "The demo could not be started. Please try again later.",
    });
  }

  console.log("demo account started", created.user.id);
  return reply(200, {
    email,
    password,
    expires_at: row.expires_at,
    clinic_code: row.clinic_code,
  });
});
