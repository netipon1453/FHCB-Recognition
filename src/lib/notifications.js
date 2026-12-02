// หน้าที่ของไฟล์นี้ อ่านข้อมูลแจ้งเตือนและจัดการสถานะการอ่านของผู้ใช้
import { supabase } from "./supabase";

// What this administrator has done with each notification, kept in admin_notification_reads so it follows them to any browser.
//   a row with the notification's id    = read
//   a row with "x:" in front of the id  = deleted (hidden everywhere in the bell)
// Until that table exists (supabase-schema.sql) the marks are kept in this browser only.
const LOCAL_KEY = "fhcb-admin-read-alerts";
const GONE = "x:";

const readLocal = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(LOCAL_KEY)) ?? []);
  } catch {
    return new Set();
  }
};
const writeLocal = ids => {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([...ids].slice(-800)));
  } catch {
    // the marks only last for this visit
  }
};

const split = ids => ({
  read: new Set([...ids].filter(id => !id.startsWith(GONE))),
  deleted: new Set([...ids].filter(id => id.startsWith(GONE)).map(id => id.slice(GONE.length))),
});

export async function fetchMarks() {
  const { data, error } = await supabase.from("admin_notification_reads").select("alert_id");
  if (error) return { ...split(readLocal()), shared: false };
  return { ...split([...data.map(row => row.alert_id), ...readLocal()]), shared: true };
}

async function add(ids) {
  const list = [...new Set(ids)];
  if (!list.length) return;
  writeLocal(new Set([...readLocal(), ...list]));
  const { error } = await supabase.from("admin_notification_reads").upsert(list.map(alert_id => ({ alert_id })), { onConflict: "user_id,alert_id", ignoreDuplicates: true });
  if (error) console.warn("Marks kept in this browser only:", error.message);
}

async function remove(ids) {
  const list = [...new Set(ids)];
  if (!list.length) return;
  const local = readLocal();
  list.forEach(id => local.delete(id));
  writeLocal(local);
  const { error } = await supabase.from("admin_notification_reads").delete().in("alert_id", list);
  if (error) console.warn("Marks kept in this browser only:", error.message);
}

export const markRead = ids => add(ids);
export const markUnread = ids => remove(ids);
export const deleteAlerts = ids => add(ids.map(id => GONE + id));
export const restoreAlerts = ids => remove(ids.map(id => GONE + id));
