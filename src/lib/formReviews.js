// หน้าที่ของไฟล์นี้ จัดเก็บสถานะการตรวจรายฟอร์มเพื่อใช้ประกอบการตัดสินใบสมัคร
import { supabase } from "./supabase";

// What an administrator decided about each of the six application forms (see application_form_reviews in supabase-schema.sql).
// "ok" means the form was checked and is fine; "issue" means it needs a fix.
// A form that needs a fix carries a list of the answers and documents that are wrong, each with its reason:
//   items: [{ key, label, reason }]      key "general" = a note about the form as a whole (no label)
// The readable note (shown to the applicant in the correction request, and in the dialogs) is written from that list.
// The marks are shared by all administrators, and the ones with a fix to make are cleared when the applicant resubmits.

export const FORM_COUNT = 6;
export const GENERAL = "general";

// "Registered Name: does not match the certificate · Business Registration Certificate: expired · <general note>"
export function composeNote(items = []) {
  const specific = items.filter(item => item.key !== GENERAL).map(item => `${item.label}: ${item.reason}`);
  const general = items.filter(item => item.key === GENERAL).map(item => item.reason);
  return [...specific, ...general].join(" · ");
}

// Older marks have only a note: it is treated as the general note.
export const itemsOf = review =>
  Array.isArray(review?.items) && review.items.length ? review.items : review?.note ? [{ key: GENERAL, label: "", reason: review.note }] : [];

const COLUMNS = "form_no, status, note, items, reviewed_by_email, reviewed_at";
const OLD_COLUMNS = "form_no, status, note, reviewed_by_email, reviewed_at";
// Before supabase-schema.sql section 16 is run, the items column does not exist; everything still works with the note only.
const missingItems = error => /items/i.test(error?.message || "");

export async function fetchFormReviews(applicationId) {
  let result = await supabase.from("application_form_reviews").select(COLUMNS).eq("application_id", applicationId);
  if (result.error && missingItems(result.error)) {
    result = await supabase.from("application_form_reviews").select(OLD_COLUMNS).eq("application_id", applicationId);
  }
  const { data, error } = result;
  if (error) {
    console.warn("Form reviews unavailable:", error.message);
    return { reviews: {}, unavailable: true };
  }
  return { reviews: Object.fromEntries(data.map(row => [row.form_no, row])), unavailable: false };
}

// status "ok" or "issue" saves the mark; null removes it. For "issue", items lists what is wrong (the note is written from it).
export async function saveFormReview(applicationId, formNo, status, items = []) {
  if (!status) {
    const { error } = await supabase.from("application_form_reviews").delete().eq("application_id", applicationId).eq("form_no", formNo);
    if (error) console.error(error);
    return !error;
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const kept = status === "issue" ? items : [];
  const row = {
    application_id: applicationId,
    form_no: formNo,
    status,
    note: composeNote(kept),
    items: kept,
    reviewed_by: session?.user?.id,
    reviewed_by_email: session?.user?.email,
    reviewed_at: new Date().toISOString(),
  };
  const save = values => supabase.from("application_form_reviews").upsert(values, { onConflict: "application_id,form_no" });
  let { error } = await save(row);
  if (error && missingItems(error)) {
    const { items: _dropped, ...withoutItems } = row;
    ({ error } = await save(withoutItems));
  }
  if (error) console.error(error);
  return !error;
}

// A form that was sent back to the applicant must not keep an earlier OK: it is marked "Needs fix", so that mark is cleared when
// the applicant resubmits and the corrected form is checked again. returned: { formNo: items }. Forms already marked "Needs fix"
// keep their own list. Returns false when a mark could not be saved.
export async function markReturnedForms(applicationId, returned) {
  const { reviews, unavailable } = await fetchFormReviews(applicationId);
  if (unavailable) return false;
  const saved = await Promise.all(
    Object.entries(returned)
      .filter(([no]) => reviews[no]?.status !== "issue")
      .map(([no, items]) => saveFormReview(applicationId, Number(no), "issue", items)),
  );
  return saved.every(Boolean);
}

// The forms of an application that have no decision yet (neither OK nor Needs fix). An application is decided only once this is empty.
export const uncheckedForms = reviews =>
  Array.from({ length: FORM_COUNT }, (_, index) => index + 1).filter(no => reviews?.[no]?.status !== "ok" && reviews?.[no]?.status !== "issue");

// For the dialogs that move the application on: which forms still have a fix to make, and which are not marked OK yet.
export async function formReviewSummary(applicationId) {
  const { reviews, unavailable } = await fetchFormReviews(applicationId);
  if (unavailable) return { unavailable: true, issues: [], pending: [] };
  const numbers = Array.from({ length: FORM_COUNT }, (_, index) => index + 1);
  return {
    unavailable: false,
    issues: numbers.filter(no => reviews[no]?.status === "issue").map(no => ({ no, note: reviews[no].note })),
    pending: numbers.filter(no => reviews[no]?.status !== "ok" && reviews[no]?.status !== "issue"),
  };
}
