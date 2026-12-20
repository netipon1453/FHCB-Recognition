// หน้าที่ของไฟล์นี้ รวมเกณฑ์การประเมินและฟังก์ชันจัดผลตรวจเป็นส่วนต่าง ๆ ของรายงาน
// The CICOT verification instruction (paragraph 3.1) lists 20 documents an FHCB must supply. A verification report checks the
// submission against that list (Part A), asks for what is missing (Part B) and records contradictions (Part C).
//
// "fields" says which upload slots of the application form answer the item. A field ending in "." matches every person of a Form 6
// section ("halalAuditors." = "halalAuditors.<id>.<file>"). An item with no field has no upload slot in the application form:
// it has to be checked by hand and is never guessed.

export const CICOT_ITEMS = [
  { document: "Organization profile / information / structure / roles / office pictures", fields: ["otherDocuments"], form: 5 },
  { document: "Organization President / Chairman — CV / qualification", fields: ["president."], people: "president", form: 6 },
  { document: "Halal President / Chairman — CV / qualification / passport or ID", fields: ["overallInCharge."], people: "overallInCharge", form: 6 },
  { document: "Halal Management Committee members — CV / qualification", fields: [] },
  { document: "Halal Auditors — CV / qualification", fields: ["halalAuditors.", "technicalAuditors."], people: ["halalAuditors", "technicalAuditors"], form: 6 },
  { document: "Syariah Advisory Board members — CV / qualification", fields: ["shariahAdvisoryBoard.", "shariahAuditors."], people: ["shariahAdvisoryBoard", "shariahAuditors"], form: 6 },
  { document: "Registration certificate for legal entity (in English)", fields: ["registration-certificate"], form: 2 },
  { document: "Letters of recognition from other Halal certification bodies", fields: ["other-country-recognition"], form: 3 },
  { document: "Information on types of Halal certification schemes", fields: ["fhcb-processes"], form: 4 },
  { document: "Standards / guidelines on Halal meat and poultry", fields: ["halal-regulation-file"], form: 4 },
  { document: "Standards / guidelines on Halal processed food", fields: ["halal-regulation-file"], form: 4 },
  { document: "Sample Halal application form", fields: ["HalalApplicationFormClient"], form: 5 },
  { document: "Sample Halal certificate, Halal logo", fields: ["officialCertificate", "officialHalalLogo", "application-logo"], form: 5 },
  { document: "Any international standards training", fields: ["international-standards"], form: 3 },
  { document: "Scope of certification to the client", fields: [] },
  { document: "Data of the certificates issued to clients", fields: ["Attach-Halal-certificate-proof"], form: 3 },
  { document: "Sample of Halal shipment", fields: [] },
  { document: "Any social activities to help the Muslim society", fields: [] },
  { document: "SOP of Halal certification management", fields: ["sop-approval", "certification-process"], form: 4 },
  { document: "Quality Manual of the HCB", fields: ["certification-process"], form: 4 },
];

// Europe-wide recognition goes from Form 1 straight to payment (Payment page and create-charge). The forms that were left empty on
// that route were never asked for, so nothing in them counts as missing. "forms" is [Form 1 answers, … Form 6 answers].
const answered = form => Boolean(form && Object.keys(form).length);
export function skippedForms(forms) {
  if (forms?.[0]?.europeWideRecognition !== true || answered(forms[5])) return [];
  return [2, 3, 4, 5, 6].filter(no => !answered(forms[no - 1]));
}
export const appForms = app => [1, 2, 3, 4, 5, 6].map(no => app.data?.[`f${no}`]);
export const NOT_ASKED = "Not asked for on the Europe-wide recognition route";
export const notAskedRows = rows => rows.filter(row => String(row.finding ?? "").startsWith(NOT_ASKED));

export const cicotReviewRows = () => CICOT_ITEMS.map(item => ({ document: item.document, file: "", status: "", finding: "" }));

const PERSON_SECTIONS = {
  president: "President / Chairman",
  overallInCharge: "Halal Certification Overall In-Charge",
  shariahAdvisoryBoard: "Shariah Advisory Board",
  technicalAuditors: "Technical Auditor",
  halalAuditors: "Halal Auditor",
  shariahAuditors: "Shariah Auditor",
};

// What each person must be documented with; the application form asks for all of these.
const PERSON_EVIDENCE = {
  educationCertificates: "educational certificate",
  trainingCertificates: "training certificate",
  appointmentLetter: "appointment letter",
  jobDescription: "job description",
};

const matches = (field, pattern) => (pattern.endsWith(".") ? field.startsWith(pattern) : field === pattern);
const clean = value => String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
const personKey = (person, index) => person.uid ?? index;

// Everyone listed in Form 6 with the evidence that has not been uploaded for them.
export function personnelGaps(app) {
  const docs = app.docs ?? [];
  return Object.entries(PERSON_SECTIONS).flatMap(([section, role]) =>
    (app.data?.f6?.[section] ?? []).map((person, index) => {
      const prefix = `${section}.${personKey(person, index)}.`;
      const have = new Set(docs.filter(doc => doc.field.startsWith(prefix)).map(doc => doc.field.slice(prefix.length)));
      return {
        section,
        prefix,
        role,
        name: clean(person.fullName) || `${role} ${index + 1}`,
        missing: Object.entries(PERSON_EVIDENCE).filter(([file]) => !have.has(file)).map(([, label]) => label),
      };
    }),
  );
}

// Part A: every one of the 20 items against what the application and the AI check can say about it.
// Status is only written when the evidence supports it; an item the application form has no slot for stays "needs manual review".
export function buildPartA(app, aiReview) {
  const docs = app.docs ?? [];
  const results = aiReview?.status === "done" ? (aiReview.result?.documents ?? []) : [];
  const resultByFile = new Map(results.map(result => [result.file, result]));
  const gaps = personnelGaps(app);
  const skipped = skippedForms(appForms(app));

  return CICOT_ITEMS.map(item => {
    const files = docs.filter(doc => item.fields.some(pattern => matches(doc.field, pattern)));
    const base = { document: item.document, file: [...new Set(files.map(doc => doc.name))].join("\n") };

    if (!item.fields.length) {
      return { ...base, status: "", finding: "The application form has no upload for this document. Check it by hand against the submission." };
    }

    // the organisation logo of Form 1 is not the sample certificate this item asks for
    if (skipped.includes(item.form) && files.every(doc => doc.field === "application-logo")) {
      return { ...base, status: "", finding: `${NOT_ASKED}: the application goes from Form 1 to payment without Form ${item.form}. Request it if it is needed.` };
    }

    const wanted = [item.people].flat().filter(Boolean);
    const people = gaps.filter(person => wanted.includes(person.section));
    if (wanted.length && !people.length) {
      return { ...base, status: "Not met", finding: "Nobody is listed for this role in Form 6." };
    }
    if (!wanted.length && !files.length) {
      return { ...base, status: "Not met", finding: "No file was uploaded for this document." };
    }

    // a file with a serious fault comes first, so its finding leads the row
    const found = files.map(doc => resultByFile.get(doc.name)).filter(Boolean)
      .sort((a, b) => Number(b.verdict === "problem") - Number(a.verdict === "problem"));
    const problems = found.filter(result => result.readable && result.verdict === "problem");
    const unread = found.filter(result => !result.readable).length;
    const issues = found.flatMap(result => (result.readable ? (result.issues ?? []) : []));
    const notes = [];

    const incomplete = people.filter(person => person.missing.length);
    if (incomplete.length) notes.push(incomplete.map(person => `${person.name}: no ${person.missing.join(", ")}`).join("; "));
    if (issues.length) notes.push(...new Set(issues));
    if (unread) notes.push(`${unread} file(s) could not be read clearly. Please send a clearer copy.`);
    if (!found.length && files.length) notes.push("These files have not been reviewed yet.");

    let status = "Complete";
    if (problems.length) status = "Not met";
    // nothing found wrong, only something left to confirm: neither complete nor to be corrected
    else if (notes.length) status = unread || (!found.length && files.length) || notes.every(isReviewerNote) ? "" : "Partial";
    if (people.length && incomplete.length === people.length) status = "Not met";
    return { ...base, status, finding: reviewerNotesLast(notes).map(reportWording).join("\n") || "Supplied. Nothing to correct." };
  });
}

// Notes about how far a file could be examined. They are work for the reviewer, never something the applicant has to correct.
const REVIEWER_ONLY = [
  /^Text was read from an image by AI/,
  /^This is an image file; its content has to be confirmed/,
  /^Only \d+ of \d+ pages of this document were read/,
  /^This document may have been only partly read/,
  /^Could not read .*please check it by hand/i,
];
export const isReviewerNote = text => REVIEWER_ONLY.some(pattern => pattern.test(String(text ?? "").trim()));
export const applicantIssues = issues => (issues ?? []).filter(issue => !isReviewerNote(issue));
// The orders to the reviewer at the end of a note are left out of the tables of a report, which the applicant reads too.
const REVIEWER_ORDERS = /\s*(?:Set OLLAMA_VISION_MODEL[^.]*\.|Check it by hand\.|Review (?:the original|this file) manually\.?)/g;
export const reportWording = text => String(text ?? "").replace(REVIEWER_ORDERS, "").trim();
// what is wrong leads; what the reviewer still has to confirm comes after it
export const reviewerNotesLast = lines => [...lines].sort((a, b) => Number(isReviewerNote(a)) - Number(isReviewerNote(b)));

// Every finding about one document in one sentence. None is left out: what is not listed here is not asked of the applicant.
export const askText = lines => {
  const parts = [...new Set(lines.flatMap(line => String(line ?? "").split("\n")).filter(line => !isReviewerNote(line)).map(line => reportWording(line).replace(/[.;]+$/, "")).filter(Boolean))];
  return parts.length ? `${parts.join("; ")}.` : "";
};

// Part B: what the FHCB has to supply, grouped by the reason.
export function buildRequests(app, partA, missingDocuments = []) {
  const gaps = personnelGaps(app).filter(person => person.missing.length);
  const groups = [];

  const notUploaded = [
    ...missingDocuments.map(item => item.label),
    ...partA.filter(row => row.status === "Not met" && /^No file was uploaded|^Nobody is listed/.test(row.finding)).map(row => `${row.document}: ${row.finding.replace(/\.$/, "")}`),
  ];
  const unique = [...new Set(notUploaded)];
  if (unique.length) groups.push({ title: "Documents that have not been uploaded", text: unique.join("\n") });

  if (gaps.length) {
    groups.push({
      title: "Personnel",
      text: gaps.map(person => `${person.name} (${person.role}): ${person.missing.join(", ")}`).join("\n"),
    });
  }

  const toCorrect = partA.filter(row => row.status === "Partial" || (row.status === "Not met" && !/^No file was uploaded|^Nobody is listed/.test(row.finding)));
  if (toCorrect.length) {
    groups.push({
      title: "Documents to correct or complete",
      text: toCorrect.map(row => `${row.document}: ${askText([row.finding])}`).join("\n"),
    });
  }
  return groups;
}

// Part C: contradictions and gaps that can be found from the application data and the AI check.
// The AI check compares a few values between documents (registration number, registered name, document number). Other contradictions
// between the content of two documents still have to be checked by hand; the introduction of Part C says so.
export function buildPartC(app, aiReview) {
  const sections = [];
  const gaps = personnelGaps(app);

  const undocumented = gaps.filter(person => person.missing.length);
  if (undocumented.length) {
    sections.push({
      title: "Declared personnel against the evidence submitted",
      text: `Form 6 lists ${gaps.length} person(s). ${undocumented.length} of them are not fully documented.`,
      table: ["Name\tRole declared\tEvidence not submitted", ...undocumented.map(person => `${clean(person.name)}\t${person.role}\t${person.missing.join(", ")}`)].join("\n"),
      notes: "",
    });
  }

  const roles = new Map();
  gaps.forEach(person => {
    const key = person.name.toLowerCase();
    roles.set(key, [...(roles.get(key) ?? []), person]);
  });
  const several = [...roles.values()].filter(list => new Set(list.map(person => person.section)).size > 1);
  if (several.length) {
    sections.push({
      title: "People who hold more than one role",
      text: "The same name appears in more than one section of Form 6. Check that this does not conflict with impartiality.",
      table: ["Name\tRoles", ...several.map(list => `${clean(list[0].name)}\t${[...new Set(list.map(person => person.role))].join("; ")}`)].join("\n"),
      notes: "",
    });
  }

  const byName = new Map();
  (app.docs ?? []).forEach(doc => byName.set(doc.name.toLowerCase(), [...(byName.get(doc.name.toLowerCase()) ?? []), doc]));
  const duplicates = [...byName.values()].filter(list => new Set(list.map(doc => doc.field)).size > 1);
  if (duplicates.length) {
    sections.push({
      title: "Files uploaded more than once",
      text: "The same file name was uploaded for more than one document.",
      table: ["File\tUploaded for", ...duplicates.map(list => `${clean(list[0].name)}\t${[...new Set(list.map(doc => doc.field))].join("; ")}`)].join("\n"),
      notes: "",
    });
  }

  // contradictions the AI check found between documents (found in code from the values it read, not guessed by the model)
  (aiReview?.status === "done" ? (aiReview.result?.cross ?? []) : []).forEach(item => {
    sections.push({
      title: item.title,
      text: "These documents give different values for the same thing.",
      table: ["Document\tFile\tValue", ...item.points.map(point => `${clean(point.label)}\t${clean(point.file)}\t${clean(point.value)}`)].join("\n"),
      notes: "",
    });
  });

  // answers written in the six forms that the AI check found wrong or incomplete (plain rules in the check, not the model)
  // a check saved before the route was known to it may still call a form of the Europe-wide route unanswered
  const skipped = skippedForms(appForms(app));
  const answers = (aiReview?.status === "done" ? (aiReview.result?.forms ?? []) : []).filter(item => item.source !== "read" && !(skipped.includes(item.form) && item.title === `Form ${item.form} has no saved answers`));
  if (answers.length) {
    sections.push({
      title: "Answers in the application forms",
      text: "The answers of Forms 1 to 6 were compared with each other and with what each form requires.",
      table: ["Form\tPoint found\tDetail", ...answers.map(item => `${clean(item.formTitle || `Form ${item.form}`)}\t${clean(item.title)}\t${clean(item.detail || "")}`)].join("\n"),
      notes: "",
    });
  }

  const documents = aiReview?.status === "done" ? (aiReview.result?.documents ?? []) : [];
  const fromAi = documents.filter(doc => doc.readable).flatMap(doc => applicantIssues(doc.issues).map(issue => [doc.label, reportWording(issue)]));
  if (fromAi.length) {
    sections.push({
      title: "Documents that do not match the application form",
      text: "Each document was compared with the answers given in the application form.",
      table: ["Document\tPoint found", ...fromAi.map(([label, issue]) => `${clean(label)}\t${clean(issue)}`)].join("\n"),
      notes: "",
    });
  }
  return sections;
}

// The cover page and executive summary written from the three parts.
// The closing paragraph, written from the same three parts, so the reviewer starts from a complete report and edits it.
export function buildConclusion(partA, requests, sectionsC, coverage, detailCount = sectionsC.length) {
  const count = status => partA.filter(row => row.status === status).length;
  const open = count("Not met") + count("Partial") + requests.length + sectionsC.length;
  if (coverage?.readNone) return "None of the files could be read, so this report cannot be used as a finding and the documents are still to be reviewed.";
  const lines = [];
  if (!open) {
    lines.push("The review of the documents and of the answers in the application forms found nothing to correct.");
  } else {
    const notMet = count("Not met");
    lines.push(`The document review found ${notMet} required item${notMet === 1 ? "" : "s"} not met and ${count("Partial")} partially met${detailCount ? `, with ${detailCount} detail inconsistenc${detailCount === 1 ? "y" : "ies"} to explain` : ""}.`);
    lines.push(`Please address the findings listed in ${requests.length ? "Part B" : "this report"} through the CICOT FHCB Recognition System. The submission will be reviewed again after the requested updates are received.`);
  }
  const byHand = partA.filter(row => !row.status).length;
  const unreadable = coverage?.unreadable ?? 0;
  if (byHand || unreadable) lines.push(`${[byHand && `${byHand} item${byHand === 1 ? "" : "s"}`, unreadable && `${unreadable} unreadable file${unreadable === 1 ? "" : "s"}`].filter(Boolean).join(" and ")} still ${byHand + unreadable === 1 ? "has" : "have"} to be checked by hand.`);
  return lines.join(" ");
}

export function buildSummary(partA, requests, sectionsC, coverage) {
  const count = status => partA.filter(row => row.status === status).length;
  const manual = partA.filter(row => !row.status).length;
  const outcome = `${count("Not met")} required item(s) not met, ${count("Partial")} partially met, ${count("Complete")} complete, ${manual} to check by hand`;
  const points = [
    ...partA.filter(row => row.status === "Not met").slice(0, 3).map(row => `${row.document}: ${row.finding.split("\n")[0]}`),
    ...sectionsC.slice(0, 2).map(section => section.title),
  ];
  const note = coverage.readNone
    ? "None of the files could be read."
    : coverage.unreadable
      ? `${coverage.unreadable} file(s) could not be read clearly.`
      : "";
  return { outcome, points: points.join("\n"), note };
}

// Appendix: the weighted score. Only what can be worked out from the application is scored; the rest is left for the reviewer,
// and the report says so. Criterion 4 (internal consistency) is always the reviewer's judgement.
const STATUS_SCORE = { Complete: 1, Partial: 0.5, "Not met": 0 };
const pct = value => Math.round(value * 1000) / 10;

// What the AI check saw in an uploaded certificate: 0 = it is another kind of document, 0.5 = that could not be confirmed,
// 1 = it is the document asked for, or the file has not been checked (then only its presence counts).
function certificateValue(doc, results) {
  const found = results.find(item => item.file === doc.name && item.field === doc.field) ?? results.find(item => item.file === doc.name && !item.field);
  if (!found) return 1;
  const says = pattern => (found.issues ?? []).some(issue => pattern.test(issue));
  if (found.kind === "no" || says(/^The document is ".*", not a /)) return 0;
  if (!found.readable || found.kind === "unclear" || says(/^Could not confirm that this is /)) return 0.5;
  return 1;
}

export function buildScore(app, partA, aiReview) {
  const docs = app.docs ?? [];
  const people = personnelGaps(app);
  const results = aiReview?.status === "done" ? (aiReview.result?.documents ?? []) : [];
  // for each person of these sections: the best of the files uploaded as this certificate, 0 when there is none
  const sectionRows = (sections, file) => people.filter(person => sections.includes(person.section)).map(person =>
    Math.max(0, ...docs.filter(doc => doc.field === `${person.prefix}${file}`).map(doc => certificateValue(doc, results))));

  // D.1 each of the 20 items scored 0 to 1; an item that has to be checked by hand is left out of the average
  const scored = partA.filter(row => row.status in STATUS_SCORE);
  // fewer than half of the items scored (for example the AI check has not read the files) would give a number that means nothing
  const completeness = scored.length >= partA.length / 2 ? scored.reduce((sum, row) => sum + STATUS_SCORE[row.status], 0) / scored.length : null;
  const d1Table = ["Item" + "\t" + "Status" + "\t" + "Score", ...partA.map((row, index) => `${index + 1}. ${clean(row.document)}\t${row.status || "by hand"}\t${row.status in STATUS_SCORE ? STATUS_SCORE[row.status] : "-"}`)].join("\n");

  // D.2 educational certificates, by group (same weights as the reference: technical 40, Shariah 20, leadership 20, committee 20)
  const groups = [
    ["Technical and halal auditors", 40, ["technicalAuditors", "halalAuditors"]],
    ["Shariah auditors and advisory board", 20, ["shariahAuditors", "shariahAdvisoryBoard"]],
    ["Leadership (President, Overall In-Charge)", 20, ["president", "overallInCharge"]],
  ].map(([name, weight, sections]) => {
    const flags = sectionRows(sections, "educationCertificates");
    return { name, weight, count: flags.length, score: flags.length ? flags.reduce((sum, value) => sum + value, 0) / flags.length : null };
  });
  const assessed = groups.filter(group => group.score !== null);
  const weightSum = assessed.reduce((sum, group) => sum + group.weight, 0);
  const education = weightSum ? assessed.reduce((sum, group) => sum + group.weight * group.score, 0) / weightSum : null;
  const d2Table = [["Group", "Weight", "Score", "Basis"].join("\t"), ...groups.map(group => [group.name, `${group.weight}%`, group.score === null ? "-" : `${pct(group.score)}%`, group.count ? `${group.count} person(s) listed in Form 6` : "nobody listed"].join("\t")), "Committee members\t20%\t-\tNot in the application form: assess by hand"].join("\n");

  // D.3 training certificates held by the audit personnel
  const training = sectionRows(["technicalAuditors", "halalAuditors", "shariahAuditors", "shariahAdvisoryBoard"], "trainingCertificates");
  const trainingScore = training.length ? training.reduce((sum, value) => sum + value, 0) / training.length : null;
  const other = training.filter(value => value === 0.5).length;

  const round = value => (value === null ? "" : Math.round(value * 1000) / 10);
  return {
    criteria: [
      { name: "Completeness of documentation", weight: 25, score: round(completeness) },
      { name: "Evidence of educational qualifications", weight: 17.5, score: round(education) },
      { name: "Training and professional certificates", weight: 17.5, score: round(trainingScore) },
      { name: "Internal consistency", weight: 40, score: "" },
    ],
    scoreIntro: "Criteria 1 to 3 were worked out from the application by a fixed rule, shown below. Criterion 4 (internal consistency) is the reviewer's judgement and must be entered before the report is sent. Deductions the reference report makes for reviewer judgement (for example the employer named on a training certificate) are not applied here.",
    scoreDetails: [
      { title: "Completeness of documentation", text: `Each of the 20 required items is scored 0 to 1 (Complete 1, Partial 0.5, Not met 0). ${partA.length - scored.length} item(s) that have to be checked by hand are left out of the average.`, table: d1Table, notes: completeness === null ? "Too few items could be scored (fewer than half). Score this criterion by hand." : `Average: ${pct(completeness)}%.` },
      { title: "Evidence of educational qualifications", text: "A person scores 1 for an uploaded educational certificate, 0.5 when the file could not be confirmed to be one, and 0 when none was uploaded or the file is another kind of document. Groups that nobody is listed for are left out and the remaining weights are scaled to 100%.", table: d2Table, notes: education === null ? "" : `Weighted result: ${pct(education)}%.` },
      { title: "Training and professional certificates", text: trainingScore === null ? "Nobody is listed as an auditor or Shariah adviser." : `${training.filter(value => value === 1).length} of ${training.length} audit and Shariah personnel have a training certificate uploaded${other ? `; for ${other} more the file could not be confirmed to be one and counts half` : ""}. A file that is another kind of document does not count.`, table: "", notes: "" },
      { title: "Internal consistency", text: "Enter a score for each dimension below and an overall score for criterion 4 in the table above. The contradictions found are in Part C.", table: ["Dimension", "Weight", "Score", "Reference"].join("\t") + "\n" + ["Legal identity|20", "Governance and impartiality|20", "Declared personnel against qualifications|15", "Committee documentation|10", "Sample certificates|10", "Technical content (standards, schemes, SOP, application form)|10", "Client data|8", "Document control|7"].map(entry => { const [name, weight] = entry.split("|"); return [name, `${weight}%`, "", ""].join("\t"); }).join("\n"), notes: "" },
    ],
  };
}
