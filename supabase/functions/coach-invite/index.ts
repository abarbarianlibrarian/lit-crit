// Coach invites (Dec 4, 2026): a coach invites a student by email from the Coach page (assets/coach.js).
//
// POST {email} sends a new invite; POST {id} sends an unanswered invite again. The coach's Supabase access
// token goes in the Authorization header. The function checks that the caller's profile says coach, saves
// the invite in public.coach_invites (good for 14 days; resending restarts the 14 days) and emails the student
// a link to the Account page, where they accept or decline (supabase/coaches.sql: accept_coach_invite).
// Limits: 40 emails a day per coach; the same invite at most once an hour.
//
// Sends through Gmail (the same account as the password-reset emails) on port 465. Needs the Edge Function
// secrets SMTP_USER (the Gmail address) and SMTP_PASS (a Gmail app password). Without them it answers
// "Invite emails aren't set up yet." SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deployed with verify_jwt off because it checks the account itself.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const SITE = "https://abarbarianlibrarian.github.io/lit-crit/";
const SITE_NAME = "Literary Criticism";
const PER_DAY = 40;
const ALLOWED_ORIGINS = ["https://abarbarianlibrarian.github.io", "http://localhost:8765"];

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SMTP_USER = Deno.env.get("SMTP_USER") || "";
const SMTP_PASS = Deno.env.get("SMTP_PASS") || "";

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
  };
}
function reply(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
}
function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

function message(coachEmail: string, school: string, expires: Date) {
  const link = SITE + "account/?coach-invite=1#coaches";
  const who = coachEmail + (school ? ` (${school})` : "");
  const until = expires.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" });
  const text = `${who} invited you to share your progress on the ${SITE_NAME} study site.

Your UIL Literary Criticism coach would like to follow your practice: test and timed mock scores, weak areas, flashcard progress and essays. They can look, but they can't change anything.

See the invite: ${link}

The link opens your Account page, where you accept or decline. No account yet? Create one with this email address and the invite will be waiting.

This invite expires on ${until}. If you don't know this coach, ignore this email: nothing is shared unless you accept. You can remove a coach from your Account page at any time.`;
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;color:#1f1c17;background:#fbf8f2">
<p style="font-size:18px;font-weight:600;margin:0 0 18px"><span style="color:#8c2f1f">¶</span> ${SITE_NAME}</p>
<h1 style="font-size:24px;font-weight:500;margin:0 0 14px">${esc(who)} invited you to share your progress</h1>
<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">Your UIL Literary Criticism coach would like to follow your practice on the study site: test and timed mock scores, weak areas, flashcard progress and essays. They can look, but they can't change anything.</p>
<p style="margin:22px 0"><a href="${link}" style="font-family:Arial,sans-serif;font-weight:600;font-size:15px;background:#8c2f1f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">See the invite</a></p>
<p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#5d564b">The button opens your Account page, where you accept or decline. No account yet? Create one with this email address and the invite will be waiting.</p>
<p style="font-family:Arial,sans-serif;font-size:13px;line-height:1.6;color:#5d564b;border-top:1px solid #e4ddcf;padding-top:12px">This invite expires on ${esc(until)}. If you don't know this coach, ignore this email: nothing is shared unless you accept. You can remove a coach from your Account page at any time.</p>
</div>`;
  return { subject: "Your coach wants to see your Lit Crit progress", text, html };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply(origin, 405, { error: "Use POST." });

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data: who } = jwt.split(".").length === 3 ? await db.auth.getUser(jwt) : { data: null };
  const user = who?.user;
  if (!user) return reply(origin, 401, { error: "Please sign in again." });

  const { data: prof } = await db.from("profiles").select("role, school").eq("user_id", user.id).maybeSingle();
  if (prof?.role !== "coach") return reply(origin, 403, { error: "Only coach accounts can send invites. Set your role to Coach on your Account page." });
  if (!SMTP_USER || !SMTP_PASS) return reply(origin, 503, { error: "Invite emails aren't set up yet." });

  let body: { email?: string; id?: string };
  try { body = await req.json(); } catch { return reply(origin, 400, { error: "Invalid request." }); }

  // Daily limit: emails sent by this coach in the last 24 hours.
  const since = new Date(Date.now() - 86400000).toISOString();
  const { data: recent } = await db.from("coach_invites").select("send_count, last_sent_at").eq("coach_id", user.id).gte("last_sent_at", since);
  if ((recent || []).length >= PER_DAY) return reply(origin, 429, { error: "You've sent a lot of invites today. Please try again tomorrow." });

  const expires = new Date(Date.now() + 14 * 86400000);
  let invite: { id: string; email: string; last_sent_at: string | null; send_count: number } | null = null;
  if (body.id) {
    const { data } = await db.from("coach_invites").select("id, email, last_sent_at, send_count")
      .eq("id", String(body.id)).eq("coach_id", user.id).maybeSingle();
    if (!data) return reply(origin, 404, { error: "That invite was answered or cancelled." });
    if (data.last_sent_at && Date.now() - Date.parse(data.last_sent_at) < 3600000) {
      return reply(origin, 429, { error: "That invite was sent less than an hour ago." });
    }
    invite = data;
  } else {
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) return reply(origin, 400, { error: "That doesn't look like an email address." });
    if (email === (user.email || "").toLowerCase()) return reply(origin, 400, { error: "That's your own email address." });
    const { data: existing } = await db.from("coach_invites").select("id, email, last_sent_at, send_count")
      .eq("coach_id", user.id).eq("email", email).maybeSingle();
    if (existing?.last_sent_at && Date.now() - Date.parse(existing.last_sent_at) < 3600000) {
      return reply(origin, 429, { error: "You invited that address less than an hour ago." });
    }
    if (existing) invite = existing;
    else {
      const { data: made, error } = await db.from("coach_invites").insert({ coach_id: user.id, email, expires_at: expires.toISOString() })
        .select("id, email, last_sent_at, send_count").single();
      if (error || !made) return reply(origin, 500, { error: "Couldn't save the invite. Please try again." });
      invite = made;
    }
  }

  const mail = message(user.email || "Your coach", (prof.school || "").slice(0, 120), expires);
  try {
    const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASS } });
    await transport.sendMail({ from: `"${SITE_NAME}" <${SMTP_USER}>`, to: invite.email, replyTo: user.email || undefined,
                               subject: mail.subject, text: mail.text, html: mail.html });
  } catch (e) {
    console.error("send failed", e instanceof Error ? e.message : e);
    return reply(origin, 502, { error: "The invite was saved but the email couldn't be sent. Try Resend in a minute." });
  }
  await db.from("coach_invites").update({ last_sent_at: new Date().toISOString(), send_count: invite.send_count + 1,
                                           expires_at: expires.toISOString() }).eq("id", invite.id);
  return reply(origin, 200, { ok: true, id: invite.id, email: invite.email });
});
