// หน้าที่ของไฟล์นี้ คำนวณค่าธรรมเนียมจากประเภทขอบข่ายและข้อมูลประกอบใบสมัคร
// The application fee and the check that an application is complete enough to be paid for.
// supabase/functions/create-charge/index.ts uses the same rules (the server always works the fee out itself); keep both in step.

// A person counts only when every answer and every document for them is there, as Form 6 requires.
export const PERSON_FIELDS = [
  "photo",
  "fullName",
  "position",
  "appointmentLetter",
  "jobDescription",
  "educationQualification",
  "educationCertificates",
  "workExperience",
  "trainingHistory",
  "trainingCertificates",
  "tasCertificate",
];

const isFilled = value =>
  typeof value === "string" ? value.trim() !== "" : Array.isArray(value) ? value.length > 0 : value != null;

export const isCompletePerson = person => Boolean(person && typeof person === "object") && PERSON_FIELDS.every(key => isFilled(person[key]));

// The sections of Form 6 that need at least one person (the Shariah auditors are optional).
export const REQUIRED_SECTIONS = [
  ["president", "President / Chairman"],
  ["overallInCharge", "Halal Certification Overall In-Charge"],
  ["shariahAdvisoryBoard", "Shariah Advisory Board"],
  ["technicalAuditors", "Technical Auditor(s)"],
  ["halalAuditors", "Halal Auditor(s)"],
];
const ALL_SECTIONS = [...REQUIRED_SECTIONS, ["shariahAuditors", "Shariah Auditor(s)"]];

// What still stops Form 6 from being paid for. Empty when it is complete.
export function form6Problems(form6) {
  const problems = [];
  if (!form6 || typeof form6 !== "object") return ["Form 6 is not saved yet."];
  for (const [key, title] of REQUIRED_SECTIONS) {
    if (!Array.isArray(form6[key]) || form6[key].length === 0) problems.push(`${title}: add at least one person.`);
  }
  for (const [key, title] of ALL_SECTIONS) {
    // a value that is not a list (damaged data) counts as no people instead of crashing the payment page
    const list = Array.isArray(form6[key]) ? form6[key] : [];
    const incomplete = list.filter(person => !isCompletePerson(person)).length;
    if (incomplete) problems.push(`${title}: ${incomplete} person(s) with missing answers or documents.`);
  }
  if (!Array.isArray(form6.scopeOfActivities) || form6.scopeOfActivities.length === 0) problems.push("Scope of activities: choose at least one.");
  if (!isFilled(form6.signature)) problems.push("The authorised signature is not uploaded.");
  return problems;
}

// US dollars. Scope: 1,500 for the first scope and 200 for each further one. Auditors: by the number of complete halal and
// technical auditors. Europe-wide recognition: 3,000 (without Form 6 the scopes chosen on Form 1 count, at least one).
export function calculateFeeUsd(form1, form6) {
  const europe = form1?.europeWideRecognition === true;
  const pickedScopes = Array.isArray(form6?.scopeOfActivities) ? form6.scopeOfActivities.length : 0;
  const europeScopes = Array.isArray(form1?.europeScopes) ? form1.europeScopes.length : 0;
  const scopeCount = pickedScopes > 0 ? pickedScopes : europe ? Math.max(1, europeScopes) : 0;

  const count = list => (Array.isArray(list) ? list.filter(isCompletePerson).length : 0);
  const halal = count(form6?.halalAuditors);
  const technical = count(form6?.technicalAuditors);
  const shariah = count(form6?.shariahAuditors);

  const scopeFee = scopeCount >= 1 ? 1500 + (scopeCount - 1) * 200 : 0;
  let auditorFee = 0;
  if (halal + technical === 1) auditorFee = 800;
  else if (halal >= 3 && technical >= 3) auditorFee = 500;
  else if (halal >= 2 && technical >= 2) auditorFee = 600;
  else if (halal >= 1 && technical >= 1) auditorFee = 700;
  const europeFee = europe ? 3000 : 0;

  return { scopeCount, scopeFee, auditorFee, europeFee, total: scopeFee + auditorFee + europeFee, halal, technical, shariah };
}
