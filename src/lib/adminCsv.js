// หน้าที่ของไฟล์นี้ แปลงรายการใบสมัครเป็นไฟล์ Excel ที่จัดรูปแบบแล้ว สำหรับดาวน์โหลดจากหน้าแอดมิน
import { STATUS_LABEL } from "./adminApi";
import { isCertificateValid } from "./certificates";
import { XLSX_TYPE, buildWorkbook, datedName, excelDay, exportStamp, saveFile } from "./xlsx";

// The certificate that is valid now (see lib/certificates.js); empty when the application holds none.
function currentCertificate(app) {
  const valid = (app.certificates || []).filter(item => isCertificateValid(item.kind, app.status, item.expires_at));
  return valid.find(item => item.kind === "full") ?? valid[0] ?? null;
}

function lastOnsiteResult(last) {
  if (!last) return "";
  if (last.result === "pass") return "Passed";
  if (last.result === "fail") return "Not passed";
  return last.status === "confirmed" ? "Scheduled" : "Date to be arranged";
}

const TONE = { pending: "waiting", review: "waiting", correction: "fix", onsite: "info", onsite_failed: "bad", approved: "good", rejected: "bad" };
const certificateKind = app => {
  const certificate = currentCertificate(app);
  return certificate ? (certificate.kind === "full" ? "Full" : "Provisional") : "";
};

const COLUMNS = [
  { header: "Reference", width: 21, value: app => app.ref },
  { header: "Organisation", width: 34, value: app => app.org },
  { header: "Type", width: 22, value: app => app.type },
  { header: "Country", width: 16, value: app => app.country },
  { header: "Contact", width: 22, value: app => app.contact },
  { header: "Email", width: 28, value: app => app.email },
  { header: "Submitted", width: 13, type: "date", value: app => excelDay(app.submittedAt) },
  { header: "Status", width: 28, value: app => STATUS_LABEL[app.status], tone: app => TONE[app.status] },
  { header: "Payment", width: 13, value: app => app.payment.label, tone: app => (app.payment.paid ? "good" : "off") },
  { header: "Currency", width: 10, value: app => app.payment.currency ?? "" },
  { header: "Amount", width: 13, type: "money", value: app => app.payment.value ?? null },
  { header: "Certificate no.", width: 18, value: app => currentCertificate(app)?.number ?? "" },
  { header: "Certificate type", width: 16, value: certificateKind },
  { header: "Certificate issued", width: 18, type: "date", value: app => excelDay(currentCertificate(app)?.issued_at) },
  { header: "On-site rounds", width: 15, type: "number", value: app => app.inspection?.rounds || null },
  { header: "Last on-site date", width: 18, type: "date", value: app => excelDay(app.inspection?.last?.scheduled_at) },
  { header: "Last on-site result", width: 20, value: app => lastOnsiteResult(app.inspection?.last) },
  { header: "Looked after by", width: 22, value: app => app.ownerName ?? "" },
];

// scope says which applications these are, e.g. "2026 · All countries".
export function downloadApplicationsExcel(apps, scope = "") {
  const count = `${apps.length} application${apps.length === 1 ? "" : "s"}`;
  const workbook = buildWorkbook({
    sheetName: "Applications",
    title: "CICOT · FHCB Recognition applications",
    subtitle: [scope, count, exportStamp()].filter(Boolean).join("  ·  "),
    columns: COLUMNS,
    rows: apps,
  });
  saveFile([workbook], XLSX_TYPE, datedName("halal_applications", "xlsx"));
}
