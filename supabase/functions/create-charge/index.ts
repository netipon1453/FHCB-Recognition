// หน้าที่ของไฟล์นี้ ตรวจใบสมัครและยอดค่าธรรมเนียมก่อนสร้างรายการชำระเงินกับ Omise
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGIN") ?? "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function corsFor(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = allowedOrigins.length ? allowedOrigins.includes(origin) : LOCALHOST.test(origin);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    Vary: "Origin",
  };
  if (allowed) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

const MAX_ATTEMPTS_PER_HOUR = 5;

const STALE_RESERVATION_MINUTES = 10;

type Person = Record<string, unknown>;

const PERSON_FIELDS = [
  "photo",
  "fullName",
  "position",
  "appointmentLetter",
  "jobDescription",
  "educationQualification",
  "educationCertificates",
  "workExperience",
  "trainingHistory",
  "trainingCertificates",
  "tasCertificate",
];

const isFilled = (value: unknown) =>
  typeof value === "string" ? value.trim() !== "" : Array.isArray(value) ? value.length > 0 : value != null;

const countPeople = (list: unknown) =>
  Array.isArray(list)
    ? list.filter(p => p && typeof p === "object" && PERSON_FIELDS.every(k => isFilled((p as Person)[k]))).length
    : 0;

const hasContent = (value: unknown) => Boolean(value && typeof value === "object" && Object.keys(value as object).length);

const REQUIRED_SECTIONS = ["president", "overallInCharge", "shariahAdvisoryBoard", "technicalAuditors", "halalAuditors"];
const ALL_SECTIONS = [...REQUIRED_SECTIONS, "shariahAuditors"];

function form6Problems(form6: Record<string, unknown> | null) {
  if (!form6) return ["Form 6 is not saved yet."];
  const problems: string[] = [];
  for (const key of REQUIRED_SECTIONS) {
    if (!Array.isArray(form6[key]) || (form6[key] as unknown[]).length === 0) problems.push(`${key}: add at least one person.`);
  }
  for (const key of ALL_SECTIONS) {
    const list = Array.isArray(form6[key]) ? (form6[key] as unknown[]) : [];
    const incomplete = list.length - countPeople(list);
    if (incomplete) problems.push(`${key}: ${incomplete} person(s) incomplete.`);
  }
  if (!Array.isArray(form6.scopeOfActivities) || (form6.scopeOfActivities as unknown[]).length === 0) problems.push("No scope chosen.");
  if (!isFilled(form6.signature)) problems.push("No authorised signature.");
  return problems;
}

// The Europe-wide shortcut skips Form 6, so its scopes come from Form 1. Same rule as src/lib/scopes.js.
function europeScopeProblems(form1: Record<string, unknown> | null) {
  const scopes = Array.isArray(form1?.europeScopes) ? (form1!.europeScopes as unknown[]).filter(Boolean) : [];
  if (!scopes.length) return ["Form 1, Europe-wide recognition: choose at least one scope."];
  if (scopes.includes("Others") && !String(form1!.europeOtherScope ?? "").trim()) return ["Form 1, Europe-wide recognition: specify the other scope."];
  return [];
}

function calculateFeeUsd(form1: Record<string, unknown> | null, form6: Record<string, unknown> | null) {
  const europe = form1?.europeWideRecognition === true;

  const pickedScopes = Array.isArray(form6?.scopeOfActivities) ? (form6!.scopeOfActivities as unknown[]).length : 0;

  const europeScopes = Array.isArray(form1?.europeScopes) ? (form1!.europeScopes as unknown[]).length : 0;
  const scopeCount = pickedScopes > 0 ? pickedScopes : europe ? Math.max(1, europeScopes) : 0;

  const halal = countPeople(form6?.halalAuditors);
  const technical = countPeople(form6?.technicalAuditors);

  const scopeFee = scopeCount >= 1 ? 1500 + (scopeCount - 1) * 200 : 0;

  let auditorFee = 0;
  if (halal + technical === 1) auditorFee = 800;
  else if (halal >= 3 && technical >= 3) auditorFee = 500;
  else if (halal >= 2 && technical >= 2) auditorFee = 600;
  else if (halal >= 1 && technical >= 1) auditorFee = 700;

  const europeFee = europe ? 3000 : 0;
  return { scopeCount, scopeFee, auditorFee, europeFee, total: scopeFee + auditorFee + europeFee };
}

// A charge normally gets its result from the webhook. When that never arrives the pending payment keeps the application locked, so
// the applicant or an administrator can have it looked up. A charge the provider still holds as pending is never cancelled here:
// it could still be paid, and a second charge would take the money twice.
// deno-lint-ignore no-explicit-any
async function checkPendingPayment(admin: any, application: { id: string; status: string }) {
  const stamp = () => new Date().toISOString();
  const submit = () => admin.from("fhcb_applications").update({ status: "submitted" }).eq("id", application.id).eq("status", "draft");

  const { data: rows, error } = await admin
    .from("payments")
    .select("id, charge_id, created_at, status")
    .eq("application_id", application.id)
    .in("status", ["pending", "successful"])
    .limit(1);
  if (error) return { status: 500, body: { error: "The payment could not be read" } };
  const payment = rows?.[0];
  if (!payment) return { status: 200, body: { state: "none" } };
  if (payment.status === "successful") {
    if (application.status === "draft") await submit();
    return { status: 200, body: { state: "successful" } };
  }

  if (!payment.charge_id) {
    if (Date.now() - Date.parse(payment.created_at) < STALE_RESERVATION_MINUTES * 60_000) return { status: 200, body: { state: "waiting" } };
    await admin.from("payments").update({ status: "failed", updated_at: stamp() }).eq("id", payment.id).eq("status", "pending").is("charge_id", null);
    return { status: 200, body: { state: "released" } };
  }

  const omiseKey = Deno.env.get("OMISE_SECRET_KEY");
  if (!omiseKey) return { status: 500, body: { error: "Payment is not configured (OMISE_SECRET_KEY missing)" } };

  let charge;
  try {
    const response = await fetch("https://api.omise.co/charges/" + payment.charge_id, {
      headers: { Authorization: "Basic " + btoa(omiseKey + ":") },
    });
    charge = await response.json();
    if (!response.ok || charge.object !== "charge") throw new Error(charge.code ?? String(response.status));
  } catch (failure) {
    console.error("Could not verify charge", payment.charge_id, String(failure));
    return { status: 502, body: { error: "The payment provider could not confirm this payment. Please try again later." } };
  }

  if (charge.status === "pending") return { status: 200, body: { state: "waiting", authorizeUri: charge.authorize_uri ?? null } };

  const { error: updateError } = await admin.from("payments").update({ status: charge.status, updated_at: stamp() }).eq("id", payment.id);
  if (updateError) return { status: 500, body: { error: "The payment result could not be saved" } };
  if (charge.status !== "successful") return { status: 200, body: { state: "failed" } };
  const { error: submitError } = await submit();
  if (submitError) return { status: 500, body: { error: "The payment succeeded but the application could not be submitted" } };
  return { status: 200, body: { state: "successful" } };
}

Deno.serve(async req => {
  const corsHeaders = corsFor(req);

  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Missing authorization" }, 401);

  let body: { action?: unknown; token?: unknown; applicationId?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const { action, token, applicationId } = body;
  const checking = action === "check";
  if (typeof applicationId !== "string" || (!checking && (typeof token !== "string" || !token.startsWith("tokn_")))) {
    return json({ error: "token and applicationId are required" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;

  const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });

  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser(jwt);
  if (userError || !user) return json({ error: "Not signed in" }, 401);

  const { data: application } = await userClient
    .from("fhcb_applications")
    .select("id, application_code, status, form1, form6")
    .eq("id", applicationId)
    .maybeSingle();
  if (!application) return json({ error: "Application not found" }, 404);

  // Row level security lets only the owner and an administrator read the application, so reaching this line is the permission.
  if (checking) {
    const result = await checkPendingPayment(createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), application);
    return json(result.body, result.status);
  }

  if (application.status !== "draft" && application.status !== "submitted") {
    return json({ error: "This application can no longer be paid" }, 409);
  }

  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const omiseKey = Deno.env.get("OMISE_SECRET_KEY");
  if (!omiseKey) return json({ error: "Payment is not configured (OMISE_SECRET_KEY missing)" }, 500);

  // The bank sends the customer back to the site they paid from. That origin is only ever one the CORS list above allows, so it cannot be
  // an arbitrary address; APP_URL is the fallback (for example a call without an Origin header).
  const siteUrl = corsHeaders["Access-Control-Allow-Origin"] || Deno.env.get("APP_URL") || "";
  if (!siteUrl) return json({ error: "Payment is not configured (APP_URL missing)" }, 500);

  const currency = (Deno.env.get("PAYMENT_CURRENCY") ?? "usd").toLowerCase();
  const rate = currency === "usd" ? 1 : Number(Deno.env.get("USD_RATE"));
  if (!(rate > 0)) return json({ error: "Payment is not configured (USD_RATE missing)" }, 500);

  const { data: mine } = await admin.from("fhcb_applications").select("id").eq("user_id", user.id);
  const { count: recentAttempts } = await admin
    .from("payments")
    .select("id", { count: "exact", head: true })
    .in(
      "application_id",
      (mine ?? []).map(a => a.id),
    )
    .gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((recentAttempts ?? 0) >= MAX_ATTEMPTS_PER_HOUR) {
    return json({ error: "Too many payment attempts. Please try again later." }, 429);
  }

  await admin
    .from("payments")
    .update({ status: "failed", updated_at: new Date().toISOString() })
    .eq("application_id", application.id)
    .eq("status", "pending")
    .is("charge_id", null)
    .lt("created_at", new Date(Date.now() - STALE_RESERVATION_MINUTES * 60_000).toISOString());

  const { data: reservation, error: reserveError } = await admin
    .from("payments")
    .insert({ application_id: application.id, amount_satang: 0, currency, method: "card", status: "pending" })
    .select("id")
    .single();
  if (reserveError || !reservation) {
    if (reserveError?.code === "23505") {
      const { data: paid } = await admin
        .from("payments")
        .select("id")
        .eq("application_id", application.id)
        .eq("status", "successful")
        .limit(1);
      return json(
        {
          error: paid?.length
            ? "This application is already paid"
            : "A payment for this application is already in progress",
        },
        409,
      );
    }
    console.error("Could not reserve payment", reserveError?.message);
    return json({ error: "Could not start the payment" }, 500);
  }

  const releaseReservation = () =>
    admin.from("payments").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", reservation.id);

  const { data: locked } = await admin
    .from("fhcb_applications")
    .select("form1, form6")
    .eq("id", application.id)
    .maybeSingle();
  const fee = calculateFeeUsd(locked?.form1 ?? null, locked?.form6 ?? null);

  // Same rule as src/lib/fees.js: without the Europe-wide shortcut, Form 6 must be complete before anything is charged.
  const europeShortcut = (locked?.form1 as Record<string, unknown> | null)?.europeWideRecognition === true && !hasContent(locked?.form6);
  const problems = europeShortcut ? europeScopeProblems(locked?.form1 ?? null) : form6Problems(locked?.form6 ?? null);
  if (problems.length) {
    await releaseReservation();
    return json({ error: `The application is not complete: ${problems.join(" ")}` }, 400);
  }

  if (fee.total <= 0) {
    await releaseReservation();
    return json({ error: "No scope found on this application. Please save Form 6 first." }, 400);
  }

  const amount = Math.round(fee.total * rate * 100);

  const form = new URLSearchParams({
    amount: String(amount),
    currency,
    card: token as string,
    description: "FHCB application " + application.application_code,
    return_uri: siteUrl + "/dashboard?payment=return&application=" + encodeURIComponent(applicationId),
    "metadata[application_id]": application.id,
    "metadata[user_id]": user.id,
    "metadata[fee_usd]": String(fee.total),
  });

  let charge;
  try {
    const omiseResponse = await fetch("https://api.omise.co/charges", {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(omiseKey + ":"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });
    charge = await omiseResponse.json();
  } catch (error) {
    console.error("Could not reach Omise", String(error));
    await releaseReservation();
    return json({ error: "Could not reach the payment provider. Please try again." }, 502);
  }

  if (charge.object === "error") {
    console.error("Omise error", charge.code, charge.message);
    await releaseReservation();
    return json({ error: charge.message ?? "The payment was rejected" }, 400);
  }

  const { error: updateError } = await admin
    .from("payments")
    .update({
      charge_id: charge.id,
      amount_satang: amount,
      currency,
      ...(typeof charge.card?.name === "string" && charge.card.name.trim() ? { cardholder_name: charge.card.name.trim() } : {}),
      status: charge.status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", reservation.id);
  if (updateError) {
    console.error("Could not record payment", charge.id, updateError.message);
    return json({ error: "Charge created but could not be recorded", chargeId: charge.id }, 500);
  }

  if (charge.status === "successful") {
    await admin
      .from("fhcb_applications")
      .update({ status: "submitted" })
      .eq("id", application.id)
      .eq("status", "draft");
  }

  return json({
    status: charge.status,
    authorizeUri: charge.authorize_uri ?? null,
    failureMessage: charge.failure_message ?? null,
  });
});
