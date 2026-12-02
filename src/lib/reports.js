// หน้าที่ของไฟล์นี้ โหลดและบันทึกรายงาน รวมทั้งประสานการสร้างร่างจากผลตรวจ
import { FUNCTIONS_URL, supabase } from "./supabase";
import { aiCoverage, buildAiFormDrafts, buildNarrativeFacts, buildOverallAiDraft, buildVerification, humanText, tellsHowReviewed } from "../../supabase/functions/_shared/reportDrafts.js";
export * from "../../supabase/functions/_shared/reportDrafts.js";

const COLUMNS = "*";

export async function fetchReports(applicationId) {
  const { data, error } = await supabase
    .from("application_reports")
    .select(COLUMNS)
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  if (error) {
    console.warn("Reports unavailable:", error.message);
    return { reports: [], unavailable: true };
  }
  return { reports: data, unavailable: false };
}

export async function createReport(applicationId, draft) {
  const { data, error } = await supabase
    .from("application_reports")
    .insert({ application_id: applicationId, ...draft, status: "draft" })
    .select(COLUMNS)
    .single();
  if (error) console.error(error);
  return error ? null : data;
}

// After an AI check has finished, writes the report from it as a DRAFT. Nothing is sent: an administrator has to open the draft,
// read it, change whatever is wrong and press Send. A draft that already came from this same check is not made twice.
// Returns { state: "created" | "exists" | "none", report }.
// Asks the AI service to word the executive summary and the conclusion from the facts of the report. The service checks the answer against
// the facts (no number or decision that is not in them); null means "keep the standard wording".
async function composeReportText(applicationId, facts) {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null;
    const response = await fetch(`${FUNCTIONS_URL}/ai-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ applicationId, action: "compose", facts }),
    });
    const result = await response.json();
    return response.ok && result.ok ? result : null;
  } catch (error) {
    console.warn("The report wording was not written by the AI:", error);
    return null;
  }
}

// The executive summary for this application, in the form of the reference report, for the "Message to the applicant" box of the Return
// dialog. A report draft is used only when its wording was written by the new writer (the older drafts were made with other wording and
// may mention how the check was done); otherwise the summary is built again from the findings of the latest check.
async function ownDraft(app, review) {
  const { reports } = await fetchReports(app.id);
  return (reports ?? []).find(report =>
    report.source === "ai" && !report.verification?.aiFormNumber && report.verification?.aiReviewId === review.id
    && report.verification?.narrative === "written" && report.summary?.trim()
    && ![report.summary, report.verification?.conclusion, report.verification?.summaryPoints].some(tellsHowReviewed));
}

// The summary and the findings that go together (same key points), for the Return dialog and for the report that is sent with it.
export async function returnTextFor(app, review) {
  if (review?.status !== "done" || !review.result) return { summary: "", verification: null };
  const own = await ownDraft(app, review);
  if (own) return { summary: humanText(own.summary.trim()), verification: own.verification };
  const verification = buildVerification(app, review);
  return { summary: humanText(verification.summaryText ?? ""), verification };
}

export async function aiSummaryFor(app, review) {
  return (await returnTextFor(app, review)).summary;
}

export async function createAiDraftReport(app, review, { force = false } = {}) {
  if (review?.status !== "done" || !review.result) return { state: "none", report: null };

  const { reports, unavailable } = await fetchReports(app.id);
  if (unavailable) return { state: "none", report: null };
  const since = new Date(review.finished_at ?? review.started_at ?? 0).getTime();
  const existing = reports.find(report => report.source === "ai" && !report.verification?.aiFormNumber && (
    report.verification?.aiReviewId
      ? report.verification.aiReviewId === review.id
      : new Date(report.created_at).getTime() >= since - 1000
  ));
  if (existing && !force) return { state: "exists", report: existing };

  const { draft, legacyDraft, readNone } = buildOverallAiDraft(app, review);
  if (!readNone) {
    const written = await composeReportText(app.id, buildNarrativeFacts(app, draft.verification, aiCoverage(review)));
    // refused here as well as by the service, so a text that says how the review was done never reaches a report
    if (written && ![written.executive_summary, written.conclusion, ...(written.key_points ?? [])].some(tellsHowReviewed)) {
      const points = (written.key_points ?? []).filter(Boolean);
      const words = ["no", "one", "two", "three", "four", "five", "six"];
      draft.summary = points.length
        ? `${written.executive_summary}\n\nThe ${words[points.length] ?? points.length} point${points.length === 1 ? "" : "s"} that matter${points.length === 1 ? "s" : ""} most ${points.length === 1 ? "is" : "are"}:`
        : written.executive_summary;
      draft.verification = { ...draft.verification, conclusion: written.conclusion, ...(points.length ? { summaryPoints: points.join("\n") } : {}), narrative: "written" };
    }
  }
  const { data, error } = await supabase.from("application_reports").insert(draft)
    .select(COLUMNS)
    .single();
  if (error && (error.code === "PGRST204" || error.code === "42703") && error.message.includes("verification")) {
    if (readNone) return { state: "unreadable", report: null };
    const created = await createReport(app.id, legacyDraft);
    return created ? { state: "created", report: created } : { state: "none", report: null };
  }
  if (error) console.error(error);
  const created = data;
  return created ? { state: "created", report: created } : { state: "none", report: null };
}

export async function createAiFormDrafts(app, review) {
  if (review?.status !== "done" || !review.result) return { reports: [], failed: true };
  const { drafts, unassigned } = buildAiFormDrafts(app, review);
  const fromReview = reports => reports.filter(report =>
    report.verification?.aiReviewId === review.id && report.verification?.aiFormNumber,
  );
  const saved = await fetchReports(app.id);
  if (saved.unavailable) return { reports: [], failed: true };
  let reports = fromReview(saved.reports);
  const pending = drafts.filter(draft => !reports.some(report =>
    report.verification.aiFormNumber === draft.verification.aiFormNumber,
  ));
  if (pending.length) {
    const { data, error } = await supabase.from("application_reports").insert(pending).select(COLUMNS);
    if (error) {
      const refreshed = await fetchReports(app.id);
      reports = fromReview(refreshed.reports);
      const failed = drafts.some(draft => !reports.some(report =>
        report.verification.aiFormNumber === draft.verification.aiFormNumber,
      ));
      if (failed) console.error(error);
      return { reports, failed, unassigned };
    }
    reports = [...reports, ...data];
  }
  return { reports, failed: false, unassigned };
}

function reportDraftFields({ title, summary, items, source, verification }) {
  return { title, summary, items, source, ...(verification && { verification }) };
}

export async function saveReportDraft(id, draft) {
  const { data, error } = await supabase
    .from("application_reports")
    .update({ ...reportDraftFields(draft), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "draft")
    .select(COLUMNS);
  if (error || !data.length) {
    console.error(error);
    return null;
  }
  return data[0];
}

export async function sendReport(id, signature = null, draft) {
  const sentAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("application_reports")
    .update({
      ...(draft && reportDraftFields(draft)),
      status: "sent",
      sent_at: sentAt,
      updated_at: sentAt,
      signature,
    })
    .eq("id", id)
    .eq("status", "draft")
    .select(COLUMNS);
  if (error || !data.length) {
    console.error(error);
    return null;
  }
  return data[0];
}

// Creates and sends the "Corrections required" report for a returned application. Documents carry their `field`, forms carry
// their `form` key, which is how the correction page knows what to ask the applicant for.
// verification: Parts A to C, the conclusion and the appendix of the latest AI check (see buildVerification), sent with the report so the
// applicant sees the same findings. A database that was not updated yet does not know the new argument; then the report is sent without it.
export async function sendCorrectionReport(applicationId, expectedStatus, { docs = [], forms = [], full = false }, message, signature, verification = null) {
  const items = [
    ...docs.map(item => ({ kind: item.missing ? "missing" : "issue", label: item.label, field: item.field, text: item.text, source: "admin" })),
    ...forms.map(item => ({ kind: "issue", label: item.label, form: item.form, text: item.text, source: "admin" })),
    ...(full ? [{ kind: "issue", label: "Full revision", form: "all", text: "Please review and correct your application as described in the message above.", source: "admin" }] : []),
  ];
  const args = { p_application_id: applicationId, p_expected_status: expectedStatus, p_message: message ?? null, p_items: items, p_signature: signature };
  let { data, error } = await supabase.rpc("return_application_for_correction", verification ? { ...args, p_verification: verification } : args);
  if (error && verification && error.code === "PGRST202") ({ data, error } = await supabase.rpc("return_application_for_correction", args));
  if (error) {
    console.error(error);
    return "error";
  }
  return data ? "ok" : "conflict";
}

export async function deleteReportDraft(id) {
  const { data, error } = await supabase.from("application_reports").delete().eq("id", id).select("id");
  if (error || !data.length) console.error(error);
  return !error && Boolean(data?.length);
}

export async function fetchReport(id) {
  const { data, error } = await supabase
    .from("application_reports")
    .select(`${COLUMNS}, fhcb_applications(application_code, form1)`)
    .eq("id", id)
    .maybeSingle();
  if (error) console.error(error);
  return data ?? null;
}

