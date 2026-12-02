// หน้าที่ของไฟล์นี้ แปลงรายการใบสมัครเป็น CSV สำหรับดาวน์โหลดจากหน้าแอดมิน
import { STATUS_LABEL } from "./adminApi";
import { isCertificateValid } from "./certificates";

const HEADERS = [
  "Reference",
  "Organisation",
  "Type",
  "Country",
  "Contact",
  "Email",
  "Submitted",
  "Payment",
  "Amount",
  "Status",
  "Certificate no.",
  "Certificate type",
  "Certificate issued",
  "On-site rounds",
  "Last on-site date",
  "Last on-site result",
];

const dateText = value => (value ? new Date(value).toLocaleDateString("en-GB") : "");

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

const toRow = app => [
  app.ref,
  app.org,
  app.type,
  app.country,
  app.contact,
  app.email,
  app.submitted,
  app.payment.label,
  app.payment.amount,
  STATUS_LABEL[app.status],
  currentCertificate(app)?.number ?? "",
  currentCertificate(app) ? (currentCertificate(app).kind === "full" ? "Full" : "Provisional") : "",
  dateText(currentCertificate(app)?.issued_at),
  app.inspection?.rounds || "",
  dateText(app.inspection?.last?.scheduled_at),
  lastOnsiteResult(app.inspection?.last),
];

// A cell that starts with = + - @ would run as a formula when opened in Excel, so it is marked as plain text.
const FORMULA_START = /^[=+\-@\t\r]/;

const quote = cell => {
  const text = String(cell ?? "");
  return `"${(FORMULA_START.test(text) ? "'" + text : text).replace(/"/g, '""')}"`;
};

const BOM = String.fromCharCode(0xfeff);

export function downloadApplicationsCsv(apps) {
  const csv = [HEADERS, ...apps.map(toRow)].map(row => row.map(quote).join(",")).join("\r\n");
  // The byte order mark makes Excel read the file as UTF-8, so Thai and Arabic names stay intact.
  const url = URL.createObjectURL(new Blob([BOM, csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "halal_applications.csv";
  link.click();
  URL.revokeObjectURL(url);
}
