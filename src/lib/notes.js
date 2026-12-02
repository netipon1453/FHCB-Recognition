// หน้าที่ของไฟล์นี้ อ่านและบันทึกหมายเหตุที่ผูกกับใบสมัคร
import { supabase } from "./supabase";

// Officer notes (application_note_entries): internal, only administrators see them. A note can be written on its own, or while
// deciding, in which case it is stored with the status it led to (to_status) so the history can show the reason beside the change.
// to_status exists after supabase-schema.sql section 17; before that the reason is kept in the text, so nothing is lost.

const missingColumn = error => /to_status/i.test(error?.message || "");

export async function addNote(applicationId, body, { toStatus = null, label = "" } = {}) {
  const text = String(body ?? "").trim();
  if (!text) return true;
  let { error } = await supabase.from("application_note_entries").insert({ application_id: applicationId, body: text, ...(toStatus ? { to_status: toStatus } : {}) });
  if (error && missingColumn(error)) {
    ({ error } = await supabase.from("application_note_entries").insert({ application_id: applicationId, body: label ? `[${label}] ${text}` : text }));
  }
  if (error) console.error(error);
  return !error;
}

export async function fetchNotes() {
  let result = await supabase.from("application_note_entries").select("id, application_id, author_email, body, created_at, to_status").order("created_at", { ascending: false });
  if (result.error && missingColumn(result.error)) {
    result = await supabase.from("application_note_entries").select("id, application_id, author_email, body, created_at").order("created_at", { ascending: false });
  }
  if (result.error) {
    console.warn("Officer notes unavailable:", result.error.message);
    return { notes: [], unavailable: true };
  }
  return { notes: result.data, unavailable: false };
}
