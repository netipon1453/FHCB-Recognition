// หน้าที่ของไฟล์นี้ อ่านและบันทึกข้อมูลผู้ประเมินที่ใช้ในขั้นตอนตรวจสถานที่
import { supabase } from "./supabase";

// The assessors CICOT sends on on-site visits (see the assessors table in supabase-schema.sql). Administrators keep the list;
// when an appointment is made they tick who will visit, and the names are copied into the appointment as text, so a letter
// that was already issued does not change when someone is renamed or removed later.

export async function listAssessors({ activeOnly = false } = {}) {
  let query = supabase.from("assessors").select("id, name, role, active").order("name");
  if (activeOnly) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) {
    console.warn("Assessors unavailable:", error.message);
    return { assessors: [], unavailable: true };
  }
  return { assessors: data, unavailable: false };
}

export async function saveAssessor({ id, name, role, active }) {
  const row = { name: name.trim(), role: role.trim(), active: Boolean(active) };
  const { data, error } = id
    ? await supabase.from("assessors").update(row).eq("id", id).select("id").maybeSingle()
    : await supabase.from("assessors").insert(row).select("id").maybeSingle();
  if (error) console.error(error);
  return error ? null : data?.id ?? null;
}

export async function removeAssessor(id) {
  const { error } = await supabase.from("assessors").delete().eq("id", id);
  if (error) console.error(error);
  return !error;
}

// The line printed in the letter for an assessor: the name, with the role in brackets when there is one.
export const assessorLine = assessor => (assessor.role ? `${assessor.name} (${assessor.role})` : assessor.name);

const NEWLINE = String.fromCharCode(10);
export const textLines = text => String(text ?? "").split(NEWLINE).map(line => line.trim()).filter(Boolean);

// The ticked assessors plus any other names typed in, as the text kept in the appointment (one name per line).
export const composeAssessors = (pickedLines, extraText) => [...new Set([...pickedLines, ...textLines(extraText)])].join(NEWLINE);

// An appointment's text split back into the assessors of the list that are named in it, and the other names.
export function splitAssessors(text, assessors) {
  const lines = textLines(text);
  const known = new Set(assessors.map(assessorLine));
  return { picked: lines.filter(line => known.has(line)), extra: lines.filter(line => !known.has(line)).join(NEWLINE) };
}
