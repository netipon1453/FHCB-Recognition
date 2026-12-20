// หน้าที่ของไฟล์นี้ จัดการรายการแก้ไขและไฟล์ของใบสมัครที่ส่งกลับให้ผู้สมัคร
import { supabase } from "./supabase";

// "Edit & resubmit" lets the applicant replace only the documents the administrator flagged. The flagged documents come
// from the latest report sent for the application: every report item that names a document (its `field`) is one.

const BUCKET = "documents";
const safeName = name => name.replace(/[^\w.-]+/g, "_");

const FORM_KEYS = ["form1", "form2", "form3", "form4", "form5", "form6"];

const STATIC_FORM = {
  "application-logo": "form1",
  "registration-certificate": "form2",
  "audit-report": "form3",
  "international-standards": "form3",
  "other-country-recognition": "form3",
  "Attach-Halal-certificate-proof": "form3",
  "abattoir-halal-certificate": "form3",
  "halal-regulation-file": "form4",
  "certification-process": "form4",
  "fhcb-processes": "form4",
  "fhcb-terms-conditions": "form4",
  "sop-approval": "form4",
  "logo-guidelines": "form4",
  surveillance: "form4",
  "internal-audit-samples": "form4",
  HalalApplicationFormClient: "form5",
  officialCertificate: "form5",
  officialHalalLogo: "form5",
  statutoryDeclaration: "form5",
  certificateRegistration: "form5",
  proofBilling: "form5",
  otherDocuments: "form5",
  signature: "form6",
};

// Which form a document belongs to: where it is already stored, otherwise by its name.
export function formKeyForField(field, application) {
  const stored = FORM_KEYS.find(key => (application?.[key]?.uploads || []).some(upload => upload.field === field));
  if (stored) return stored;
  if (STATIC_FORM[field]) return STATIC_FORM[field];
  if (field.startsWith("proof-")) return "form3";
  if (field.includes(".")) return "form6";
  return null;
}

// Forms saved while the application is being corrected, so the correction page can show what is already done.
const doneKey = applicationId => `fhcb-corrected-${applicationId}`;
export function correctedForms(applicationId) {
  try {
    return JSON.parse(localStorage.getItem(doneKey(applicationId))) ?? [];
  } catch {
    return [];
  }
}
export function markFormCorrected(applicationId, formKey) {
  try {
    localStorage.setItem(doneKey(applicationId), JSON.stringify([...new Set([...correctedForms(applicationId), formKey])]));
  } catch {
    // only a progress hint, so losing it is fine
  }
}
export function clearCorrected(applicationId) {
  try {
    localStorage.removeItem(doneKey(applicationId));
  } catch {
    // nothing to clear
  }
}

// Files chosen on the correction page are only uploaded on resubmit. They are held here so that opening a form and coming
// back does not lose them. Memory only: a page reload drops them, which the unsaved-changes warning covers.
const chosenFiles = new Map();
export const heldFiles = applicationId => chosenFiles.get(applicationId);
export const holdFiles = (applicationId, byField) => chosenFiles.set(applicationId, byField);
export const dropFiles = applicationId => chosenFiles.delete(applicationId);

const MULTIPLE_FIELDS = new Set(["otherDocuments"]);
export const isMultipleField = field => MULTIPLE_FIELDS.has(field) || /\.(educationCertificates|trainingCertificates)$/.test(field);

const IMAGE_OR_PDF = "image/png,image/jpeg,application/pdf";
export function acceptForField(field) {
  if (field === "application-logo" || field === "officialHalalLogo") return "image/png,image/jpeg";
  if (field === "signature" || field.endsWith(".photo")) return IMAGE_OR_PDF;
  return "application/pdf";
}

// The documents the applicant has to replace, with the administrator's explanation for each.
export async function fetchCorrectionRequest(applicationId) {
  const { data: application, error } = await supabase
    .from("fhcb_applications")
    .select("id, application_code, status, review_note, created_at, updated_at, form1, form2, form3, form4, form5, form6")
    .eq("id", applicationId)
    .maybeSingle();
  if (error) console.error(error);
  if (!application) return { application: null, items: [], forms: [], full: false };

  const { data: reportItems, error: reportError } = await supabase.rpc("current_correction_items", { p_application_id: applicationId });
  if (reportError) console.error(reportError);
  if (!Array.isArray(reportItems)) return { application, items: [], forms: [], full: false };
  const seen = new Set();
  const items = reportItems
    .filter(item => item.field && formKeyForField(item.field, application))
    .filter(item => (seen.has(item.field) ? false : seen.add(item.field)))
    .map(item => ({ field: item.field, label: item.label, text: item.text, kind: item.kind }));

  // Forms the administrator asked to have corrected ("form3"), or "all" for a full revision.
  const forms = [...new Set(reportItems.filter(item => FORM_KEYS.includes(item.form)).map(item => item.form))];
  const formReasons = Object.fromEntries(reportItems.filter(item => FORM_KEYS.includes(item.form)).map(item => [item.form, { label: item.label, text: item.text }]));
  // Nothing specific was asked for (or the report is missing): the whole application can be corrected.
  const full = reportItems.some(item => item.form === "all");
  const { data: progress, error: progressError } = application.status === "needs_correction"
    ? await supabase.rpc("correction_progress", { p_application_id: applicationId })
    : { data: null, error: null };
  const legacyServer = progressError?.code === "PGRST202";
  return { application, items, forms, formReasons, full,
    progress: progress ?? null,
    progressUnavailable: application.status === "needs_correction" && !progress && !legacyServer,
  };
}

async function uploadFiles(userId, applicationId, formKey, field, files) {
  const uploads = [];
  for (const [index, file] of files.entries()) {
    const path = `${userId}/${applicationId}/${formKey}/${safeName(field)}/${crypto.randomUUID()}-${index}-${safeName(file.name)}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw error;
    uploads.push({ field, name: file.name, path });
  }
  return uploads;
}

// Replaces the flagged documents (`filesByField`: field -> files) and sends the application back for review.
// Returns an error message, or "" when it worked.
export async function submitCorrections(application, filesByField) {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) return "You are not signed in.";

    const byForm = {};
    for (const [field, files] of Object.entries(filesByField)) {
      const formKey = formKeyForField(field, application);
      if (!formKey) return `The document ${field} does not belong to a form.`;
      (byForm[formKey] ??= {})[field] = files;
    }

    const changes = {};
    for (const [formKey, fields] of Object.entries(byForm)) {
      const added = [];
      for (const [field, files] of Object.entries(fields)) {
        added.push(...(await uploadFiles(session.user.id, application.id, formKey, field, files)));
      }
      const form = application[formKey] || {};
      const kept = (form.uploads || []).filter(upload => !(upload.field in fields));
      changes[formKey] = { ...form, uploads: [...kept, ...added] };
    }

    if (Object.keys(changes).length) {
      let update = supabase.from("fhcb_applications")
        .update({ ...changes, updated_at: new Date().toISOString() })
        .eq("id", application.id)
        .eq("status", "needs_correction");
      if (application.updated_at) update = update.eq("updated_at", application.updated_at);
      const { data, error } = await update.select("id");
      if (error) throw error;
      if (!data?.length) return "The application changed while you were editing. Reload before resubmitting.";
    }

    const { error } = await supabase.rpc("resubmit_application", { p_application_id: application.id });
    if (error) throw error;
    return "";
  } catch (failure) {
    console.error(failure);
    return failure.message || "Something went wrong. Your changes may be partly saved, please try again.";
  }
}
