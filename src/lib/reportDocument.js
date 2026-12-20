// หน้าที่ของไฟล์นี้ ประกอบหน้ารายงานจากข้อมูลใบสมัคร ผลประเมิน และส่วนลงนาม
import cicotLogo from "../assets/logo-cicot.png";
import halalLogo from "../assets/halal-english.png";
import letterheadUrl from "../assets/cicot-letterhead.webp";
import { saveHtmlAsPdf } from "./pdf";
import { assessmentScore, parseReportTable, REVIEW_STATUSES } from "./reportVerification";
import { humaniseReport } from "../../supabase/functions/_shared/reportDrafts.js";

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

const longDate = value =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" });

export const reportNumber = report => `RPT-${String(report.id).slice(0, 8).toUpperCase()}`;
export const logoUrls = [cicotLogo, halalLogo];

const REPORT_CSS = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; background: #e9ebea; color: #111; font: 10pt/1.42 Calibri, "Segoe UI", Arial, sans-serif; overflow-wrap: anywhere; }
  .sheet { width: 210mm; max-width: 100%; min-height: 297mm; margin: 24px auto; padding: 16mm 24mm 13mm; background: #fff; box-shadow: 0 1px 6px #0002; }
  .letterhead { display: block; width: 100%; height: auto; }
  .masthead { padding-bottom: 3mm; border-bottom: 1px solid #1c4c3b; }
  .council { margin: 0; text-align: center; color: #1c4c3b; font-size: 13pt; font-weight: 700; }
  .department { margin: 0 0 4mm; text-align: center; color: #555; font-size: 11pt; }
  h1 { margin: 0 0 1mm; color: #1c4c3b; font-size: 20pt; }
  .subtitle { margin: 0 0 5mm; padding-bottom: 1mm; border-bottom: 1px solid #c99436; color: #555; font-size: 11pt; }

  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th, td { padding: 4px 6px; border: 1px solid #c6c6c6; text-align: left; vertical-align: top; }
  .facts th { width: 24%; background: #f0f0f0; }
  .attention { color: #a52020; font-weight: 700; }
  h2 { margin: 0 0 2mm; color: #1c4c3b; font-size: 13pt; break-after: avoid; }
  h3 { margin: 4mm 0 2mm; color: #1c4c3b; font-size: 11pt; break-after: avoid; }
  .lead { color: #555; font-style: italic; }
  .report-section { margin-top: 6mm; }
  p { margin: 0 0 2mm; }
  .prose, .finding, .request, .sign small { white-space: pre-wrap; }

  .items { table-layout: fixed; }
  .items thead th { color: #fff; background: #1c4c3b; }
  .items tr { break-inside: avoid; }
  .items .no { width: 8%; text-align: center; }
  .items .doc { width: 30%; }
  .items .status { width: 18%; text-align: center; }
  .items td.status { font-weight: 700; }
  .missing { background: #f9e3e3; }
  .issue { background: #fcf2df; }
  .complete { background: #e5f1eb; }
  .review .doc { width: 25%; }
  .review .file { width: 22%; }
  .review .status { width: 13%; }
  .review .no { width: 6%; }
  .items .numeric { width: 19%; text-align: center; }
  .tally { margin-top: 5mm; }
  .tally td { width: 33%; text-align: center; }
  .requests { margin: 0; padding-left: 5mm; }
  .requests li { margin-bottom: 2mm; }

  .sign { width: 65mm; max-width: 100%; margin: 6mm 0 0 auto; text-align: center; break-inside: avoid; }
  .sign img { display: block; margin: 0 auto 4px; max-height: 64px; max-width: 100%; }
  .sign .space { height: 52px; }
  .sign .line { border-top: 1px solid #111; padding-top: 6px; font-weight: 700; }
  .sign small { display: block; }
  .foot { margin-top: 6mm; color: #555; font-size: 9pt; font-style: italic; }
  .page-number { text-align: center; color: #555; font-size: 8pt; }
  .export-page { position: relative; }
  .export-page h2 { margin-top: 6mm; }
  .export-page .page-number { position: absolute; bottom: 7mm; left: 0; right: 0; }

  @media screen and (max-width: 640px) {
    .sheet { margin: 0; padding: 16px 14px; box-shadow: none; }
    th, td { padding-inline: 4px; }
    /* narrow columns: wider and smaller so "Correction required" wraps between words */
    .items { font-size: 8pt; }
    .items th, .items td.status { overflow-wrap: normal; }
    .items .no { width: 9%; }
    .items .status { width: 23%; }
    .review .doc { width: 23%; }
    .review .file { width: 20%; }
  }
  @page {
    size: A4;
    margin: 42mm 24mm 16mm;
    @bottom-center { content: "Page " counter(page) " of " counter(pages); color: #555; font: 8pt Calibri, Arial, sans-serif; }
  }
  @media print {
    body { background: #fff; }
    .sheet { margin: 0; padding: 0; min-height: 0; width: auto; box-shadow: none; }
    .masthead { position: fixed; top: -26mm; left: 0; right: 0; }
    .page-start { break-before: page; }
  }
`;

const signBlock = signature => {
  const name = [signature?.prefix?.trim(), signature?.name?.trim()].filter(Boolean).join(" ");
  const title = signature?.title?.trim() || (name ? "Reviewing officer" : "");
  const orgLine = /central islamic council/i.test(title) ? "" : "<small>The Central Islamic Council of Thailand</small>";
  return `<div class="sign">${signature?.image
    ? `<img src="${escapeHtml(signature.image)}" alt="">`
    : '<div class="space"></div>'}<div class="line">${escapeHtml(name || "Reviewing officer")}</div>${title ? `<small>${escapeHtml(title)}</small>` : ""}${orgLine}</div>`;
};

const lines = value => (value ?? "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const prose = (value, className = "prose") => value?.trim() ? `<p class="${className}">${escapeHtml(value)}</p>` : "";
const statusClass = status => ({ Complete: "complete", Partial: "issue", "Not met": "missing" })[status] ?? "";

function table(headers, rows, className = "") {
  return `<table class="items ${className}">
    <thead><tr>${headers.map(([label, style = ""]) => `<th scope="col" class="${style}">${escapeHtml(label)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(([value, style = ""]) => `<td class="finding ${style}">${escapeHtml(value)}</td>`).join("")}</tr>`).join("")}</tbody>
  </table>`;
}

function detailSections(sections = [], letter) {
  return sections.map((section, index) => {
    const [headers, ...rows] = parseReportTable(section.table);
    const width = Math.max(headers?.length ?? 0, ...rows.map(row => row.length));
    const heading = section.title?.trim();
    return `<div class="report-section">${heading ? `<h3>${letter}${index + 1} ${escapeHtml(heading)}</h3>` : ""}
      ${prose(section.text)}
      ${headers && rows.length ? table(
        Array.from({ length: width }, (_, i) => [headers[i] ?? ""]),
        rows.map(row => Array.from({ length: width }, (_, i) => [row[i] ?? "", statusClass(row[i]?.trim())])),
      ) : ""}
      ${prose(section.notes)}
    </div>`;
  }).join("");
}

function completenessTable(review) {
  const tally = REVIEW_STATUSES.map(status => {
    const numbers = review.flatMap((row, i) => row.status === status ? [i + 1] : []);
    return { status, numbers };
  });
  return `${table(
    [["No.", "no"], ["Required document", "doc"], ["File submitted", "file"], ["Status", "status"], ["Finding"]],
    review.map((row, i) => [[i + 1, "no"], [row.document], [row.file], [row.status, `status ${statusClass(row.status)}`], [row.finding]]),
    "review",
  )}
  <table class="tally"><tbody>
    <tr>${tally.map(({ status, numbers }) => `<th scope="col" class="${statusClass(status)}">${status} — ${numbers.length} item(s)</th>`).join("")}</tr>
    <tr>${tally.map(({ numbers }) => `<td>${numbers.join(", ") || "—"}</td>`).join("")}</tr>
  </tbody></table>`;
}

function requestLists(groups) {
  let next = 1;
  return groups.map((group, i) => {
    const requests = lines(group.text);
    const start = next;
    next += requests.length;
    return `${group.title?.trim() ? `<h3>B.${i + 1} ${escapeHtml(group.title)}</h3>` : ""}
      <ol class="requests" start="${start}">${requests.map((item, index) => `<li value="${start + index}">${escapeHtml(item)}</li>`).join("")}</ol>`;
  }).join("");
}

export function reportHtml(report, { letterhead = letterheadUrl } = {}) {
  const application = report.fhcb_applications;
  report = { ...report, summary: humaniseReport(report.summary ?? ""), items: humaniseReport(report.items ?? []), title: humaniseReport(report.title ?? "") };
  const items = (report.items ?? []).filter(item => item.kind === "missing" || item.kind === "issue");
  const missing = items.filter(item => item.kind === "missing");
  const issues = items.length - missing.length;
  const issued = report.sent_at ? longDate(report.sent_at) : "Draft";
  // Reports written before the wording was changed are cleaned here too: the reader never sees how the review was done.
  const details = humaniseReport(report.verification ?? {});
  // The cover shows the day of the review: the day it was sent, or today while it is still a draft.
  const reviewDay = longDate(details.reviewDate || report.sent_at || new Date().toISOString());
  const review = details.review ?? [];
  const requests = (details.requests ?? []).filter(group => lines(group.text).length);
  const criteria = details.criteria ?? [];
  const score = assessmentScore(criteria);
  const points = lines(details.summaryPoints);
  const hasFindings = items.length || requests.length || review.some(row => row.status && row.status !== "Complete") || details.inconsistencies?.length;
  const organisation = [application?.form1?.company_name, application?.form1?.country].filter(Boolean).join(" — ");
  const outcome = [
    missing.length && `${missing.length} missing document${missing.length === 1 ? "" : "s"}`,
    issues && `${issues} point${issues === 1 ? "" : "s"} to correct`,
  ].filter(Boolean).join(", ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(report.title)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>
<main class="sheet">
  <header class="masthead">
    <img class="letterhead" src="${escapeHtml(letterhead)}" alt="The Central Islamic Council of Thailand">
  </header>
  <div class="report-content">
    <div class="cover">
      <p class="council">THE CENTRAL ISLAMIC COUNCIL OF THAILAND (CICOT)</p>
      <p class="department">Halal Affairs Department</p>
      <h1>Document Verification Report</h1>
      <p class="subtitle">${escapeHtml(details.subtitle?.trim() || "Recognition of a Foreign Halal Certification Body")}</p>
      <table class="facts">
        <tr><th scope="row">FHCB</th><td>${escapeHtml(organisation || "The applicant")}</td></tr>
        <tr><th scope="row">Reference</th><td>${escapeHtml(details.reference?.trim() || `${application?.application_code ?? reportNumber(report)}, dated ${reviewDay}${review.length ? ` — ${review.length} required documents` : ""}`)}</td></tr>
        ${details.filesExamined?.trim() ? `<tr><th scope="row">Files examined</th><td>${escapeHtml(details.filesExamined)}</td></tr>` : ""}
        <tr><th scope="row">Date of review</th><td>${escapeHtml(reviewDay)}</td></tr>
        <tr><th scope="row">Outcome</th><td class="${hasFindings ? "attention" : ""}">${escapeHtml(details.outcome?.trim() || outcome || (hasFindings ? "See the verification findings below." : "No missing documents or points to correct"))}</td></tr>
        ${score !== null ? `<tr><th scope="row">Assessment score</th><td class="attention">${score.toFixed(1)} out of 100 against the CICOT weighing, see the Appendix</td></tr>` : criteria.length ? `<tr><th scope="row">Assessment score</th><td class="attention">To be completed by the reviewer, see the Appendix</td></tr>` : ""}
      </table>
    </div>

    ${report.summary || points.length ? `<section class="report-section"><h2>Executive summary</h2>${prose(report.summary)}${points.length ? `<ul>${points.map(point => `<li>${escapeHtml(point)}</li>`).join("")}</ul>` : ""}</section>` : ""}

    ${review.length ? `<section class="report-section"><h2 class="page-start">Part A — ${details.aiFormNumber ? "Form document findings" : `Completeness check against the ${review.length} required documents`}</h2>
      ${prose(details.reviewIntro, "lead prose")}${completenessTable(review)}</section>` : ""}
    ${items.length ? `<section class="report-section">
      <h2>${review.length ? "Application corrections" : "Part A — Document verification findings"}</h2>
      <table class="items">
        <thead><tr><th scope="col" class="no">No.</th><th scope="col" class="doc">Document / form</th><th scope="col" class="status">Status</th><th scope="col">Finding</th></tr></thead>
        <tbody>${items.map((item, index) => `<tr><td class="no">${index + 1}</td><th scope="row">${escapeHtml(item.label)}</th><td class="status ${item.kind}">${item.kind === "missing" ? "Missing" : "Correction required"}</td><td class="finding">${escapeHtml(item.text)}</td></tr>`).join("")}</tbody>
      </table>
    </section>` : ""}

    ${requests.length || missing.length ? `<section class="report-section">
      <h2 class="${requests.length ? "page-start" : ""}">Part B — Documents to be requested from the FHCB</h2>
      ${prose(details.requestIntro?.trim() || "Please submit the following documents through the FHCB Recognition System.", "lead prose")}
      ${requests.length ? requestLists(requests) : `<ol class="requests">${missing.map(item => `<li class="request"><strong>${escapeHtml(item.label)}</strong>${item.text ? ` — ${escapeHtml(item.text)}` : ""}</li>`).join("")}</ol>`}
    </section>` : ""}
    ${details.inconsistencies?.length ? `<section class="report-section">
      <h2 class="page-start">Part C — Detail inconsistencies between documents</h2>
      ${prose(details.inconsistencyIntro, "lead prose")}${detailSections(details.inconsistencies, "C.")}
    </section>` : ""}

    <section class="report-section">
      <h2 class="${review.length ? "page-start" : ""}">Conclusion</h2>
      ${prose(details.conclusion?.trim() || (hasFindings
        ? "Please address the findings listed in this report through the CICOT FHCB Recognition System. The submission will be reviewed again after the requested updates are received."
        : "This document review identified no missing documents or points to correct."))}
    </section>
    ${criteria.length || details.scoreDetails?.length ? `<section class="report-section">
      <h2 class="page-start">Appendix — Weighted assessment score</h2>
      ${score !== null ? `<p class="attention">Overall result: ${score.toFixed(1)} out of 100.</p>` : ""}
      ${prose(details.scoreIntro, "lead prose")}
      ${criteria.length ? table([["Criterion"], ["Weight", "numeric"], ["Score", "numeric"], ["Points awarded", "numeric"]], [
        ...criteria.map(row => [[row.name], [row.weight === "" ? "—" : `${row.weight}%`, "numeric"], [row.score === "" ? "—" : `${row.score}%`, "numeric"], [score === null ? "—" : (Number(row.weight) * Number(row.score) / 100).toFixed(1), "numeric"]]),
        ...(score === null ? [] : [[["Total"], ["100%", "numeric"], ["", "numeric"], [score.toFixed(1), "numeric"]]]),
      ]) : ""}
      ${detailSections(details.scoreDetails, "D.")}
    </section>` : ""}
    ${signBlock(report.signature)}
    <div class="foot">Prepared by the Halal Affairs Department, CICOT${report.sent_at ? ` — ${escapeHtml(issued)}` : ""}</div>
  </div>
</main>
</body>
</html>
`;
}

async function embeddedLetterhead() {
  try {
    const response = await fetch(letterheadUrl);
    if (!response.ok) return letterheadUrl;
    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return letterheadUrl;
  }
}

// The download uses measured HTML pages so that table headers and the letterhead repeat.
function paginateReport(doc, pageHeight) {
  const original = doc.querySelector(".sheet");
  const masthead = original.querySelector(".masthead");
  const source = original.querySelector(".report-content");
  const pages = [];
  let page;
  let content;

  function newPage() {
    page = original.cloneNode(false);
    page.classList.add("export-page");
    // Round down to stay within the PDF renderer's A4 slice.
    page.style.minHeight = `${pageHeight - 1}px`;
    content = source.cloneNode(false);
    page.append(masthead.cloneNode(true), content);
    doc.body.append(page);
    pages.push(page);
  }

  const fits = () => page.getBoundingClientRect().height <= pageHeight - 1;
  const blocks = node => Array.from(node.children).flatMap(child =>
    child.matches(".report-section") ? blocks(child) : [child],
  );
  let pending = [];
  let overflow = false;
  newPage();

  function append(block) {
    const nodes = [...pending, block];
    pending = [];
    const occupied = content.childElementCount > 0;
    content.append(...nodes);
    if (!fits() && occupied) {
      newPage();
      content.append(...nodes);
    }
    if (!fits()) overflow = true;
  }

  function appendRows(container, rows, target) {
    let fragment;
    let destination;
    rows.forEach((row, index) => {
      if (!fragment) {
        fragment = container.cloneNode(true);
        destination = target(fragment, index);
        destination.replaceChildren(row.cloneNode(true));
        append(fragment);
        return;
      }
      const clone = row.cloneNode(true);
      destination.append(clone);
      if (!fits()) {
        clone.remove();
        newPage();
        fragment = container.cloneNode(true);
        destination = target(fragment, index);
        destination.replaceChildren(clone);
        append(fragment);
      }
    });
  }

  for (const block of blocks(source)) {
    if (block.matches(".page-start") && content.childElementCount && !pending.length) newPage();
    if (block.matches("h2, h3, .lead")) {
      pending.push(block.cloneNode(true));
    } else if (block.matches("table.items") && block.tBodies[0]?.rows.length) {
      appendRows(block, Array.from(block.tBodies[0].rows), table => table.tBodies[0]);
    } else if (block.matches("ol, ul") && block.children.length) {
      appendRows(block, Array.from(block.children), (list, index) => {
        if (list.tagName === "OL") list.start += index;
        return list;
      });
    } else {
      append(block.cloneNode(true));
    }
  }
  if (pending.length) {
    append(pending.pop());
  }
  if (overflow) {
    pages.forEach(sheet => sheet.remove());
    return [original];
  }

  original.remove();
  pages.forEach((sheet, index) => {
    const footer = doc.createElement("div");
    footer.className = "page-number";
    footer.textContent = `Page ${index + 1} of ${pages.length}`;
    sheet.append(footer);
  });
  return pages;
}

const filename = report => `review-report-${report.fhcb_applications?.application_code ?? "report"}.pdf`;

export async function downloadReport(report) {
  await saveHtmlAsPdf(reportHtml(report, { letterhead: await embeddedLetterhead() }), filename(report), { paginate: paginateReport });
}

