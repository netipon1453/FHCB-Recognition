// หน้าที่ของไฟล์นี้ เตรียมข้อมูลการตรวจและผลประเมินสำหรับช่องที่ใช้ในรายงาน
export const REVIEW_STATUSES = ["Complete", "Partial", "Not met"];

export const SCORE_CRITERIA = [
  { name: "Completeness of documentation", weight: 25, score: "" },
  { name: "Evidence of educational qualifications", weight: 17.5, score: "" },
  { name: "Training and professional certificates", weight: 17.5, score: "" },
  { name: "Internal consistency", weight: 40, score: "" },
];

export function assessmentScore(criteria = []) {
  if (!criteria.length) return null;
  const valid = criteria.every(({ name, weight, score }) =>
    name.trim() && [weight, score].every(value => String(value ?? "").trim() && Number(value) >= 0 && Number(value) <= 100),
  );
  const totalWeight = criteria.reduce((sum, row) => sum + Number(row.weight), 0);
  if (!valid || Math.abs(totalWeight - 100) > 0.00001) return null;
  return criteria.reduce((sum, row) => sum + Number(row.weight) * Number(row.score) / 100, 0);
}

export function verificationError(details) {
  if (details.review?.some(row => !row.document.trim() || !REVIEW_STATUSES.includes(row.status))) {
    return "Each Part A row needs a required document and a status.";
  }
  const empty = details.review?.findIndex(row => (row.status === "Partial" || row.status === "Not met") && !row.finding?.trim()) ?? -1;
  if (empty >= 0) return `Part A row ${empty + 1} is ${details.review[empty].status}: write what is missing or wrong.`;
  if (details.criteria?.length && assessmentScore(details.criteria) === null) {
    return "Enter a name and a score from 0 to 100 for each criterion. Weights must total 100%.";
  }
  if (details.requests?.some(group => !group.text.trim())) {
    return "Each Part B group needs at least one document request.";
  }
  for (const section of [...(details.inconsistencies ?? []), ...(details.scoreDetails ?? [])]) {
    if (!section.title.trim()) return "Enter a title for each Part C and Appendix subsection.";
    if (section.table.trim() && parseReportTable(section.table).length < 2) {
      return "A subsection table needs a header row and at least one data row.";
    }
  }
  return "";
}

// Spreadsheet clipboard text may quote cells containing tabs, line breaks or quotes.
export function parseReportTable(text = "") {
  const rows = [];
  let row = [];
  const cell = /(?:"((?:[^"]|"")*)"|([^\t\r\n]*))(\t|\r\n?|\n|$)/gy;
  while (cell.lastIndex < text.length) {
    const [, quoted, plain, separator] = cell.exec(text);
    row.push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
    if (separator !== "\t") {
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    }
  }
  if (row.some(value => value.trim())) rows.push([...row, ""]);
  return rows;
}

// Ready-made structure of the standard verification report. Only headings and table columns: the content is written by the reviewer.
export const PART_B_GROUPS = ["Legal entity and territory", "Personnel", "Evidence documents"].map(title => ({ title, text: "" }));

export const PART_C_SECTIONS = [
  { title: "Declared personnel against qualifications submitted", text: "", table: ["Name", "Role declared", "Qualification claimed", "Evidence submitted", "Result"].join("\t"), notes: "" },
  { title: "Committee members with no CV and no qualification", text: "", table: ["Named person", "Committee", "Documents supplied", "What is missing"].join("\t"), notes: "" },
  { title: "Governance and impartiality contradictions", text: "", table: "", notes: "" },
  { title: "Legal identity contradictions", text: "", table: "", notes: "" },
  { title: "Sample certificates", text: "", table: "", notes: "" },
  { title: "Client list", text: "", table: "", notes: "" },
  { title: "Document control", text: "", table: "", notes: "" },
].map(section => ({ ...section }));

export const SCORE_DIMENSIONS = [
  ["Legal identity", 20],
  ["Governance and impartiality", 20],
  ["Declared personnel against qualifications", 15],
  ["Committee documentation", 10],
  ["Sample certificates", 10],
  ["Technical content (standards, schemes, SOP, application form)", 10],
  ["Client data", 8],
  ["Document control", 7],
];

export const SCORE_SECTIONS = [
  { title: "Completeness of documentation", text: "", table: ["Item", "Status", "Score"].join("\t"), notes: "" },
  { title: "Evidence of educational qualifications", text: "", table: ["Group", "Weight", "Score", "Basis"].join("\t"), notes: "" },
  { title: "Training and professional certificates", text: "", table: "", notes: "" },
  { title: "Internal consistency", text: "", table: ["Dimension", "Weight", "Score", "Reference"].join("\t") + "\n" + SCORE_DIMENSIONS.map(([name, weight]) => [name, weight + "%", "", ""].join("\t")).join("\n"), notes: "" },
  { title: "Sensitivity of the result", text: "", table: "", notes: "" },
].map(section => ({ ...section }));
