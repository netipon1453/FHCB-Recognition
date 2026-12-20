// หน้าที่ของไฟล์นี้ สร้างหน้าต่างยืนยันผลการตรวจและรับรายละเอียดก่อนเรียกคำสั่งเปลี่ยนสถานะ
import Swal from "sweetalert2";
import { fetchLatestAiReview } from "../../lib/adminApi";
import { formReviewSummary } from "../../lib/formReviews";
import { signatureReminder } from "../../lib/signatures";
import { applicantIssues, reportWording } from "../../../supabase/functions/_shared/reportCicot.js";
import { aiSummaryFor, collectReportInputs, documentSlots, findMissingDocuments } from "../../lib/reports";

const GREEN = "#0b6b3a";
const RED = "#c0392b";
const AMBER = "#d97706";
const TEAL = "#0e7490";

const isReopening = (app, status) => (app.status === "approved" || app.status === "rejected") && status !== app.status;

const DIALOGS = {
  approved: {
    icon: "question",
    title: "Approve this application?",
    confirmText: "Approve",
    confirmColor: GREEN,
    inputLabel: "Message to the applicant (optional)",
    inputPlaceholder: "The applicant will see this on their dashboard",
    reasonRequired: false,
  },
  correction: {
    icon: "warning",
    title: "Return this application for correction?",
    confirmText: "Return for correction",
    confirmColor: AMBER,
    inputLabel: "What must the applicant correct?",
    inputPlaceholder: "The applicant will see this on their dashboard and can edit and resubmit without paying again",
    reasonRequired: true,
  },
  onsite: {
    icon: "question",
    title: "Documents passed, on-site assessment pending?",
    confirmText: "Pass documents",
    confirmColor: TEAL,
    inputLabel: "Note about the on-site assessment (optional)",
    inputPlaceholder: "For example the planned date. The applicant sees this on their dashboard",
    reasonRequired: false,
    detail: "A provisional certificate marked \"On-site assessment pending\" is issued. The application then waits for the on-site result.",
  },
  onsite_failed: {
    icon: "warning",
    title: "Inspection not passed?",
    confirmText: "Not passed",
    confirmColor: AMBER,
    inputLabel: "What must the applicant fix before the next inspection?",
    inputPlaceholder: "The applicant sees this on their dashboard",
    reasonRequired: true,
    detail: "The applicant fixes these points, then you offer dates for a new inspection round.",
  },
  rejected: {
    icon: "warning",
    title: "Reject this application permanently?",
    confirmText: "Reject",
    confirmColor: RED,
    inputLabel: "Reason for rejection (final, the applicant cannot edit or resubmit)",
    inputPlaceholder: "The applicant will see this reason on their dashboard",
    reasonRequired: true,
  },
};

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const FIELD = "width:100%;box-sizing:border-box;margin:2px 0 8px;padding:6px 8px;border:1px solid #d1d5db;border-radius:6px;font:inherit;";
const LABEL = "display:block;font-size:0.78rem;font-weight:600;margin-top:4px;";

// The reason behind a decision, written for the team. The applicant never sees it; it goes into the notes and the history next to the
// status change. Required for the decisions that need explaining (reject, reopen, approving despite warnings).
// Only shown when it is required. When there is already a message box, a second optional box just repeats it.
const internalBlock = required =>
  !required ? "" : `<div style="text-align:left;margin-top:10px"><span style="${LABEL}">Internal reason ${required ? "(required)" : "(optional)"} · only administrators see this</span><textarea id="int-reason" style="${FIELD}min-height:56px" placeholder="Why do you decide this? What did you check or accept?"></textarea></div>`;
const readInternal = () => document.getElementById("int-reason")?.value.trim() ?? "";
const needsInternal = required => {
  if (!required || readInternal()) return false;
  Swal.showValidationMessage("Write the internal reason: it is kept in the history for the team.");
  return true;
};

// Documents passed, on-site pending. The dates and the plan of the visit are arranged afterwards, on the On-site tab, where everything
// about the round is in one place.
async function askForOnsite(app, subject, warningHtml = "") {
  const reassess = app.status === "onsite_failed";
  const reminder = await signatureReminder("certificate");
  const { isConfirmed, value } = await Swal.fire({
    icon: "question",
    title: reassess ? "Start a new inspection round?" : "Documents passed, on-site assessment pending?",
    html: `<div style="text-align:left;font-size:0.88rem">
      <p style="margin:0 0 6px">${escapeHtml(subject)}</p>
      <p style="margin:0 0 8px;color:#6b7280">${reassess ? "The application goes back to on-site pending." : "A provisional certificate marked \"On-site assessment pending\" is issued."}</p>
      ${warningHtml}
      <p style="margin:0 0 4px">Set the visit date and assessment plan (type, criteria, assessors, place), then submit the appointment to the applicant on the <b>On-site</b> tab afterwards.</p>
      ${reassess ? "" : reminder}
      <span style="${LABEL}">Note to the applicant (optional)</span>
      <textarea id="os-note" style="${FIELD}min-height:60px" placeholder="The applicant sees this on their dashboard"></textarea>
      ${internalBlock(false)}
    </div>`,
    showCancelButton: true,
    confirmButtonText: reassess ? "Start new round" : "Pass documents",
    confirmButtonColor: TEAL,
    focusConfirm: false,
    preConfirm: () => ({ message: document.getElementById("os-note")?.value ?? "", internal: readInternal() }),
  });

  if (!isConfirmed) return { confirmed: false };
  return { confirmed: true, message: String(value.message ?? "").trim(), internal: value.internal, appointment: null };
}

const FORM_TITLES = [
  "Form 1 · Organisation and contact",
  "Form 2 · Registration",
  "Form 3 · Audit and affiliation",
  "Form 4 · Halal regulation, fatwa, standards and guidelines",
  "Form 5 · Supporting documents",
  "Form 6 · Personnel and scope",
];
const MISSING_TEXT = "This document has not been uploaded. Please upload it.";

// Return for correction: the administrator ticks exactly what the applicant has to send again or correct, with a reason for
// each. The applicant is then asked for those items only (see the correction page).
async function askForCorrection(app, subject) {
  const flaggedForms = new Map((await formReviewSummary(app.id)).issues.map(item => [item.no, item.note]));
  const missing = new Map(findMissingDocuments(app).map(slot => [slot.field, slot]));
  const labels = new Map(documentSlots(app).map(slot => [slot.field, slot.label]));
  const uploaded = [...new Set((app.docs || []).map(doc => doc.field))].filter(field => !missing.has(field));
  // What the latest finished AI check found, per uploaded document: those are ticked with the AI's own words as the reason.
  const { review } = await fetchLatestAiReview(app.id);
  // The message is filled in by the AI check when it has finished, so the executive summary of the report is not left to be typed.
  let aiSummary = "";
  try {
    aiSummary = await aiSummaryFor(app, review);
  } catch (error) {
    console.warn("Could not read the AI summary:", error);
  }
  const found = new Map();
  if (review?.status === "done") {
    (review.result?.documents ?? []).forEach(result => {
      // only what the applicant can correct is ticked and written as a reason
      const issues = applicantIssues(result.issues).map(reportWording);
      if (!result.readable || !issues.length) return;
      (app.docs || []).filter(doc => doc.name === result.file).forEach(doc => found.set(doc.field, issues.join(" ")));
    });
  }
  // The answers of each form that the AI check found wrong (Form 1 to 6): those forms are ticked too.
  const aiForms = new Set();
  if (review?.status === "done") {
    const byForm = new Map();
    // a point from reading a whole form is not ticked for the administrator: it is added only after being checked
    (review.result?.forms ?? []).filter(item => item.source !== "read").forEach(item => byForm.set(item.form, [...(byForm.get(item.form) ?? []), item.detail ? `${item.title} (${item.detail})` : item.title]));
    byForm.forEach((list, no) => {
      if (flaggedForms.has(no)) return;
      aiForms.add(no);
      flaggedForms.set(no, list.join("; "));
    });
  }
  const docRows = [
    ...[...missing.values()].map(slot => ({ field: slot.field, label: slot.label, missing: true })),
    ...uploaded.map(field => ({ field, label: labels.get(field) || field, missing: false, ai: found.get(field) ?? "" })),
  ];

  // One row: a tick, and the reason field only once it is ticked, so the list stays short and readable.
  const rowHtml = ({ kind, key, label, on, tag, reason, placeholder, extra = "" }) =>
    `<div class="rc-row${on ? " on" : ""}"><label class="rc-pick"><input type="checkbox" data-${kind}="${escapeHtml(key)}" data-label="${escapeHtml(label)}" ${extra} ${on ? "checked" : ""}><span class="rc-name">${escapeHtml(label)}</span>${tag ? `<span class="rc-tag">${tag}</span>` : ""}</label><input type="text" class="rc-reason" data-${kind}-reason="${escapeHtml(key)}" placeholder="${placeholder}" value="${escapeHtml(reason ?? "")}" ${on ? "" : "hidden"}></div>`;
  const group = (title, rows, restTitle, restRows, openWhenAlone = true) =>
    `${rows.length ? `<div class="rc-group-title">${title}</div>${rows.join("")}` : ""}${restRows.length ? `<details class="rc-rest"${!rows.length && openWhenAlone ? " open" : ""}><summary>${restTitle} (${restRows.length})</summary>${restRows.join("")}</details>` : ""}`;

  const docItem = row =>
    rowHtml({
      kind: "doc",
      key: row.field,
      label: row.label,
      on: row.missing || Boolean(row.ai),
      tag: row.missing ? '<span class="rc-bad">missing</span>' : row.ai ? '<span class="rc-ai">found by the AI check</span>' : "",
      reason: row.missing ? MISSING_TEXT : row.ai,
      placeholder: "What is wrong with it? (shown to the applicant)",
      extra: `data-missing="${row.missing}"`,
    });
  const docHtml = group(
    "Needs attention",
    docRows.filter(row => row.missing || row.ai).map(docItem),
    "Other documents",
    docRows.filter(row => !row.missing && !row.ai).map(docItem),
    false,
  );
  const formItem = (title, index) =>
    rowHtml({
      kind: "form",
      key: `form${index + 1}`,
      label: title,
      on: flaggedForms.has(index + 1),
      tag: flaggedForms.has(index + 1) ? (aiForms.has(index + 1) ? '<span class="rc-ai">found by the AI check</span>' : '<span class="rc-flag">flagged in your review</span>') : "",
      reason: flaggedForms.get(index + 1) ?? "",
      placeholder: "Which answers must be corrected?",
    });
  const formHtml = group(
    "Flagged in your review",
    FORM_TITLES.flatMap((title, index) => (flaggedForms.has(index + 1) ? [formItem(title, index)] : [])),
    "Other forms",
    FORM_TITLES.flatMap((title, index) => (flaggedForms.has(index + 1) ? [] : [formItem(title, index)])),
  );

  const { isConfirmed, value } = await Swal.fire({
    icon: "warning",
    width: 780,
    customClass: { popup: "rc-dialog" },
    title: "Return this application for correction?",
    html: `<div class="rc-body">
      <p class="rc-subject">${escapeHtml(subject)}</p>
      <p class="rc-help">Tick what the applicant must fix and say why. They will only be asked for these items, without paying again.</p>

      <h3 class="rc-section">Documents to send again</h3>
      ${docHtml || '<p class="rc-help">No documents uploaded.</p>'}

      <h3 class="rc-section">Forms with answers to correct</h3>
      ${formHtml}

      <label class="rc-full"><input type="checkbox" id="rc-full"> <b>Full revision</b> · let the applicant correct any part of the application</label>

      <h3 class="rc-section">Executive summary</h3>
      <textarea id="rc-message" rows="${aiSummary ? 6 : 3}" class="rc-message" placeholder="A short summary of what was found. The applicant sees it on their dashboard and at the top of the report.">${escapeHtml(aiSummary)}</textarea>
      ${aiSummary ? '<p class="rc-hint">Filled in from the findings of the review. Change it if something is wrong.</p>' : ""}
      ${internalBlock(false)}
      <p class="rc-count" id="rc-count" role="status"></p>
    </div>`,
    didOpen: popup => {
      const count = popup.querySelector("#rc-count");
      const refresh = () => {
        const n = popup.querySelectorAll("input[data-doc]:checked, input[data-form]:checked").length;
        count.textContent = n ? `${n} item${n === 1 ? "" : "s"} selected` : "Nothing selected yet";
      };
      popup.addEventListener("change", event => {
        const box = event.target;
        if (!box.matches("input[data-doc], input[data-form]")) return;
        const row = box.closest(".rc-row");
        row.classList.toggle("on", box.checked);
        const reason = row.querySelector(".rc-reason");
        reason.hidden = !box.checked;
        if (box.checked && !reason.value) reason.focus();
        refresh();
      });
      refresh();
    },
    showCancelButton: true,
    confirmButtonText: "Return for correction",
    confirmButtonColor: AMBER,
    focusConfirm: false,
    preConfirm: () => {
      const popup = Swal.getPopup();
      const checked = selector => [...popup.querySelectorAll(selector)].filter(box => box.checked);
      const docs = checked("input[data-doc]").map(box => {
        const field = box.dataset.doc;
        return {
          field,
          label: box.dataset.label,
          missing: box.dataset.missing === "true",
          text: popup.querySelector(`[data-doc-reason="${CSS.escape(field)}"]`).value.trim(),
        };
      });
      const forms = checked("input[data-form]").map(box => ({
        form: box.dataset.form,
        label: box.dataset.label,
        text: popup.querySelector(`[data-form-reason="${box.dataset.form}"]`).value.trim(),
      }));
      const full = popup.querySelector("#rc-full").checked;
      const message = popup.querySelector("#rc-message").value.trim();

      if (!docs.length && !forms.length && !full) return Swal.showValidationMessage("Tick at least one document or form, or choose a full revision.");
      if (docs.some(item => !item.text) || forms.some(item => !item.text)) return Swal.showValidationMessage("Write a short reason for every ticked item.");
      if (!message) return Swal.showValidationMessage("Write the executive summary.");
      return { docs, forms, full, message, internal: readInternal() };
    },
  });

  if (!isConfirmed) return { confirmed: false };
  const { message, internal, ...correction } = value;
  return { confirmed: true, message, internal, correction };
}

// Things worth a look before an application is approved without an on-site assessment. They warn; they never block.
async function approvalWarnings(app) {
  const warnings = [];
  const missing = findMissingDocuments(app);
  if (missing.length) {
    const names = missing.slice(0, 4).map(slot => slot.label).join(", ");
    warnings.push(`${missing.length} required document(s) are missing: ${names}${missing.length > 4 ? ", …" : ""}`);
  }
  try {
    const { review } = await fetchLatestAiReview(app.id);
    if (!review) warnings.push("The AI document check has not been run.");
    else if (review.status === "failed") warnings.push("The last AI document check failed.");
    else if (review.status === "running") warnings.push("The AI document check is still running.");
    else {
      const inputs = collectReportInputs(app, review);
      const points = inputs.fromAi.length + inputs.toConfirm;
      if (points) warnings.push(`The AI check found ${points} point(s) to look at.`);
    }
  } catch (error) {
    console.warn("Could not read the AI check:", error);
  }
  return warnings;
}

// Passing the documents or approving an application without an on-site assessment depends on the form review: a form that still
// needs a fix stops it, and a form that was not marked OK is only a warning.
async function reviewGate(app, subject) {
  const { issues, pending, unavailable } = await formReviewSummary(app.id);
  if (unavailable) return { blocked: false, warnings: [] };
  if (issues.length) {
    await Swal.fire({
      icon: "error",
      title: "Some forms still need a fix",
      html: `<div style="text-align:left;font-size:.88rem"><p style="margin:0 0 8px">${escapeHtml(subject)}</p><ul style="margin:0 0 10px 18px;padding:0">${issues
        .map(item => `<li><b>Form ${item.no}</b>: ${escapeHtml(item.note || "needs a fix")}</li>`)
        .join("")}</ul>Return the application for correction, or remove the flag from the form if it is fine after all.</div>`,
      confirmButtonColor: AMBER,
    });
    return { blocked: true, warnings: [] };
  }
  return { blocked: false, warnings: pending.length ? [`Not marked OK yet: ${pending.map(no => `Form ${no}`).join(", ")}.`] : [] };
}

export async function askForDecision(app, status) {
  const subject = `${app.ref} — ${app.org}`;
  const firstPass = status === "onsite" && app.status !== "onsite_failed" && !isReopening(app, status);
  const approvalWithoutOnsite = status === "approved" && app.status !== "onsite" && app.status !== "onsite_failed" && !isReopening(app, status);
  let gateWarnings = [];
  if (firstPass || approvalWithoutOnsite) {
    const gate = await reviewGate(app, subject);
    if (gate.blocked) return { confirmed: false };
    gateWarnings = gate.warnings;
  }
  const gateHtml = gateWarnings.length
    ? `<div style="text-align:left;margin:0 0 10px;padding:8px 12px;background:#fff7ed;border-left:4px solid #d97706;font-size:.85rem"><b>Check before passing</b><ul style="margin:4px 0 0 18px;padding:0">${gateWarnings.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`
    : "";
  if (status === "onsite" && !isReopening(app, status)) return askForOnsite(app, subject, gateHtml);
  if (status === "correction" && !isReopening(app, status)) return askForCorrection(app, subject);

  if (isReopening(app, status)) {
    const { isConfirmed, value } = await Swal.fire({
      icon: "question",
      title: "Reopen this application?",
      html: `<div style="text-align:left;font-size:.88rem">${escapeHtml(subject)} will go back to the review queue. Its form checks start again, and the certificate is issued again if it is approved again.${internalBlock(true)}</div>`,
      showCancelButton: true,
      confirmButtonText: "Reopen",
      confirmButtonColor: GREEN,
      focusConfirm: false,
      preConfirm: () => (needsInternal(true) ? false : { internal: readInternal() }),
    });
    return isConfirmed ? { confirmed: true, internal: value.internal } : { confirmed: false };
  }

  let dialog = DIALOGS[status];
  if (!dialog) return { confirmed: true };
  if (status === "approved") {
    const afterOnsite = app.status === "onsite" || app.status === "onsite_failed";
    dialog = {
      ...dialog,
      title: afterOnsite ? "On-site assessment passed?" : "Approve as complete?",
      confirmText: afterOnsite ? "Onsite passed" : "Approve",
      detail: "The application becomes complete and a full certificate is issued.",
    };
  }
  if (status === "onsite" && app.status === "onsite_failed") {
    dialog = { ...dialog, title: "Schedule a new on-site assessment?", confirmText: "Schedule reassessment", detail: "The application goes back to on-site pending." };
  }

  const warnings = status === "approved" && app.status !== "onsite" ? [...gateWarnings, ...(await approvalWarnings(app))] : [];
  const reminder = status === "approved" ? await signatureReminder("certificate") : "";
  const intro = dialog.detail ? `${subject} — ${dialog.detail}` : subject;
  const warningHtml = warnings.length
    ? `<div style="text-align:left;margin:12px 0 0;padding:8px 12px;background:#fff7ed;border-left:4px solid #d97706;font-size:.85rem"><b>Check before approving</b><ul style="margin:4px 0 0 18px;padding:0">${warnings.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>`
    : "";

  // Rejecting, and approving in spite of warnings, must be explained to the team.
  const internalRequired = status === "rejected" || (status === "approved" && warnings.length > 0);
  const { isConfirmed, value } = await Swal.fire({
    icon: warnings.length ? "warning" : dialog.icon,
    title: dialog.title,
    html: `${escapeHtml(intro)}${warningHtml}${reminder}${internalBlock(internalRequired)}`,
    input: "textarea",
    inputLabel: dialog.inputLabel,
    inputPlaceholder: dialog.inputPlaceholder,
    // Always starts empty: the previous message belongs to the previous decision and must not be sent again by accident.
    inputValue: "",
    inputValidator: reason => (dialog.reasonRequired && !reason.trim() ? "A reason is required." : undefined),
    preConfirm: reason => (needsInternal(internalRequired) ? false : { message: reason.trim(), internal: readInternal() }),
    showCancelButton: true,
    confirmButtonText: warnings.length ? "Approve anyway" : dialog.confirmText,
    confirmButtonColor: dialog.confirmColor,
  });

  return isConfirmed ? { confirmed: true, message: value.message, internal: value.internal } : { confirmed: false };
}
