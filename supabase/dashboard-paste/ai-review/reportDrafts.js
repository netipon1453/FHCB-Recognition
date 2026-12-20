// หน้าที่ของไฟล์นี้ แปลงผลตรวจเป็นร่างรายงานรวมและรายฟอร์ม โดยใช้ข้อมูลเดียวกันทั้งหน้าเว็บและ Edge Function
import { applicantIssues, askText, reportWording, reviewerNotesLast, appForms, buildConclusion, buildPartA, buildPartC, buildRequests, buildScore, buildSummary, notAskedRows, skippedForms } from "./reportCicot.js";

export const FORM_TITLES = [
  "Form 1 · Organisation and contact",
  "Form 2 · Registration",
  "Form 3 · Audit and affiliation",
  "Form 4 · Halal regulation, fatwa, standards and guidelines",
  "Form 5 · Supporting documents",
  "Form 6 · Personnel and scope",
];

// Same list as supabase/functions/ai-review/required-documents.ts and documents.ts, so the report and the AI check agree.
const REQUIRED_DOCUMENTS = [
  { field: "application-logo", label: "Organisation logo" },
  { field: "registration-certificate", label: "Business registration certificate" },
  { field: "audit-report", label: "Internal audit report" },
  { field: "halal-regulation-file", label: "Standards / guidelines document", when: { form: "f4", key: "halal_regulation_yes" } },
  { field: "certification-process", label: "Certification process and management system" },
  { field: "fhcb-processes", label: "FHCB halal processes" },
  { field: "fhcb-terms-conditions", label: "Terms & conditions" },
  { field: "HalalApplicationFormClient", label: "Client application form" },
  { field: "officialCertificate", label: "Official halal certificate" },
  { field: "otherDocuments", label: "Organisation chart, statute or constitution" },
  { field: "signature", label: "Authorised signature" },
];

// Documents that are not always required but can still be flagged for correction.
const OTHER_DOCUMENTS = [
  { field: "international-standards", label: "International standards accreditation" },
  { field: "other-country-recognition", label: "Recognition from other countries" },
  { field: "Attach-Halal-certificate-proof", label: "Halal certificate proof (certified company)" },
  { field: "abattoir-halal-certificate", label: "Halal certificate proof (abattoir)" },
  { field: "sop-approval", label: "Approval procedure (SOP)" },
  { field: "logo-guidelines", label: "Halal certificate and logo guidelines" },
  { field: "surveillance", label: "Surveillance procedure" },
  { field: "internal-audit-samples", label: "Internal audit documents" },
  { field: "officialHalalLogo", label: "Official halal logo" },
  { field: "statutoryDeclaration", label: "Statutory declaration" },
  { field: "certificateRegistration", label: "Certificate registration" },
  { field: "proofBilling", label: "Proof of billing" },
];

const PERSON_SECTIONS = {
  president: "President / Chairman",
  overallInCharge: "Halal Certification Overall In-Charge",
  shariahAdvisoryBoard: "Shariah Advisory Board",
  technicalAuditors: "Technical Auditor",
  halalAuditors: "Halal Auditor",
  shariahAuditors: "Shariah Auditor",
};

const PERSON_FILES = {
  photo: "Photo",
  appointmentLetter: "Appointment letter",
  jobDescription: "Job description",
  educationCertificates: "Educational certificate",
  trainingCertificates: "Training certificate",
  tasCertificate: "TAS 8400-2025 certificate",
};

export const REQUIRED_FORM = {
  "application-logo": 1,
  "registration-certificate": 2,
  "audit-report": 3,
  "halal-regulation-file": 4,
  "certification-process": 4,
  "fhcb-processes": 4,
  "fhcb-terms-conditions": 4,
  HalalApplicationFormClient: 5,
  officialCertificate: 5,
  otherDocuments: 5,
  signature: 6,
};

function personSlots(app) {
  return Object.entries(PERSON_SECTIONS).flatMap(([key, title]) =>
    (app.data?.f6?.[key] || []).flatMap((person, index) =>
      Object.entries(PERSON_FILES).map(([file, fileLabel]) => ({
        field: `${key}.${person.uid ?? index}.${file}`,
        label: `${title} ${index + 1} — ${fileLabel}`,
      })),
    ),
  );
}

// Every document the administrator can point at in a report: the applicant is then asked to upload only these again.
export function documentSlots(app) {
  const known = [...REQUIRED_DOCUMENTS, ...OTHER_DOCUMENTS, ...personSlots(app)];
  const listed = new Set(known.map(slot => slot.field));
  const extra = (app.docs || [])
    .filter(doc => !listed.has(doc.field))
    .map(doc => ({ field: doc.field, label: doc.field.startsWith("proof-") ? "Halal certificate proof" : doc.field }));
  const seen = new Set();
  return [...known, ...extra].filter(slot => (seen.has(slot.field) ? false : seen.add(slot.field)));
}

export function findMissingDocuments(app) {
  const uploaded = new Set((app.docs || []).map(doc => doc.field));
  const skipped = skippedForms(appForms(app));
  const wanted = REQUIRED_DOCUMENTS.filter(slot => !skipped.includes(REQUIRED_FORM[slot.field]) && (!slot.when || app.data?.[slot.when.form]?.[slot.when.key]));

  const people = Object.entries(PERSON_SECTIONS).flatMap(([key, title]) =>
    (app.data?.f6?.[key] || []).flatMap((person, index) =>
      Object.entries(PERSON_FILES).map(([file, fileLabel]) => ({
        field: `${key}.${person.uid ?? index}.${file}`,
        label: `${title} ${index + 1} — ${fileLabel}`,
      })),
    ),
  );

  return [...wanted, ...people].filter(slot => !uploaded.has(slot.field));
}

// Ready-made reports. Each one is only a starting point: the administrator can edit every word before sending.
// To change the wording, edit the summary functions and the item texts below.
export const REPORT_TEMPLATES = [
  {
    id: "verification",
    name: "Detailed verification report",
    description: "Start a report with Parts A–C, a conclusion and a weighted assessment appendix.",
    title: "Document Verification Report",
    fromMissing: false,
    fromAi: false,
    summary: () => "",
  },
  {
    id: "full",
    name: "Full document check",
    description: "Every missing document, plus the points found in the review. The text stays editable.",
    title: "Document review report",
    fromMissing: true,
    fromAi: true,
    summary: ({ ref, missing, issues }) =>
      missing || issues
        ? `We reviewed the documents submitted for application ${ref}. ${missing} required document(s) are missing and ${issues} point(s) need your attention. Please upload or correct them as listed below.`
        : `We reviewed the documents submitted for application ${ref} and found no missing documents and no points to correct.`,
  },
  {
    id: "missing",
    name: "Missing documents",
    description: "A short notice listing the required documents that have not been uploaded.",
    title: "Missing documents notice",
    fromMissing: true,
    fromAi: false,
    summary: ({ ref, missing }) =>
      missing
        ? `Our review of application ${ref} found ${missing} required document(s) that have not been uploaded. Please upload them as listed below.`
        : `Our review of application ${ref} found no missing documents.`,
  },
  {
    id: "correction",
    name: "Corrections required",
    description: "Starts empty. Add the documents that must be corrected from the ready-made list of reasons.",
    title: "Documents requiring correction",
    fromMissing: false,
    fromAi: false,
    summary: ({ ref }) =>
      `Our review of application ${ref} found documents that must be corrected before the application can continue. Please correct the points listed below.`,
  },
  {
    id: "complete",
    name: "Documents complete",
    description: "Confirms that nothing is missing. Only available when no required document is missing.",
    title: "Document check completed",
    fromMissing: false,
    fromAi: false,
    needsNoMissing: true,
    summary: ({ ref, status }) =>
      `We reviewed the documents submitted for application ${ref}. All required documents were received and no corrections are needed at this stage. ${
        status === "approved"
          ? "The application has been approved."
          : status === "onsite"
            ? "The application now waits for the on-site assessment."
            : "This is not an approval: the application continues through the normal review."
      }`,
  },
];

// Ready-made lines the administrator can add to a report with one click, then edit.
export const ITEM_SNIPPETS = [
  { id: "required", kind: "missing", label: "Required document", text: "This document has not been uploaded. Please upload it." },
  { id: "expired", kind: "issue", label: "Expired document", text: "The document has expired. Please upload one that is still valid." },
  { id: "unreadable", kind: "issue", label: "Unreadable scan", text: "The scan is blurred or cut off and cannot be read. Please upload a clear and complete copy." },
  { id: "mismatch", kind: "issue", label: "Details do not match the application", text: "The name or registration number in the document does not match the application form. Please correct the form or upload the matching document." },
  { id: "wrong", kind: "issue", label: "Wrong document uploaded", text: "This is not the document requested in this field. Please upload the correct document." },
  { id: "unsigned", kind: "issue", label: "Missing signature or stamp", text: "The document is not signed or stamped by the issuing authority. Please upload the signed and stamped version." },
  { id: "translation", kind: "issue", label: "Translation required", text: "The document is not in English or Thai. Please upload a certified translation together with the original." },
  { id: "incomplete", kind: "issue", label: "Incomplete document", text: "Some pages are missing. Please upload the complete document." },
];

export function collectReportInputs(app, aiReview) {
  const missing = findMissingDocuments(app).map(slot => ({
    kind: "missing",
    label: slot.label,
    field: slot.field,
    text: "This document has not been uploaded. Please upload it.",
    source: "system",
  }));

  const slotByLabel = new Map(documentSlots(app).map(slot => [slot.label, slot.field]));

  const documents = aiReview?.status === "done" ? (aiReview.result?.documents ?? []) : [];
  const readable = documents.filter(doc => doc.readable);
  const fromAi = readable.flatMap(doc =>
    applicantIssues(doc.issues).map(issue => ({ kind: "issue", label: doc.label, field: slotByLabel.get(doc.label), text: reportWording(issue), source: "ai" })));
  // what was left for the reviewer to confirm: not put to the applicant, but the documents cannot be called complete over it
  const toConfirm = readable.reduce((sum, doc) => sum + (doc.issues?.length ?? 0) - applicantIssues(doc.issues).length, 0);

  return { missing, fromAi, toConfirm };
}

// How much of the documents the finished AI check could actually read. A check that read nothing found nothing, and must never be
// written up as "no corrections needed".
export function aiCoverage(aiReview) {
  const documents = aiReview?.status === "done" ? (aiReview.result?.documents ?? []) : [];
  const unreadable = documents.filter(doc => !doc.readable).length;
  return { done: aiReview?.status === "done", total: documents.length, unreadable, readNone: documents.length > 0 && unreadable === documents.length };
}

// The one place a report is written from the missing-document check and the AI check. Used by "Create report" and by the draft
// that is written automatically when an AI check finishes.
export function buildReportDraft(app, aiReview, templateId = "full") {
  const coverage = aiCoverage(aiReview);
  const template = REPORT_TEMPLATES.find(item => item.id === templateId) ?? REPORT_TEMPLATES[0];
  const { missing, fromAi } = collectReportInputs(app, aiReview);

  const items = [...(template.fromMissing ? missing : []), ...(template.fromAi ? fromAi : [])];
  let summary = template.summary({ ref: app.ref, missing: missing.length, issues: fromAi.length, status: app.status });
  if (coverage.readNone) summary += " None of the files could be read, so they are not used in this report.";
  else if (coverage.unreadable) summary += ` ${coverage.unreadable} file(s) could not be read clearly and are still to be reviewed.`;
  return {
    title: template.title,
    summary,
    items,
    source: items.some(item => item.source === "ai") ? "ai" : "manual",
  };
}

// Parts A to C, the conclusion and the appendix, written from the application and the finished AI check. Used by the overall AI draft
// and by the report that is sent with "Return for correction", so the applicant sees the same findings the reviewer sees.
// The reports are read by the applicant and must sound like a reviewer wrote them: no mention of an AI, a model or an automatic check.
// Known sentences are rewritten, and any other mention of "AI" that is left is turned into "the review". Keys such as source: "ai"
// are not text and are not touched (only the capital-letter word AI is).
const HUMAN_REWRITES = [
  [/\s*\((?:The )?AI service[^)]*\)/g, ""],
  [/Text was read from an image by AI and must be checked against the original image\.?/g, "This is an image file; its content has to be confirmed from the original."],
  [/The model's answer could not be understood\. Please check this document by hand\.?/g, "This document could not be read clearly. Please send a clearer copy."],
  [/This file could not be checked\. Please check it by hand\.?/g, "This file could not be read clearly. Please send a clearer copy."],
  [/tries to give orders to the AI or the reviewer/g, "tries to give instructions to the reviewer"],
  [/\bThe AI check\b/g, "The review"],
  [/\bthe AI check\b/g, "the review"],
  [/\b(?:an|the) AI (?:service|model)\b/g, "the reviewer"],
  [/\bAI-written\b/g, "written"],
  [/ AI verification/g, " Verification"],
];
// Only these phrases are rewritten: a bare "AI" can be part of an organisation's name and must stay as it is.
// True when a text tells the reader how the review was done (an AI, a model, an automatic check). A bare "AI" is not enough: it can be
// part of an organisation's name. Texts that say so are not used in a report.
export const tellsHowReviewed = text => /\b(artificial intelligence|machine learning|language model|algorithm|automat\w*|chatbot|the AI|an AI|by AI|AI[- ](check|review|service|model|tool|system|generated|written|powered))\b/.test(String(text ?? ""));
export function humanText(text) {
  let out = String(text);
  for (const [pattern, replacement] of HUMAN_REWRITES) out = out.replace(pattern, replacement);
  return out.replace(/\s{2,}/g, " ").trim();
}
export function humaniseReport(value) {
  if (typeof value === "string") return humanText(value);
  if (Array.isArray(value)) return value.map(humaniseReport);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, humaniseReport(item)]));
  return value;
}

// "Files examined" of the cover table, written like the reference report: how many files, and how many of them are copies of another.
function describeFiles(documents) {
  const pdfs = documents.filter(doc => /\.pdf$/i.test(doc.file ?? ""));
  const images = documents.length - pdfs.length;
  const copies = documents.length - new Set(documents.map(doc => doc.fp || String(doc.file ?? "").toLowerCase())).size;
  const pages = pdfs.reduce((sum, doc) => sum + (Number(doc.pages) || 0), 0);
  const parts = [`${pdfs.length} PDF file${pdfs.length === 1 ? "" : "s"}${copies ? ` (${copies} of which ${copies === 1 ? "is a duplicate or subset" : "are duplicates or subsets"})` : ""}`];
  if (images) parts.push(`${images} image file${images === 1 ? "" : "s"}`);
  return `${parts.join(" and ")}${pages ? `, ${pages} pages in total` : ""}`;
}
// "Detail inconsistencies identified": one for every row of every table of Part C.
const countDetails = sections => sections.reduce((sum, section) => sum + Math.max(1, String(section.table ?? "").split("\n").filter(Boolean).length - 1), 0);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// The executive summary in the form of the reference report: what the folder contains, where it falls short, and the points that matter most.
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const firstLine = text => String(text ?? "").split("\n").filter(Boolean)[0] ?? "";
export function buildExecutiveSummary(partA, sectionsC, coverage, detailCount) {
  const required = partA.length;
  const noFile = partA.filter(row => /^(No file was uploaded|Nobody is listed)/.test(row.finding)).length;
  const wrongKind = partA.filter(row => row.status === "Not met" && !/^(No file was uploaded|Nobody is listed)/.test(row.finding)).length;
  const partial = partA.filter(row => row.status === "Partial").length;
  const notAsked = notAskedRows(partA).length;
  // items the application form has no upload for: neither supplied nor missing
  const byHand = partA.filter(row => !row.status && !row.file && !/^(No file was uploaded|Nobody is listed)/.test(row.finding)).length;
  const withFile = required - noFile - byHand;
  const sentences = notAsked
    ? [`This application follows the Europe-wide recognition route, which goes from Form 1 straight to payment: ${notAsked} of the ${required} required items were not asked for on this route and are left to be decided by hand.${noFile ? ` ${noFile} further item${noFile === 1 ? " has" : "s have"} no file at all.` : ""}`]
    : [
        withFile === required
          ? `All ${required} required items have a corresponding file in the folder, so the submission is not missing whole documents in the numerical sense.`
          : `${[`${withFile} of the ${required} required items ${withFile === 1 ? "has" : "have"} a corresponding file in the folder`, noFile && `${noFile} ${noFile === 1 ? "has" : "have"} no file at all`, byHand && `${byHand} ${byHand === 1 ? "has" : "have"} no upload in the application form and ${byHand === 1 ? "is" : "are"} to be checked by hand`].filter(Boolean).join("; ")}.`,
      ];
  if (wrongKind || partial) {
    const parts = [
      wrongKind && `${wrongKind} ${wrongKind === 1 ? "does" : "do"} not actually contain the document that was asked for`,
      partial && `${wrongKind ? "a further " : ""}${partial} contain${partial === 1 ? "s" : ""} the right kind of document but with gaps or defects`,
    ].filter(Boolean);
    sentences.push(`${wrongKind ? "However, " : "Of these, "}${parts.join(", and ")}.`);
  }
  if (detailCount) sentences.push(`In addition, the detail check found ${detailCount} inconsistenc${detailCount === 1 ? "y" : "ies"} between the documents and the application.`);
  if (coverage?.readNone) sentences.push("None of the files could be read, so the documents are still to be reviewed.");
  else if (coverage?.unreadable) sentences.push(`${coverage.unreadable} file${coverage.unreadable === 1 ? " could" : "s could"} not be read clearly and ${coverage.unreadable === 1 ? "is" : "are"} still to be reviewed.`);
  // the points that matter most: documents that are missing or wrong first, then the contradictions between documents
  const missing = row => /^(No file was uploaded|Nobody is listed)/.test(row.finding);
  const points = [
    ...partA.filter(row => row.status === "Not met" && !missing(row)).map(row => `${row.document}: ${firstLine(row.finding)}`),
    ...sectionsC.map(section => section.title),
    ...partA.filter(row => row.status === "Partial").map(row => `${row.document}: ${firstLine(row.finding)}`),
    ...partA.filter(row => row.status === "Not met" && missing(row)).map(row => `${row.document}: ${firstLine(row.finding)}`),
  ].filter(point => point.length > 12).slice(0, 3);
  const lead = points.length ? `\n\nThe ${WORDS[points.length] ?? points.length} point${points.length === 1 ? "" : "s"} that matter${points.length === 1 ? "s" : ""} most ${points.length === 1 ? "is" : "are"}:` : "";
  return { summary: `${sentences.join(" ")}${lead}`, points };
}

export function buildVerification(app, review) {
  const coverage = aiCoverage(review);
  const { missing } = collectReportInputs(app, review);
  // Parts A to C follow the CICOT verification instruction: the 20 required documents, what to request, and the contradictions found.
  const partA = buildPartA(app, review);
  const sectionsC = buildPartC(app, review);
  const requests = buildRequests(app, partA, missing);
  const summary = buildSummary(partA, requests, sectionsC, coverage);
  const executive = buildExecutiveSummary(partA, sectionsC, coverage, countDetails(sectionsC));
  return humaniseReport({
    aiReviewId: review.id,
    filesExamined: describeFiles(review.result?.documents ?? []),
    detailInconsistencies: countDetails(sectionsC),
    outcome: `${plural(partA.filter(row => row.status === "Not met").length, "required item not met", "required items not met")}, ${plural(partA.filter(row => row.status === "Partial").length, "item partially met", "items partially met")}, and ${plural(countDetails(sectionsC), "detail inconsistency", "detail inconsistencies")} identified`,
    summaryPoints: executive.points.join("\n"),
    summaryText: executive.summary,
    reviewIntro: `Each of the 20 required documents was checked against the files uploaded with the application. A document the application form has no upload for is left for manual review.${notAskedRows(partA).length ? " This application follows the Europe-wide recognition route: documents of the forms that route does not use are marked as not asked for." : ""}`,
    review: partA,
    requests,
    inconsistencyIntro: "Found by comparing the application data, each document and the answers in the six forms. Only a few values are compared between documents (registration number, registered name, document number); other contradictions between documents are still to be checked by hand.",
    inconsistencies: sectionsC,
    conclusion: buildConclusion(partA, requests, sectionsC, coverage, countDetails(sectionsC)),
    ...buildScore(app, partA, review),
  });
}

// The facts the model may use to word the executive summary and the conclusion of a report: counts and the points found, taken from the
// finished report tables. The model sees nothing else, and its answer is checked against these numbers.
export function buildNarrativeFacts(app, verification, coverage) {
  const rows = verification.review ?? [];
  const count = status => rows.filter(row => row.status === status).length;
  const first = row => ({ document: row.document, finding: String(row.finding ?? "").split("\n")[0].slice(0, 160) });
  return {
    reference: app.ref,
    organisation: app.data?.f1?.company_name ?? "",
    required_documents: rows.length,
    complete: count("Complete"),
    partial: count("Partial"),
    not_met: count("Not met"),
    to_check_by_hand: rows.filter(row => !row.status).length,
    ...(notAskedRows(rows).length ? { route: "Europe-wide recognition: only Form 1 is asked for", not_asked_on_this_route: notAskedRows(rows).length } : {}),
    files_checked: coverage.total,
    files_unreadable: coverage.unreadable,
    read_nothing: Boolean(coverage.readNone),
    not_met_items: rows.filter(row => row.status === "Not met").slice(0, 10).map(first),
    partial_items: rows.filter(row => row.status === "Partial").slice(0, 10).map(first),
    to_request: (verification.requests ?? []).map(group => group.title),
    inconsistencies: (verification.inconsistencies ?? []).map(section => section.title),
    detail_inconsistencies: verification.detailInconsistencies ?? 0,
    findings_to_choose_from: [
      ...rows.filter(row => row.status === "Not met").map(first),
      ...rows.filter(row => row.status === "Partial").map(first),
      ...(verification.inconsistencies ?? []).map(section => ({ document: section.title, finding: String(section.text ?? "").slice(0, 160) })),
    ].slice(0, 12),
  };
}

// Puts the written conclusion into the overall draft. The executive summary and its key points stay as built from the tables: they
// carry counts, which the model has been seen to misread. Returns false and leaves the standard wording when there is no text, or the
// text says how the review was done.
export function applyNarrative(draft, written) {
  if (!written?.conclusion || tellsHowReviewed(written.conclusion)) return false;
  draft.verification = { ...draft.verification, conclusion: written.conclusion, narrative: "written" };
  return true;
}

export function buildOverallAiDraft(app, review) {
  const coverage = aiCoverage(review);
  const { missing, fromAi, toConfirm } = collectReportInputs(app, review);
  const draft = buildReportDraft(app, review, missing.length || fromAi.length || toConfirm || coverage.unreadable ? "full" : "complete");
  const verification = buildVerification(app, review);
  // Older installations can still open an AI draft while the verification migration is pending.
  const payload = { ...draft, source: "ai" };
  return {
    draft: {
      application_id: app.id,
      ...payload,
      title: "Document verification report",
      summary: coverage.readNone ? draft.summary : verification.summaryText || draft.summary,
      items: [],
      verification,
      status: "draft",
    },
    legacyDraft: payload,
    readNone: coverage.readNone,
  };
}

// The closing paragraph of one form's report.
function concludeForm(missing, toCorrect, answers, contradictions, unreadable, toConfirm) {
  const open = missing + toCorrect + answers + contradictions;
  const lines = [open
    ? `This form has ${missing} missing document(s), ${toCorrect} document(s) to correct, ${answers} point(s) in its answers and ${contradictions} contradiction(s) to explain. Please correct them in the CICOT FHCB Recognition System.`
    : "The review found nothing to correct in this form."];
  if (unreadable) lines.push(`${unreadable} file(s) could not be read clearly and are still to be reviewed.`);
  if (toConfirm) lines.push(`${toConfirm} file(s) are still to be confirmed by the reviewer.`);
  return lines.join(" ");
}

export function buildAiFormDrafts(app, review) {
  const documents = review.result.documents ?? [];
  const missing = findMissingDocuments(app);
  const uploads = FORM_TITLES.flatMap((_, index) =>
    (app.data?.[`f${index + 1}`]?.uploads ?? []).map(upload => ({ ...upload, formNumber: index + 1 })),
  );
  const byForm = FORM_TITLES.map(() => []);
  let unassigned = 0;
  for (const document of documents) {
    const candidates = new Set(uploads
      .filter(upload => upload.name === document.file && (!document.field || upload.field === document.field))
      .map(upload => upload.formNumber));
    const formNumber = document.formNumber ?? (candidates.size === 1 ? [...candidates][0] : null);
    if (byForm[formNumber - 1]) byForm[formNumber - 1].push(document);
    else unassigned++;
  }

  const drafts = FORM_TITLES.flatMap((title, index) => {
    const formNumber = index + 1;
    const checked = byForm[index];
    const missingHere = missing.filter(slot => (REQUIRED_FORM[slot.field] ?? 6) === formNumber);
    if (!app.forms?.[index] && !checked.length && !uploads.some(upload => upload.formNumber === formNumber)) return [];
    const readable = checked.filter(document => document.readable).length;
    // points from reading the whole form wait in the check for the reviewer, who adds the ones that hold
    const answers = (review.result.forms ?? []).filter(item => item.form === formNumber && item.source !== "read");
    const files = new Set(checked.map(document => document.file));
    const crossHere = (review.result.cross ?? []).filter(item => item.points?.some(point => files.has(point.file)));
    const rows = checked.map(document => ({
      document: document.label || document.file,
      file: document.file,
      status: !document.readable ? "" : document.verdict === "ok" && !document.issues?.length ? "Complete"
        : document.issues?.length && !applicantIssues(document.issues).length ? "" : "Partial",
      finding: [document.note, ...reviewerNotesLast(document.issues ?? []), document.evidence].map(reportWording).filter(Boolean).join("\n"),
      ask: askText([document.note, ...(document.issues ?? [])]) || askText([document.evidence]),
    }));
    const toCorrect = rows.filter(row => row.status === "Partial");
    const toConfirm = checked.filter((document, at) => document.readable && !rows[at].status).length;
    return [{
      application_id: app.id,
      source: "ai",
      status: "draft",
      title: `${title} · Verification`,
      summary: `${readable} of ${checked.length} files of this form could be read. ${missingHere.length} required uploads are missing. ${answers.length} point(s) found in the form answers.`,
      items: [],
      verification: {
        aiReviewId: review.id,
        aiFormNumber: formNumber,
        subtitle: title,
        filesExamined: `${readable} of ${checked.length} files readable`,
        reviewIntro: "The files uploaded in this form and the answers written in it were reviewed. A file that could not be read is left for manual review.",
        review: [
          ...answers.map(item => ({ document: "Form answers", file: "", status: "Partial", finding: [item.title, item.detail].filter(Boolean).join("\n") })),
          ...rows.map(({ ask, ...row }) => row),
          ...missingHere.map(slot => ({ document: slot.label, file: "", status: "Not met", finding: "No file was uploaded for this document." })),
        ],
        requests: [
          ...(missingHere.length ? [{ title: "Documents that have not been uploaded", text: missingHere.map(slot => slot.label).join("\n") }] : []),
          ...(toCorrect.length ? [{ title: "Documents to correct or complete", text: toCorrect.map(row => `${row.document}: ${row.ask}`).join("\n") }] : []),
          ...(answers.length ? [{ title: "Answers in this form to correct", text: answers.map(item => item.detail ? `${item.title} (${item.detail})` : item.title).join("\n") }] : []),
        ],
        inconsistencyIntro: "Contradictions found between the documents of this form and the other documents of the application.",
        inconsistencies: crossHere.map(item => ({
          title: item.title,
          text: "These documents give different values for the same thing.",
          table: ["Document\tFile\tValue", ...item.points.map(point => `${point.label}\t${point.file}\t${point.value}`)].join("\n"),
          notes: "",
        })),
        conclusion: concludeForm(missingHere.length, toCorrect.length, answers.length, crossHere.length, checked.length - readable, toConfirm),
      },
    }];
  });
  return { drafts, unassigned };
}

