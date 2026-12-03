import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { statusAfterFailedDelivery } from "./retry.ts";

// Configure Supabase Client
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;

// A secret key (sb_secret_...) from SUPABASE_SECRET_KEYS, preferring one named
// "scheduler", then "default", then any. Falls back to the legacy
// service_role key, which Supabase retires at the end of 2026.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    const name = ["scheduler", "default"].find((n) => keys[n]) ?? Object.keys(keys)[0];
    if (name && keys[name]) {
      console.log(`push-scheduler: using secret key "${name}" (${Object.keys(keys).length} available)`);
      return keys[name];
    }
  } catch {
    // Not set or not JSON: use the legacy key below.
  }
  console.log("push-scheduler: using legacy service_role key");
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const supabaseKey = secretKey();

// Private keys authorized to invoke this scheduler endpoint (cron or admin).
// Never accept public anon/publishable keys.
function authorizedCallerSecrets(): string[] {
  const secrets: string[] = [];
  const cronSecret = Deno.env.get("PUSH_SCHEDULER_SECRET") ?? Deno.env.get("CRON_SECRET");
  if (cronSecret) secrets.push(cronSecret);
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    secrets.push(...Object.values(parsed));
  } catch {
    // Not set or not JSON.
  }
  const legacyServiceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacyServiceRole) secrets.push(legacyServiceRole);
  return secrets.filter((k) => typeof k === "string" && k.length > 0);
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

const supabase = createClient(supabaseUrl, supabaseKey);

// VAPID keys for Web Push, from the function's secrets.
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "";
const webPushReady = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
if (webPushReady) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
} else {
  console.error("push-scheduler: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT not set; web push disabled");
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const translations: Record<string, { title: string; body: string }> = {
  en: { title: "New Survey Available", body: "You have a new survey: {title}. Tap here to complete it." },
  fi: { title: "Uusi kysely saatavilla", body: "Sinulla on uusi kysely: {title}. Avaa se tästä." },
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Verify caller presented an authorized private secret (never public anon keys).
    const bearer = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    const presented = req.headers.get("apikey") ?? bearer;
    const allowed = authorizedCallerSecrets();
    const isAuthorized = Boolean(presented) && allowed.some((secret) => timingSafeEqual(presented!, secret));

    if (!isAuthorized) {
      console.warn(`push-scheduler: refused unauthorized call (${allowed.length} secret(s) configured)`);
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nowIso = new Date().toISOString();

    // 0. Expire any overdue 'sent' schedules so compliance stays accurate.
    const { error: expireSentError } = await supabase
      .from("schedules")
      .update({ status: "missed" })
      .eq("status", "sent")
      .lt("expires_at", nowIso);
    if (expireSentError) {
      console.error("push-scheduler: failed to expire overdue sent schedules:", expireSentError);
    }

    // 1. Fetch due pending schedules for ACTIVE participants only.
    const { data: schedules, error } = await supabase
      .from("schedules")
      .select(
        "id, survey_id, participant_id, recurrence, recurrence_end, trigger_time, window_start, window_end, expiry_minutes, expires_at, surveys(title, translations), participants!inner(status, push_token, web_push_subscription, language)"
      )
      .eq("status", "pending")
      .eq("participants.status", "active")
      .lte("trigger_time", nowIso)
      .order("trigger_time", { ascending: true });

    if (error) throw error;
    if (!schedules || schedules.length === 0) {
      return new Response(JSON.stringify({ message: "No pending notifications." }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Processing ${schedules.length} schedule(s)...`);

    // Separate already-expired pending schedules from actionable ones
    const actionableSchedules: typeof schedules = [];
    const expiredPendingIds: string[] = [];
    for (const s of schedules) {
      if (s.expires_at && new Date(s.expires_at).getTime() <= Date.now()) {
        expiredPendingIds.push(s.id);
      } else {
        actionableSchedules.push(s);
      }
    }

    if (expiredPendingIds.length > 0) {
      const { error: expirePendingError } = await supabase
        .from("schedules")
        .update({ status: "missed" })
        .in("id", expiredPendingIds);
      if (expirePendingError) {
        console.error("push-scheduler: failed to mark expired pending schedules:", expirePendingError);
      }
    }

    // Deduplicate concurrent due schedules for the same (participant_id, survey_id),
    // keeping the most recent one and marking older duplicates as missed (not cancelled)
    // only if they are non-recurring, or deferring cleanly.
    const uniqueSchedulesMap = new Map<string, (typeof schedules)[number]>();
    const duplicateScheduleIds: string[] = [];

    // Rows arrive ordered by trigger_time ascending, so a later row is more recent.
    for (const s of actionableSchedules) {
      const key = `${s.participant_id}_${s.survey_id}`;
      const earlier = uniqueSchedulesMap.get(key);
      if (earlier) duplicateScheduleIds.push(earlier.id);
      uniqueSchedulesMap.set(key, s);
    }

    const uniqueSchedules = Array.from(uniqueSchedulesMap.values());

    if (duplicateScheduleIds.length > 0) {
      console.log(`Marking ${duplicateScheduleIds.length} superseded schedule(s) as missed...`);
      // 'missed', not 'cancelled': they were due and unanswered, so they must stay
      // in the compliance denominator (cancelled rows are excluded from it).
      const { error: dupError } = await supabase
        .from("schedules")
        .update({ status: "missed" })
        .in("id", duplicateScheduleIds);
      if (dupError) {
        console.error("push-scheduler: failed to cancel duplicates:", dupError);
      }
    }

    // 2. Claim & send notifications in parallel
    const results = await Promise.allSettled(
      uniqueSchedules.map(async (schedule) => {
        // 2.1 Mark previous unanswered 'sent' instances for this participant+survey as missed
        const { error: missPrevError } = await supabase
          .from("schedules")
          .update({ status: "missed" })
          .eq("participant_id", schedule.participant_id)
          .eq("survey_id", schedule.survey_id)
          .eq("status", "sent");
        if (missPrevError) {
          throw new Error(`Failed to expire previous sent schedule for ${schedule.id}: ${missPrevError.message}`);
        }

        // 2.2 Atomically claim this pending row -> 'sent' BEFORE sending push to prevent
        // duplicate notifications under concurrent cron executions.
        const sentAt = new Date().toISOString();
        const updatePayload: Record<string, unknown> = {
          status: "sent",
          prompted_at: sentAt,
        };
        if (schedule.expiry_minutes && !schedule.expires_at) {
          updatePayload.expires_at = new Date(Date.now() + schedule.expiry_minutes * 60_000).toISOString();
        }

        const { data: claimed, error: claimError } = await supabase
          .from("schedules")
          .update(updatePayload)
          .eq("id", schedule.id)
          .eq("status", "pending")
          .select("id");

        if (claimError) {
          throw new Error(`Failed to claim schedule ${schedule.id}: ${claimError.message}`);
        }
        if (!claimed || claimed.length === 0) {
          // Already claimed by a concurrent invocation
          return { id: schedule.id, success: false, skipped: true };
        }

        const participant = schedule.participants as unknown as {
          push_token?: string | null;
          web_push_subscription?: unknown;
          language?: string | null;
        };
        const survey = schedule.surveys as unknown as {
          title?: string;
          translations?: Record<string, { title?: string }>;
        };
        const lang = participant?.language || "en";
        const surveyTitle = survey?.translations?.[lang]?.title || survey?.title || "Survey";
        const t = translations[lang] || translations["en"];

        const pushTitle = t.title;
        const pushBody = t.body.replace("{title}", surveyTitle);

        let success = false;

        // 2.3 Try Expo Push (native app)
        if (participant?.push_token) {
          try {
            const res = await fetch("https://exp.host/--/api/v2/push/send", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                to: participant.push_token,
                sound: "default",
                priority: "high",
                channelId: "default",
                title: pushTitle,
                body: pushBody,
                data: { surveyId: schedule.survey_id, scheduleId: schedule.id },
              }),
            });
            if (!res.ok) {
              const errText = await res.text();
              throw new Error(`Expo API returned ${res.status}: ${errText}`);
            }
            const json = await res.json().catch(() => null);
            const ticket = json?.data?.status ? json.data : json?.data?.[0];
            const ticketStatus = ticket?.status;
            if (ticketStatus === "error" && ticket?.details?.error === "DeviceNotRegistered") {
              // Dead token: stop trying it so the web push fallback can be used.
              await supabase.from("participants").update({ push_token: null }).eq("id", schedule.participant_id);
            }
            if (ticketStatus === "error") {
              throw new Error(`Expo ticket error: ${json?.data?.message || JSON.stringify(json)}`);
            }
            success = true;
            console.log(`Expo push sent for schedule ${schedule.id}`);
          } catch (e) {
            console.error(`Expo push failed for ${schedule.id}:`, e);
          }
        }

        // 2.4 Try Web Push (PWA)
        if (!success && webPushReady && participant?.web_push_subscription) {
          try {
            const payload = JSON.stringify({
              title: pushTitle,
              body: pushBody,
              surveyId: schedule.survey_id,
              scheduleId: schedule.id,
            });
            await webpush.sendNotification(participant.web_push_subscription, payload, {
              urgency: "high",
              TTL: 86400,
            });
            success = true;
            console.log(`Web push sent for schedule ${schedule.id}`);
          } catch (err: unknown) {
            const e = err as { statusCode?: number; body?: string };
            console.error(`Web push failed for ${schedule.id}:`, e.statusCode, e.body);
            if (e.statusCode === 404 || e.statusCode === 410) {
              // Subscription is gone for good; stop retrying it.
              await supabase
                .from("participants")
                .update({ web_push_subscription: null })
                .eq("id", schedule.participant_id);
            }
          }
        }

        // 2.5 Nothing was delivered: see retry.ts for what happens to the claim.
        if (!success) {
          const expiresAtMs = schedule.expires_at
            ? new Date(schedule.expires_at).getTime()
            : schedule.expiry_minutes
              ? new Date(sentAt).getTime() + schedule.expiry_minutes * 60_000
              : Infinity;
          const nextStatus = statusAfterFailedDelivery(
            Date.now(),
            new Date(schedule.trigger_time).getTime(),
            expiresAtMs
          );
          if (nextStatus) {
            const { error: releaseError } = await supabase
              .from("schedules")
              .update({ status: nextStatus }) // prompted_at stays set: see migration 20261208
              .eq("id", schedule.id)
              .eq("status", "sent");
            if (releaseError) {
              console.error(`push-scheduler: failed to release schedule ${schedule.id}:`, releaseError);
            }
          }
          console.warn(
            `push-scheduler: delivery failed for ${schedule.id}; ${
              nextStatus === "pending" ? "will retry" : nextStatus === "missed" ? "marked missed" : "no more retries, still answerable"
            }`
          );
        }

        return { id: schedule.id, success, skipped: false };
      })
    );

    const successfulCount = results.filter((r) => r.status === "fulfilled" && r.value.success).length;
    const failedCount = results.filter(
      (r) => r.status === "rejected" || (r.status === "fulfilled" && !r.value.success && !r.value.skipped)
    ).length;
    console.log(`Delivered ${successfulCount}/${uniqueSchedules.length} schedules (${failedCount} failed).`);

    return new Response(
      JSON.stringify({
        success: true,
        processed: successfulCount,
        failed: failedCount,
        total: uniqueSchedules.length,
        expired: expiredPendingIds.length,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Critical error in push-scheduler:", error);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
