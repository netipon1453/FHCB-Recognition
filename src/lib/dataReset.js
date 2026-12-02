// หน้าที่ของไฟล์นี้ เรียกคำสั่งล้างข้อมูลตามขอบเขตที่ผู้ดูแลเลือก
import { supabase } from "./supabase";

// Admin > Clear documents. The database part is the clear_data function (see supabase-schema.sql); the uploaded files are
// removed from storage here, one by one, because storage cannot be emptied from SQL.

const BUCKET = "documents";

// What can be deleted. Every kind can be chosen on its own. "applications" is the exception to "on its own": a deleted application
// takes everything attached to it with it, so choosing it covers all the others.
export const KINDS = [
  {
    key: "applications",
    label: "Applications and everything attached",
    detail: "the applications with all the records below and their uploaded files",
  },
  { key: "payments", label: "Payments", detail: "the payment records. A receipt can no longer be shown for the application" },
  { key: "files", label: "Uploaded files", detail: "the documents in storage only; the applications stay but their files can no longer be opened", noCount: true },
  { key: "form_reviews", label: "Form review marks", detail: "the OK / Needs fix marks the team set on the six forms" },
  { key: "reports", label: "Reports", detail: "the review and correction reports sent to applicants" },
  { key: "appointments", label: "On-site appointments", detail: "dates offered, requested and confirmed" },
  { key: "certificates", label: "Certificates", detail: "provisional and full; numbering starts again at 1 when none is left" },
  { key: "notes", label: "Officer notes", detail: "the internal notes list" },
  { key: "ai_reviews", label: "AI checks", detail: "results of the AI document checks" },
  { key: "history", label: "Status history", detail: "the record of status changes" },
];

export const COUNT_LABELS = { payments: "Payments", ...Object.fromEntries(KINDS.map(kind => [kind.key, kind.label])) };
COUNT_LABELS.applications = "Applications";

const TABLES = {
  applications: ["fhcb_applications", "id"],
  payments: ["payments", "application_id"],
  reports: ["application_reports", "application_id"],
  appointments: ["onsite_appointments", "application_id"],
  certificates: ["application_certificates", "application_id"],
  notes: ["application_note_entries", "application_id"],
  ai_reviews: ["ai_reviews", "application_id"],
  history: ["application_events", "application_id"],
  form_reviews: ["application_form_reviews", "application_id"],
};

// How much exists for the chosen scope: every application (ids = null) or only the given ones. A table that cannot be read is null.
export async function fetchScopeCounts(ids = null) {
  const entries = await Promise.all(
    Object.entries(TABLES).map(async ([key, [table, column]]) => {
      let query = supabase.from(table).select("*", { count: "exact", head: true });
      if (ids) query = query.in(column, ids);
      const { count, error } = await query;
      return [key, error ? null : count];
    }),
  );
  return Object.fromEntries(entries);
}

async function listFiles(prefix) {
  const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: 1000 });
  if (error) throw error;
  const files = [];
  for (const entry of data ?? []) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.id) files.push(path);
    else files.push(...(await listFiles(path)));
  }
  return files;
}

// Removes uploaded files: all of them (targets = null) or only those of the given applications ({ userId, applicationId }).
export async function removeFiles(targets = null) {
  try {
    const prefixes = targets ? targets.map(target => `${target.userId}/${target.applicationId}`) : [""];
    const files = (await Promise.all(prefixes.map(prefix => listFiles(prefix)))).flat();
    let removed = 0;
    for (let start = 0; start < files.length; start += 100) {
      const { data, error } = await supabase.storage.from(BUCKET).remove(files.slice(start, start + 100));
      if (error) throw error;
      removed += data?.length ?? 0;
    }
    return { removed, found: files.length, failed: removed < files.length };
  } catch (error) {
    console.error(error);
    return { removed: 0, found: 0, failed: true, message: error.message };
  }
}

// categories: keys of KINDS. applicationIds: null for every application. The password is the administrator's own; the
// database checks it and deletes nothing if it is wrong.
export async function clearData({ password, categories, applicationIds = null }) {
  // the owners are needed to find the files, and they are gone once the applications are deleted
  let fileTargets = null;
  if ((categories.includes("applications") || categories.includes("files")) && applicationIds) {
    const { data } = await supabase.from("fhcb_applications").select("id, user_id").in("id", applicationIds);
    fileTargets = (data ?? []).map(row => ({ userId: row.user_id, applicationId: row.id }));
  }

  const { data, error } = await supabase.rpc("clear_data", {
    p_password: password,
    p_categories: categories,
    p_application_ids: applicationIds,
  });
  if (error) {
    console.error(error);
    return { error: error.message };
  }
  const files = categories.includes("applications") || categories.includes("files") ? await removeFiles(fileTargets) : null;
  return { counts: data, files };
}
