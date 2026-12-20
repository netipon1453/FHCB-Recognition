// หน้าที่ของไฟล์นี้ อ่านและบันทึกรายชื่อแอดมินและผู้รับผิดชอบใบสมัคร
import { supabase } from "./supabase";

// "unavailable" means the database does not have these yet (migration 20261204120000_fhcb_multi_admin.sql), or cannot be reached:
// the pages then work as they did with no owners.

export async function listAdmins() {
  const { data, error } = await supabase.rpc("admin_list");
  if (error) {
    console.warn("Administrator list unavailable:", error.message);
    return { admins: [], unavailable: true };
  }
  return { admins: data, unavailable: false };
}

export async function listUsers() {
  const { data, error } = await supabase.rpc("user_list");
  if (error) {
    console.warn("User list unavailable:", error.message);
    return { users: [], unavailable: true };
  }
  return { users: data, unavailable: false };
}

export async function listAdminChanges() {
  const { data, error } = await supabase.from("admin_changes").select("id, action, target_email, by_email, at").order("at", { ascending: false }).limit(30);
  if (error) console.warn("Administrator history unavailable:", error.message);
  return data ?? [];
}

async function call(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) console.error(error);
  return error ? null : data;
}

export const addAdmin = email => call("admin_add", { p_email: email });
export const setAdminName = (userId, name) => call("admin_set_name", { p_user: userId, p_name: name });
export const removeAdmin = userId => call("admin_remove", { p_user: userId });

export async function fetchAssignments() {
  const { data, error } = await supabase.from("application_assignments").select("application_id, admin_id, assigned_at");
  if (error) {
    console.warn("Assignments unavailable:", error.message);
    return { assignments: {}, since: {}, unavailable: true };
  }
  return {
    assignments: Object.fromEntries(data.map(row => [row.application_id, row.admin_id])),
    since: Object.fromEntries(data.map(row => [row.application_id, row.assigned_at])),
    unavailable: false,
  };
}

// The owner as it is stored now, not as the screen shows it. null: nobody, or it cannot be read.
export async function fetchOwner(applicationId) {
  const { data, error } = await supabase.from("application_assignments").select("admin_id").eq("application_id", applicationId).maybeSingle();
  if (error) console.warn("Assignment unavailable:", error.message);
  return data?.admin_id ?? null;
}

export async function assignApplication(applicationId, adminId) {
  const table = supabase.from("application_assignments");
  const { error } = adminId
    ? await table.upsert({ application_id: applicationId, admin_id: adminId }, { onConflict: "application_id" })
    : await table.delete().eq("application_id", applicationId);
  if (error) console.error(error);
  return !error;
}
