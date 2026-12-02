// หน้าที่ของไฟล์นี้ ส่วนคำนวณของสคริปต์ทำสำเนาโปรเจกต์ (ไม่ต่อเน็ตหรือฐานข้อมูล จึงเทสต์ได้)

const NEEDED = ["OLD_DB_URL", "NEW_DB_URL", "OLD_SUPABASE_URL", "OLD_SERVICE_KEY", "NEW_SUPABASE_URL", "NEW_SERVICE_KEY"];

export function readEnv(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (match && match[2]) values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return values;
}

// The project reference in a project URL (https://<ref>.supabase.co) or in a database connection string
// (user postgres.<ref> on the pooler, or host db.<ref>.supabase.co).
export function projectRef(value) {
  const found = String(value).match(/postgres\.([a-z0-9]{20})[:@]|db\.([a-z0-9]{20})\.supabase\.co|https:\/\/([a-z0-9]{20})\.supabase\.co/);
  return found ? (found[1] ?? found[2] ?? found[3]) : null;
}

// Refuses to start unless it is plain which project is read and which is written, and they are different.
export function checkSettings(env) {
  const missing = NEEDED.filter(name => !env[name]);
  if (missing.length) throw new Error(`Fill these in .env.clone: ${missing.join(", ")}`);
  const old = [projectRef(env.OLD_DB_URL), projectRef(env.OLD_SUPABASE_URL)];
  const next = [projectRef(env.NEW_DB_URL), projectRef(env.NEW_SUPABASE_URL)];
  if ([...old, ...next].includes(null)) throw new Error("Could not read a project reference from one of the addresses.");
  if (old[0] !== old[1]) throw new Error("OLD_DB_URL and OLD_SUPABASE_URL belong to different projects.");
  if (next[0] !== next[1]) throw new Error("NEW_DB_URL and NEW_SUPABASE_URL belong to different projects.");
  if (old[0] === next[0]) throw new Error("The old and the new project are the same.");
  return { oldRef: old[0], newRef: next[0] };
}

// Accounts first, then the tables that others point to; anything not named keeps its place at the end.
export const TABLE_ORDER = [
  "auth.users",
  "auth.identities",
  "public.admins",
  "public.signatories",
  "public.signature_defaults",
  "public.assessors",
  "public.fhcb_applications",
  "public.application_events",
  "public.payments",
  "public.ai_reviews",
  "public.application_reports",
  "public.application_certificates",
  "public.onsite_appointments",
];

export function orderTables(names) {
  const rank = name => (TABLE_ORDER.includes(name) ? TABLE_ORDER.indexOf(name) : TABLE_ORDER.length);
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

const quote = name => `"${String(name).replace(/"/g, '""')}"`;
export const quoteTable = table => table.split(".").map(quote).join(".");

// Inserts rows given as one JSON array. Rows already in the new project are left as they are.
export function insertSql(table, columns) {
  const list = columns.map(quote).join(", ");
  const target = quoteTable(table);
  return `insert into ${target} (${list}) overriding system value select ${list} from jsonb_populate_recordset(null::${target}, $1::jsonb) on conflict do nothing`;
}

// An unsent e-mail copied as it is would be picked up by the retry job of the new project and really sent.
export function disarmEmails(rows) {
  return rows.map(row => (row.sent_at ? row : { ...row, next_attempt_at: null }));
}
