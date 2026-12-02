// หน้าที่ของไฟล์นี้ จัดวางข้อมูลนัดหมายการตรวจในรูปแบบเอกสาร
import letterheadUrl from "../assets/cicot-letterhead.webp";
import { saveHtmlAsPdf } from "./pdf";
import { ASSESSMENT_TYPES, CRITERIA, DEFAULT_ASSESSMENT_TYPES, DEFAULT_CRITERIA } from "./onsite";

// The appointment letter is one self-contained HTML document in the same official style as the review report and the
// certificate. It is built from a confirmed on-site appointment: the applicant downloads or prints it, the administrator
// can open a copy. Times are given in Bangkok time because the assessment takes place in Thailand.

const BANGKOK = "Asia/Bangkok";

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

// A title may run over several lines (typed with Enter under Signatories).
const multiline = value => escapeHtml(value).split(String.fromCharCode(10)).join("<br>");

const dayText = date =>
  date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: BANGKOK });
const clock = date => date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: BANGKOK });
const longDate = value => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export const appointmentNumber = appointment => `APT-${String(appointment.id).slice(0, 8).toUpperCase()}`;

const CSS = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; background: #e9ebea; color: #000; font-family: Calibri, Carlito, "Segoe UI", "Noto Sans", Arial, sans-serif; font-size: 11pt; line-height: 1.55; }
  .sheet { width: 210mm; min-height: 297mm; margin: 24px auto; padding: 9mm 22mm 8mm; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.18); display: flex; flex-direction: column; }
  .letterhead { display: block; width: 100%; height: auto; }
  .rule { margin: 4px 0 12px; border-top: 1.5px solid #000; }

  .meta { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 8px; }
  .meta div + div { text-align: right; }
  .to { margin-bottom: 10px; }
  .subject { margin: 0 0 10px; font-weight: 700; }

  p { margin: 0 0 8px; text-align: justify; white-space: pre-wrap; }
  .details { width: 100%; border-collapse: collapse; margin: 2px 0 10px; }
  .details th { width: 200px; padding: 5px 10px; text-align: left; vertical-align: top; border: 1px solid #000; font-weight: 700; }
  .details td { padding: 5px 10px; vertical-align: top; border: 1px solid #000; }
  .when { font-weight: 700; }
  .crit { margin: 0 0 3px; }
  h2 { margin: 8px 0 3px; font-size: 11pt; font-weight: 700; text-decoration: underline; }
  .grow { flex: 1; min-height: 8px; }
  .closing { margin: 8px 0 0; text-align: right; padding-right: 26px; }
  .sign { margin-top: 4px; width: 280px; margin-left: auto; text-align: center; }
  .sign .line { border-top: 1px solid #000; padding-top: 6px; font-weight: 700; }
  .sign small { display: block; color: #000; font-size: 10.5pt; }
  .sign .sig { display: block; margin: 0 auto 4px; max-height: 64px; max-width: 230px; }
  .sign .space { height: 48px; }
  .foot { margin-top: 10px; padding-top: 6px; border-top: 1px solid #000; font-size: 8.5pt; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  @media (max-width: 800px) { .sheet { width: auto; min-height: 0; margin: 0; padding: 22px 16px; box-shadow: none; } .details th { width: 110px; } }
  @media print { body { background: #fff; } .sheet { width: auto; min-height: 296mm; margin: 0; box-shadow: none; } @page { size: A4; margin: 0; } }
`;

// The signature is copied into the appointment when it is offered or confirmed, so it never changes afterwards.
const signBlock = (signature, fallbackTitle) => {
  const name = [signature?.prefix?.trim(), signature?.name?.trim()].filter(Boolean).join(" ");
  const title = signature?.title?.trim() || (name ? fallbackTitle : "");
  // The council is printed under the title, unless the title already names it.
  const orgLine = /central islamic council/i.test(title) ? "" : `<small>The Central Islamic Council of Thailand</small>`;
  return `<div class="sign">${
    signature?.image ? `<img class="sig" src="${escapeHtml(signature.image)}" alt="">` : `<div class="space"></div>`
  }<div class="line">${escapeHtml(name || fallbackTitle)}</div>${title ? `<small>${multiline(title)}</small>` : ""}${orgLine}</div>`;
};

// `application` is { code, organisation }.
export function appointmentHtml(appointment, { application = {}, letterhead = letterheadUrl } = {}) {
  const start = new Date(appointment.scheduled_at);
  const end = new Date(start.getTime() + Number(appointment.duration_hours) * 3600_000);
  // an assessment over several days has a last day (a calendar day such as 2026-12-04, Bangkok time)
  const startDay = new Date(start.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  const lastDay = appointment.scheduled_end_date && appointment.scheduled_end_date > startDay ? appointment.scheduled_end_date : null;
  const lastDayText = lastDay
    ? new Date(`${lastDay}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : "";
  const issued = longDate(appointment.responded_at || appointment.updated_at || appointment.created_at);
  const reassessment = Number(appointment.round) > 1;
  // the criteria the administrator ticked (all of them when none were recorded)
  const ticked = new Set(Array.isArray(appointment.criteria) ? appointment.criteria : DEFAULT_CRITERIA);
  // the assessors the administrator named, one per line
  const assessorNames = String(appointment.assessor_names ?? "").split(String.fromCharCode(10)).map(name => name.trim()).filter(Boolean);
  const assessorList = assessorNames.length
    ? assessorNames.map((name, index) => `<div class="crit">${assessorNames.length > 1 ? `${index + 1}. ` : ""}${escapeHtml(name)}</div>`).join("")
    : "To be confirmed by the CICOT secretariat";
  // the type of assessment the administrator ticked
  const tickedTypes = new Set(Array.isArray(appointment.assessment_types) ? appointment.assessment_types : DEFAULT_ASSESSMENT_TYPES);
  const typeList = ASSESSMENT_TYPES.filter(item => tickedTypes.has(item.key))
    .map(item => escapeHtml(item.label))
    .join(", ");
  // only what the administrator ticked is printed
  const chosen = CRITERIA.filter(item => ticked.has(item.key));
  const criteriaList = chosen.length
    ? chosen.map((item, index) => `<div class="crit">${chosen.length > 1 ? `${index + 1}. ` : ""}${escapeHtml(item.label)}</div>`).join("")
    : "To be confirmed by the CICOT secretariat";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>On-site assessment appointment ${escapeHtml(appointmentNumber(appointment))}</title>
<style>${CSS}</style>
</head>
<body>
<div class="sheet">
  <img class="letterhead" src="${escapeHtml(letterhead)}" alt="The Central Islamic Council of Thailand">
  <div class="rule"></div>

  <div class="meta">
    <div>Ref. no.: ${escapeHtml(appointmentNumber(appointment))}</div>
    <div>${escapeHtml(issued)}</div>
  </div>
  <div class="to">To: ${escapeHtml(application.organisation ?? "The applicant")}<br>Application: ${escapeHtml(application.code ?? "-")}</div>

  <div class="subject">Subject: Appointment for the on-site assessment${reassessment ? " (re-assessment)" : ""}</div>

  <p>Dear Sir/Madam,</p>
  <p>With reference to your application for recognition as a Foreign Halal Certification Body, the documents you submitted have been reviewed. We confirm that the on-site assessment will take place as follows.</p>

  <table class="details">
    <tr><th>${lastDay ? "Dates" : "Date"}</th><td class="when">${escapeHtml(dayText(start))}${lastDay ? ` – ${escapeHtml(lastDayText)}` : ""}</td></tr>
    <tr><th>Time</th><td class="when">${escapeHtml(clock(start))} – ${escapeHtml(clock(end))}${lastDay ? " each day" : ""} <span style="font-weight:400">(GMT+7)</span></td></tr>
    <tr><th>Place</th><td>${escapeHtml(appointment.location || "To be confirmed by the CICOT secretariat")}</td></tr>
    <tr><th>Assignment</th><td>${reassessment ? `Round ${escapeHtml(appointment.round)} (re-assessment)` : `Round ${escapeHtml(appointment.round || 1)}`}</td></tr>
    <tr><th>Assessment Criteria and Reference documents</th><td>${criteriaList}</td></tr>
    <tr><th>Assessment Type</th><td>${typeList || "To be confirmed by the CICOT secretariat"}</td></tr>
    <tr><th>Assessor names</th><td>${assessorList}</td></tr>
  </table>

  ${
    appointment.admin_note
      ? `<h2>Preparation and notes</h2><p>${escapeHtml(appointment.admin_note)}</p>`
      : ""
  }

  <h2>Please note</h2>
  <p>An authorised representative of the organisation, and the persons named in your application, should be available on the day to answer questions and to show the original documents and records. Please make sure the people who will attend know the date and the place.</p>
  <p>If you cannot attend on this date, contact the CICOT secretariat as soon as possible and quote the reference number above, so that a new date can be arranged.</p>

  <div class="grow"></div>
  <p class="closing">Yours faithfully,</p>
  ${signBlock(appointment.signature, "Assessment coordinator")}

  <div class="foot"><span>Issued through the CICOT FHCB Recognition System</span><span>${escapeHtml(appointmentNumber(appointment))}</span></div>
</div>
<script>
  // Many assessors or long criteria: shrink the text a little to keep the letter on one page, but never below 10 pt. A longer letter runs on to a second page.
  (function () {
    var sheet = document.querySelector(".sheet");
    if (!sheet) return;
    function fit() {
      var limit = (297 / 25.4) * 96;
      var size = parseFloat(getComputedStyle(sheet).fontSize);
      for (var i = 0; i < 30 && sheet.scrollHeight > limit + 1 && size > 13.4; i++) {
        size -= 0.25;
        document.body.style.fontSize = size + "px";
      }
    }
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(fit);
  })();
</script>
</body>
</html>
`;
}

async function toDataUri(url) {
  try {
    const blob = await (await fetch(url, { headers: { Accept: "image/avif,image/webp,image/png,image/*,*/*;q=0.8" } })).blob();
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

const embeddedLetterhead = async () => (await toDataUri(letterheadUrl)) || letterheadUrl;

export async function downloadAppointmentLetter(appointment, application) {
  await saveHtmlAsPdf(
    appointmentHtml(appointment, { application, letterhead: await embeddedLetterhead() }),
    `appointment-letter-${application?.code ?? appointmentNumber(appointment)}.pdf`,
  );
}

