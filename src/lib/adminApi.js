// หน้าที่ของไฟล์นี้ อ่านข้อมูลแอดมินจาก Supabase และประสานคำสั่งเปลี่ยนสถานะและตรวจเอกสาร
import { roundsUsedBy } from "./reviewStages.js";
import { fetchNotes } from "./notes";
import { OPEN_STATUSES } from "./onsite";
import { FUNCTIONS_URL, supabase } from "./supabase";

const DB_TO_UI = {
  submitted: "pending",
  under_review: "review",
  needs_correction: "correction",
  onsite_pending: "onsite",
  onsite_failed: "onsite_failed",
  approved: "approved",
  rejected: "rejected",
};
export const isPendingReview = status => status === "pending" || status === "review";
export const UI_TO_DB = {
  pending: "submitted",
  review: "under_review",
  correction: "needs_correction",
  onsite: "onsite_pending",
  onsite_failed: "onsite_failed",
  approved: "approved",
  rejected: "rejected",
};
export const STATUS_LABEL = {
  pending: "Pending review",
  review: "Pending review",
  correction: "Needs correction",
  onsite: "Awaiting on-site assessment",
  onsite_failed: "On-site failed · reassessment needed",
  approved: "Approved",
  rejected: "Rejected",
};

function collectDocs(row) {
  return [row.form1, row.form2, row.form3, row.form4, row.form5, row.form6].flatMap(form =>
    (form?.uploads || []).map(({ field, name, path }) => ({ field, name, path })),
  );
}

const first = value => (Array.isArray(value) ? value[0] : value) ?? null;

function describePayment(payments) {
  const list = payments || [];
  const paid = list.find(p => p.status === "successful");
  if (paid) {
    const amount = `${String(paid.currency).toUpperCase()} ${(paid.amount_satang / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    return {
      label: "Paid",
      amount,
      paidAt: date(paid.created_at),
      paid: true,
      currency: String(paid.currency).toUpperCase(),
      value: paid.amount_satang / 100,
      time: new Date(paid.created_at).getTime(),
    };
  }
  if (list.some(p => p.status === "pending"))
    return { label: "Awaiting verification", amount: "", paidAt: "", paid: false, time: null };
  return { label: list.length ? "Failed" : "Not paid", amount: "", paidAt: "", paid: false, time: null };
}

const text = value => (value === null || value === undefined || value === "" ? "" : String(value));
const date = value => new Date(value).toLocaleDateString("en-GB");
const dateTime = value =>
  new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const statusName = dbStatus => (dbStatus === "draft" ? "Draft" : (STATUS_LABEL[DB_TO_UI[dbStatus]] ?? dbStatus));

// One list of everything that happened to an application, newest first: the steps (status changes, payment, appointments, reports,
// certificates) and the officers' notes. A note written while deciding carries the status it led to.
function buildHistory(row, payment) {
  const entries = [{ time: new Date(row.created_at).getTime(), action: "Application created", officer: "Applicant", kind: "step" }];

  if (payment.paid) {
    entries.push({ time: payment.time, action: `Payment received (${payment.amount})`, officer: "Applicant", kind: "step" });
  }

  const events = row.events || [];
  entries.push(...(row.extraHistory || []).map(item => ({ ...item, kind: "step" })));
  events.forEach(event => {
    if (isPendingReview(DB_TO_UI[event.from_status]) && isPendingReview(DB_TO_UI[event.to_status])) return;
    const change = `${statusName(event.from_status)} → ${statusName(event.to_status)}`;
    entries.push({
      time: new Date(event.created_at).getTime(),
      // the message written for the applicant stays with the step; the officer's own reason is a separate entry below
      action: event.note ? `${change} — “${event.note}”` : change,
      officer: event.actor_email ?? "System",
      kind: "status",
    });
  });
  (row.noteEntries || []).forEach(note => {
    entries.push({
      time: new Date(note.created_at).getTime(),
      action: note.to_status ? `Reason for ${statusName(note.to_status)}` : "Note",
      body: note.body,
      officer: note.author_email ?? "Earlier note",
      kind: note.to_status ? "reason" : "note",
    });
  });

  if (!events.length && row.reviewed_at) {
    entries.push({
      time: new Date(row.reviewed_at).getTime(),
      action: `Status: ${statusName(row.status)}`,
      officer: "Reviewer",
      kind: "status",
    });
  }

  return entries
    .sort((a, b) => b.time - a.time)
    .map(({ time, action, officer, kind, body }) => ({
      time,
      date: dateTime(time),
      action,
      body,
      officer,
      kind,
    }));
}

// One notification for every time the applicant sent the application in. Changes made in a single database transaction (seeded or
// restored data) share the same time, so a number is added to the later ones: the id is the key of the list and of the "read" mark,
// and ids that were already unique stay as they were.
function submittedAlerts(row) {
  const used = new Map();
  return (row.events || [])
    .filter(event => event.to_status === "submitted")
    .sort((a, b) => Number(a.from_status === "needs_correction") - Number(b.from_status === "needs_correction"))
    .map(event => {
      const base = `${row.id}:submitted:${event.created_at}`;
      const count = (used.get(base) ?? 0) + 1;
      used.set(base, count);
      const corrected = event.from_status === "needs_correction";
      return {
        id: count === 1 ? base : `${base}:${count}`,
        time: new Date(event.created_at).getTime(),
        kind: corrected ? "corrected" : "submitted",
        text: corrected ? "Corrections sent back" : "New application",
      };
    });
}

// The latest AI check of an application, once it has ended: finished (the report drafts wait for an administrator) or broken off by a fault.
export function aiAlerts(row) {
  const review = row.aiReview;
  if (!review?.finished_at) return [];
  const failed = review.status === "failed";
  // ended on purpose: by an administrator, or because a newer submission replaced it
  if (failed && /stopped by an administrator|corrected application|no longer eligible/i.test(review.error ?? "")) return [];
  // the bell has room for the two numbers that decide what to open first, not for the whole summary line
  const counts = /Checked (\d+) files.*?(\d+) with problems/.exec(review.summary ?? "");
  return [{
    id: `${row.id}:ai:${review.id}`,
    reviewId: review.id,
    time: new Date(review.finished_at).getTime(),
    kind: failed ? "ai_failed" : "ai",
    text: failed ? "AI check stopped with an error" : "AI check finished · report draft ready",
    detail: !failed && counts ? `${counts[2]} of ${counts[1]} files with problems` : "",
  }];
}

function mapRow(row) {
  const f1 = row.form1 || {};
  const f2 = row.form2 || {};
  const f6 = row.form6 || {};
  const payment = describePayment(row.payments);

  const submittedAt = payment.time ?? new Date(row.updated_at).getTime();
  const submitted = new Date(submittedAt);
  const reviewedAt = row.reviewed_at ? new Date(row.reviewed_at).getTime() : null;

  return {
    id: row.id,
    ref: row.application_code,
    org: text(f1.company_name) || "(no name)",
    type: text(f1.organisation_type),
    country: text(f1.country),
    contact: text(f1.contact_person),
    phone: text(f1.phone),
    email: text(f1.email),
    website: text(f1.website),
    address: [f2.house_number, f2.street_road, f2.city, f2.state_province, f2.postal_code, f2.country]
      .filter(Boolean)
      .join(", "),
    submitted: date(submittedAt),
    submittedAt,
    reviewedAt,
    month: submitted.getFullYear() === new Date().getFullYear() ? submitted.getMonth() : -1,
    updatedAt: submittedAt,

    processingDays: reviewedAt ? Math.max(0, Math.round((reviewedAt - submittedAt) / 86400000)) : null,
    status: DB_TO_UI[row.status],
    forms: [row.form1, row.form2, row.form3, row.form4, row.form5, row.form6].map(f => Boolean(f && Object.keys(f).length)),

    data: { f1, f2, f3: row.form3 || {}, f4: row.form4 || {}, f5: row.form5 || {}, f6 },
    docs: collectDocs(row),

    message: text(row.review_note),
    payment,
    history: buildHistory(row, payment),
    // what the applicant did that the team should notice: shown in the bell of the admin pages
    alerts: [
      ...submittedAlerts(row),
      ...(row.appointmentReplies || []).map(item => ({
        id: `${row.id}:appointment:${item.round}:${item.responded_at}`,
        time: new Date(item.responded_at).getTime(),
        kind: "appointment",
        text: "Replied about the on-site visit",
        detail: item.scheduled_at ? dateTime(item.scheduled_at) : "",
      })),
      ...aiAlerts(row),
      ...(payment.paid ? [{ id: `${row.id}:paid`, time: payment.time, kind: "paid", text: "Payment received", detail: payment.amount }] : []),
    ],
    noteCount: (row.noteEntries || []).length,
    latestNote: (row.noteEntries || [])[0] ?? null,
  };
}

export async function fetchApplications() {
  const { data, error } = await supabase
    .from("fhcb_applications")
    .select("*, payments(status, amount_satang, currency, created_at)")
    .neq("status", "draft")
    .order("updated_at", { ascending: false });
  if (error) throw error;

  const { notes: noteList } = await fetchNotes();
  const notesById = {};
  noteList.forEach(note => (notesById[note.application_id] ??= []).push(note));

  const { data: events, error: eventsError } = await supabase
    .from("application_events")
    .select("application_id, from_status, to_status, note, actor_email, created_at");
  if (eventsError) console.warn("Status history unavailable:", eventsError.message);
  const eventsById = {};
  (events || []).forEach(event => (eventsById[event.application_id] ??= []).push(event));

  const { data: aiReviews, error: aiError } = await supabase
    .from("ai_reviews")
    .select("id, application_id, status, finished_at, error, summary:result->>summary")
    .in("status", ["done", "failed"])
    .order("finished_at", { ascending: true });
  if (aiError) console.warn("AI checks unavailable:", aiError.message);
  // ordered oldest first, so the newest one of each application is the one that stays
  const aiById = Object.fromEntries((aiReviews || []).map(item => [item.application_id, item]));

  const { data: certificates, error: certificatesError } = await supabase
    .from("application_certificates")
    .select("id, application_id, kind, number, issued_at, expires_at, remark, reissued")
    .order("issued_at", { ascending: true });
  if (certificatesError) console.warn("Certificates unavailable:", certificatesError.message);
  const certificatesById = {};
  (certificates || []).forEach(item => (certificatesById[item.application_id] ??= []).push(item));

  const { data: appointments, error: appointmentsError } = await supabase
    .from("onsite_appointments")
    .select("application_id, round, status, result, scheduled_at, created_at, responded_at, updated_at, sent_at");
  if (appointmentsError) console.warn("Appointments unavailable:", appointmentsError.message);
  const appointmentList = appointments || [];
  // How the on-site assessment went so far: the number of rounds and the latest one (used by the Excel export).
  const inspectionById = {};
  appointmentList
    .filter(item => item.status !== "cancelled")
    .forEach(item => {
      const entry = (inspectionById[item.application_id] ??= { rounds: 0, last: null });
      entry.rounds += 1;
      if (!entry.last || item.round > entry.last.round) entry.last = item;
    });
  const appointmentById = Object.fromEntries(
    appointmentList.filter(item => OPEN_STATUSES.includes(item.status)).map(item => [item.application_id, item]),
  );

  const { data: reports, error: reportsError } = await supabase.from("application_reports").select("application_id, title, sent_at");
  if (reportsError) console.warn("Reports unavailable:", reportsError.message);

  // Everything that is not a status change but belongs in the application's history.
  const extrasById = {};
  const addExtra = (id, time, action, officer) => (extrasById[id] ??= []).push({ time: new Date(time).getTime(), action, officer });
  appointmentList.forEach(item => {
    addExtra(item.application_id, item.created_at, `On-site round ${item.round}: appointment started`, "On-site scheduling");
    if (item.scheduled_at) {
      addExtra(
        item.application_id,
        item.responded_at ?? item.created_at,
        `On-site round ${item.round}: date confirmed for ${dateTime(item.scheduled_at)}`,
        "On-site scheduling",
      );
    }
    if (item.status === "cancelled") addExtra(item.application_id, item.updated_at, `On-site round ${item.round}: appointment cancelled`, "On-site scheduling");
  });
  (reports || []).forEach(item => addExtra(item.application_id, item.sent_at, `Report sent to the applicant: ${item.title}`, "Administrator"));
  (certificates || []).forEach(item => {
    const label = item.kind === "full" ? "Full" : "Provisional";
    const times = (item.reissued || []).map(entry => new Date(entry.at).getTime());
    // the first issue is the automatic one; the date shown on the certificate is that of the latest re-issue
    const firstIssue = times.length ? Math.min(...times) - 1 : new Date(item.issued_at).getTime();
    addExtra(item.application_id, firstIssue, `${label} certificate issued: ${item.number}`, "System");
    (item.reissued || []).forEach(entry => addExtra(item.application_id, entry.at, `${label} certificate re-issued: ${item.number}`, entry.by || "Administrator"));
  });

  // an applicant answering an on-site offer (they picked a date or asked for others)
  const repliesById = {};
  appointmentList.filter(item => item.responded_at && item.status !== "cancelled").forEach(item => (repliesById[item.application_id] ??= []).push(item));

  return data.map(row => ({
    ...mapRow({ ...row, noteEntries: notesById[row.id], events: eventsById[row.id], extraHistory: extrasById[row.id], appointmentReplies: repliesById[row.id], aiReview: aiById[row.id] }),
    certificates: certificatesById[row.id] ?? [],
    appointment: appointmentById[row.id] ?? null,
    inspection: inspectionById[row.id] ?? { rounds: 0, last: null },
    roundsUsed: roundsUsedBy(appointmentList.filter(item => item.application_id === row.id)),
  }));
}

// Returns "ok", "conflict" (someone else changed the application first) or "error".
export async function updateStatus(id, uiStatus, message, expectedUiStatus) {
  const changes = { status: UI_TO_DB[uiStatus] };
  if (message !== undefined) changes.review_note = message || null;

  let query = supabase.from("fhcb_applications").update(changes).eq("id", id);
  if (expectedUiStatus) query = query.eq("status", UI_TO_DB[expectedUiStatus]);
  const { data, error } = await query.select("id");
  if (error) {
    console.error(error);
    return "error";
  }
  return data.length ? "ok" : "conflict";
}

export async function saveMessage(id, message) {
  const { data, error } = await supabase
    .from("fhcb_applications")
    .update({ review_note: message || null })
    .eq("id", id)
    .select("id");
  if (error || !data.length) {
    console.error(error);
    return false;
  }
  return true;
}

export async function signedDocUrl(path, seconds = 3600) {
  const { data, error } = await supabase.storage.from("documents").createSignedUrl(path, seconds);
  if (error) {
    console.error(error);
    return null;
  }
  return data.signedUrl;
}

export async function openDoc(path) {
  const url = await signedDocUrl(path, 120);
  if (url) window.open(url, "_blank", "noopener");
}

export function watchPayments(onPayment) {
  const channel = supabase
    .channel("admin-payments")
    .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, payload => onPayment(payload.new))
    .subscribe();
  return () => supabase.removeChannel(channel);
}

export async function fetchLatestAiReview(applicationId, reviewId) {
  let query = supabase
    .from("ai_reviews")
    .select("*")
    .eq("application_id", applicationId);
  if (reviewId) query = query.eq("id", reviewId);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("AI reviews unavailable:", error.message);
    return { review: null, unavailable: true };
  }
  return { review: data, unavailable: false };
}

// The e-mail table exists only once the e-mail script was run. When it is missing, ask once and then stop asking, so the console is
// not filled with 404s every few seconds.
let emailTableMissing = false;
export async function fetchEmailFailureCount() {
  if (emailTableMissing) return null;
  // not sent: it failed with an error, or nobody has even tried it for a quarter of an hour
  const waiting = new Date(Date.now() - 15 * 60_000).toISOString();
  const { count, error } = await supabase.from("email_outbox").select("id", { count: "exact", head: true })
    .is("sent_at", null).or(`error.not.is.null,and(attempts.eq.0,created_at.lt.${waiting})`);
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01" || /not find the table|does not exist/i.test(error.message ?? "")) emailTableMissing = true;
    return null;
  }
  return count;
}

// Asks the database to send the oldest unsent mails again. Resolves to the number queued.
export async function resendUnsentEmails() {
  const { data, error } = await supabase.rpc("resend_unsent_emails");
  if (!error) return { queued: data };
  console.error(error);
  if (error.code === "PGRST202") return { message: "Sending again is not available yet: the database has to be updated." };
  return { message: "The emails could not be queued. Please try again." };
}

// "after" asks for another check of an application that already has one: the id of the latest check the administrator saw.
export async function runAiReview(applicationId, after) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { state: "error", message: "You are signed out." };

  // Checking an application that was already decided or sent back only keeps the AI model busy for nothing.
  const { data: current } = await supabase.from("fhcb_applications").select("status").eq("id", applicationId).maybeSingle();
  if (current && !["submitted", "under_review"].includes(current.status)) return { state: "skipped" };

  try {
    const response = await fetch(`${FUNCTIONS_URL}/ai-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ applicationId, ...(after && { after }) }),
    });
    const result = await response.json();
    if (!response.ok) return { state: "error", message: result.error || "Could not run the AI check.", retryable: response.status >= 500 || response.status === 429 };
    if (result.status === "failed") return { state: "failed", message: result.error };
    if (result.status === "skipped") return { state: "skipped" };
    if (result.status === "paused" || result.status === "stopped") return { state: result.status };
    return { state: result.done ? "done" : "more", busy: Boolean(result.busy), reviewId: result.reviewId };
  } catch (error) {
    console.error(error);
    return { state: "error", message: "Could not reach the AI service.", retryable: true };
  }
}

// Pause, resume or stop the check of an application. Pausing keeps what was checked; stopping ends this check.
export async function controlAiReview(applicationId, action) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ok: false, message: "You are signed out." };
  try {
    const response = await fetch(`${FUNCTIONS_URL}/ai-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ applicationId, action }),
    });
    const result = await response.json();
    if (!response.ok) {
      const missingColumn = /paused_at/.test(result.error || "");
      return { ok: false, message: missingColumn ? "Pause needs the database update (supabase-schema.sql)." : result.error || "Could not do that." };
    }
    return { ok: true, status: result.status };
  } catch (error) {
    console.error(error);
    return { ok: false, message: "Could not reach the AI service." };
  }
}
