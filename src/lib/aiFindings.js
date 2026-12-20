// หน้าที่ของไฟล์นี้ สรุปผลตรวจ AI และจัดข้อที่พบเข้าฟอร์มที่เกี่ยวข้อง
import { isReviewerNote, reportWording } from "../../supabase/functions/_shared/reportCicot.js";

// What the AI check of an application says, for the one-line summary above the forms and for the suggestions inside each form.

export function countAiPoints(result) {
  if (!result) return 0;
  return (
    (result.documents ?? []).reduce((sum, doc) => sum + (doc.issues?.length ?? 0), 0) +
    (result.cross?.length ?? 0) +
    (result.forms?.length ?? 0) +
    (result.missing?.length ?? 0)
  );
}

// tone: "idle", "busy", "waiting", "failed", "found" or "done"
// A "running" check is only really running while this page asked for it, or while its worker still holds it (lease_until).
export function aiSummary(review, checking = false, now = Date.now()) {
  const paused = Boolean(review?.paused_at);
  const running = review?.status === "running" || review?.status === "queued";
  if (review?.status === "failed") return { tone: "failed", text: "The check stopped" };
  if (running && paused) return { tone: "waiting", text: "Paused" };
  if (running || checking) {
    const done = review?.result?.documents?.length ?? 0;
    const total = review?.result?.total;
    const progress = total && running ? ` · ${done} of ${total}` : "";
    const working = checking || Date.parse(review?.lease_until ?? "") > now;
    return working ? { tone: "busy", text: `Checking documents${progress}` } : { tone: "waiting", text: `Waiting to continue${progress}` };
  }
  if (review?.status === "done") {
    const points = countAiPoints(review.result);
    return points ? { tone: "found", text: `${points} point(s) to look at` } : { tone: "done", text: "No points found" };
  }
  return { tone: "idle", text: "Not run yet" };
}

// { formNo: [{ key, label, reason }] }: points about a form's documents and about its answers. Only a finished check counts.
// The keys of document points are the ones already saved with form reviews, so a point stays "added" after a reload.
export function aiFindingsByForm(review, docs, formOf) {
  const byForm = {};
  if (review?.status !== "done") return byForm;
  const add = (no, item) => (byForm[no] ??= []).push(item);

  for (const doc of review.result?.documents ?? []) {
    if (!doc.readable || !doc.issues?.length) continue;
    const forms = new Set(docs.filter(file => file.name === doc.file).map(formOf));
    // the key keeps the place of the issue in the check; a note meant for the reviewer is not offered as a reason for the applicant
    for (const no of forms) doc.issues.forEach((issue, index) => isReviewerNote(issue) || add(no, { key: `ai:${doc.file}:${index}`, label: doc.label, reason: reportWording(issue) }));
  }
  for (const point of review.result?.forms ?? []) {
    add(point.form, { key: `aiform:${point.title}:${point.detail ?? ""}`, label: point.title, reason: point.detail || point.title });
  }
  return byForm;
}

// A finished check with nothing at all to look at, which covers the application as it is now. It can stand in for marking the six
// forms by hand. Anything doubtful (a point, a file not read, a file not covered, a later submission) means the forms are needed.
export function aiPassed(review, app) {
  if (review?.status !== "done" || !review.result || countAiPoints(review.result)) return false;
  if (review.result.formReads?.some(read => read.failed)) return false;
  const documents = review.result.documents ?? [];
  if (documents.some(doc => doc.failed || doc.readable !== true || doc.verdict !== "ok")) return false;

  const uploads = uploadsOf(app);
  const checked = new Set(documents.map(doc => doc.file));
  if (!uploads.length || documents.length < uploads.length || uploads.some(upload => !checked.has(upload.name))) return false;
  return isReviewCurrent(review, app);
}

// Should the AI panel jump to the report draft? Only for a check this page watched from running to finished, and never for one that was
// part of a queue of several applications. watch: what was seen so far (or null). Returns { watch, open: the report id or null }.
export function followCheck(watch, review, reports, queued = false) {
  if (review?.status === "running" || review?.status === "queued") {
    return { watch: { id: review.id, queued: queued || Boolean(watch?.id === review.id && watch.queued) }, open: null };
  }
  if (!watch || review?.status !== "done" || review.id !== watch.id) return { watch: null, open: null };
  if (watch.queued) return { watch: null, open: null };
  const overall = (reports ?? []).find(report => report.verification?.aiReviewId === review.id && !report.verification.aiFormNumber);
  return overall ? { watch: null, open: overall.id } : { watch, open: null };
}

// Every file of the application, in the order the check goes through them.
export const uploadsOf = app => [1, 2, 3, 4, 5, 6].flatMap(no => app.data?.[`f${no}`]?.uploads ?? []);

// A finished check made after the applicant last sent the application in.
export function isReviewCurrent(review, app) {
  if (review?.status !== "done") return false;
  const submissions = (app.alerts ?? []).filter(alert => alert.kind === "submitted" || alert.kind === "corrected").map(alert => alert.time);
  const lastSubmitted = Math.max(app.submittedAt ?? 0, ...submissions);
  return Date.parse(review.finished_at ?? "") > lastSubmitted;
}
