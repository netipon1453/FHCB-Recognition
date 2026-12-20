// หน้าที่ของไฟล์นี้ รวมข้อมูลจากหลายตารางเป็นรายการกิจกรรมของระบบ เรียงตามเวลา และกรองได้
// The tables each keep their own records; this turns them into one list. Nothing new is written to the database, so only what
// those tables keep can be shown (sign-ins and page views are not recorded anywhere here).

export const ACTIVITY_TYPES = [
  { key: "status", label: "Status", icon: "🔁" },
  { key: "review", label: "Form review", icon: "✅" },
  { key: "ai", label: "AI check", icon: "🤖" },
  { key: "payment", label: "Payment", icon: "💳" },
  { key: "email", label: "Email", icon: "✉️" },
  { key: "document", label: "Reports and certificates", icon: "📄" },
  { key: "onsite", label: "On-site", icon: "🏢" },
  { key: "note", label: "Notes", icon: "🗒️" },
  { key: "system", label: "Database management", icon: "💾" },
];

const STATUS = {
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  needs_correction: "Needs correction",
  onsite_pending: "On-site pending",
  onsite_failed: "On-site failed",
  approved: "Approved",
  rejected: "Rejected",
};

const AI_STATUS = { queued: "queued", running: "started", done: "finished", failed: "failed" };

const money = row => `${String(row.currency ?? "").toUpperCase()} ${(Number(row.amount_satang ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const short = (text, limit = 160) => {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
};

// rows: { events, notes, payments, emails, aiReviews, certificates, formReviews, reports, appointments, resets }
export function buildActivity(rows) {
  const list = [];
  const add = (type, id, at, appId, title, detail = "", actor = "", tone = "") => {
    const time = Date.parse(at ?? "");
    if (!Number.isNaN(time)) list.push({ type, id: `${type}:${id}`, time, appId: appId ?? null, title, detail: short(detail), actor: actor ?? "", tone });
  };

  for (const row of rows.events ?? []) {
    const to = STATUS[row.to_status] ?? row.to_status;
    const from = row.from_status ? (STATUS[row.from_status] ?? row.from_status) : "";
    add("status", row.id, row.created_at, row.application_id, from ? `${from} → ${to}` : to, row.note, row.actor_email);
  }
  for (const row of rows.formReviews ?? []) {
    add("review", `${row.application_id}:${row.form_no}`, row.reviewed_at, row.application_id,
      `Form ${row.form_no} marked ${row.status === "ok" ? "OK" : "Needs fix"}`, "", row.reviewed_by_email);
  }
  for (const row of rows.aiReviews ?? []) {
    add("ai", row.id, row.finished_at ?? row.created_at, row.application_id, `AI check ${row.status === "running" && row.paused_at ? "paused" : (AI_STATUS[row.status] ?? row.status)}`,
      row.error || row.model, "", row.status === "failed" ? "bad" : "");
  }
  for (const row of rows.payments ?? []) {
    add("payment", row.id, row.updated_at ?? row.created_at, row.application_id, `Payment ${row.status} · ${money(row)}`, row.method, "",
      row.status === "failed" ? "bad" : "");
  }
  for (const row of rows.emails ?? []) {
    const state = row.sent_at ? "sent" : row.error ? "not delivered" : "waiting to be sent";
    add("email", row.id, row.sent_at ?? row.created_at, row.application_id, `Email ${state}: ${row.subject}`,
      row.error && !row.sent_at ? `To ${row.to_email} · ${row.error}` : `To ${row.to_email}`, "", row.error && !row.sent_at ? "bad" : "");
  }
  for (const row of rows.reports ?? []) {
    add("document", `report:${row.id}`, row.sent_at ?? row.created_at, row.application_id,
      row.sent_at ? "Report sent to the applicant" : `Report draft created${row.source === "ai" ? " from the AI check" : ""}`, row.title);
  }
  for (const row of rows.certificates ?? []) {
    add("document", `certificate:${row.id}`, row.issued_at, row.application_id, `${row.kind === "full" ? "Full" : "Provisional"} certificate issued`, row.number);
  }
  for (const row of rows.appointments ?? []) {
    add("onsite", `${row.id}:created`, row.created_at, row.application_id, `On-site appointment prepared (round ${row.round})`);
    if (row.responded_at) add("onsite", `${row.id}:reply`, row.responded_at, row.application_id, `Applicant answered the appointment (round ${row.round})`, row.applicant_note);
    if (row.completed_at) {
      add("onsite", `${row.id}:done`, row.completed_at, row.application_id,
        `On-site result recorded: ${row.result === "pass" ? "passed" : row.result === "fail" ? "not passed" : row.status}`, row.result_note, "", row.result === "fail" ? "bad" : "");
    }
  }
  for (const row of rows.notes ?? []) {
    add("note", row.id, row.created_at, row.application_id, "Officer note added", row.body, row.author_email);
  }
  for (const row of rows.resets ?? []) {
    add("system", row.id, row.reset_at, null, "Data deleted", (row.categories ?? []).join(", "), row.admin_email, "bad");
  }
  return list.sort((a, b) => b.time - a.time);
}

// apps: the applications the admin pages already hold, to name each record and to search by organisation or reference.
export function filterActivity(list, apps, { type = "", search = "" } = {}) {
  const byId = new Map(apps.map(app => [app.id, app]));
  const text = search.trim().toLowerCase();
  return list
    .map(item => ({ ...item, app: byId.get(item.appId) ?? null }))
    .filter(item => !type || item.type === type)
    .filter(item => !text || [item.title, item.detail, item.actor, item.app?.org, item.app?.ref].some(value => String(value ?? "").toLowerCase().includes(text)));
}
