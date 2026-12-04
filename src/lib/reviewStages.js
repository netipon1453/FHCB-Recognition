// หน้าที่ของไฟล์นี้ คำนวณขั้นตอนของใบสมัครและปุ่มตัดสินที่แอดมินกดได้ ณ ตอนนั้น (ใช้แสดงผลเท่านั้น)

// The four steps of an application, shown above its details. state: "done", "current", "wait" (the applicant has to act),
// "failed", "skipped" or "todo". A provisional certificate is only issued when the documents pass and a visit is still to come,
// so it tells whether an application went through the on-site stage.
export function reviewStages(app) {
  const visited = (app.certificates ?? []).some(certificate => certificate.kind === "provisional");
  const step = (key, label, state, note = "") => ({ key, label, state, note });
  let documents = step("documents", "Document review", "current");
  let onsite = step("onsite", "On-site", "todo", "if needed");
  let certificate = step("certificate", "Certificate", "todo");

  if (app.status === "correction") documents = step("documents", "Document review", "wait", "waiting for corrections");
  if (app.status === "onsite" || app.status === "onsite_failed") {
    documents = step("documents", "Document review", "done");
    onsite = app.status === "onsite" ? step("onsite", "On-site", "current") : step("onsite", "On-site", "wait", "not passed");
  }
  if (app.status === "approved") {
    documents = step("documents", "Document review", "done");
    onsite = visited ? step("onsite", "On-site", "done") : step("onsite", "On-site", "skipped", "not required");
    certificate = step("certificate", "Certificate", "done");
  }
  if (app.status === "rejected") {
    if (visited) {
      documents = step("documents", "Document review", "done");
      onsite = step("onsite", "On-site", "failed", "rejected");
    } else {
      documents = step("documents", "Document review", "failed", "rejected");
    }
  }
  return [step("submitted", "Submitted", "done"), documents, onsite, certificate];
}

// An application gets three on-site assessment rounds. A round is used by any appointment that was not cancelled.
export const ONSITE_ROUNDS = [1, 2, 3];
export const roundsUsedBy = appointments => appointments.filter(item => item.status !== "cancelled").map(item => item.round);
export const freeRounds = used => ONSITE_ROUNDS.filter(round => !used.includes(round));
export const ROUNDS_USED_UP = "All 3 on-site assessment rounds have been used.";

// The forms a correction request sends back, each with what was asked for in it: { 3: [{ key, label, reason }] }.
// A document counts for the form it belongs to; a full revision sends back all six. formOfField: field -> "form3" (or null).
export function returnedForms({ docs = [], forms = [], full = false } = {}, formOfField) {
  const returned = {};
  const add = (formKey, item) => {
    const no = Number(/^form([1-6])$/.exec(formKey ?? "")?.[1]);
    if (no) (returned[no] ??= []).push(item);
  };
  forms.forEach(item => add(item.form, { key: "general", label: "", reason: item.text }));
  docs.forEach(item => add(formOfField(item.field), { key: `returned:${item.field}`, label: item.label, reason: item.text }));
  if (full) {
    for (let no = 1; no <= 6; no++) returned[no] ??= [{ key: "general", label: "", reason: "Returned for a full revision." }];
  }
  return returned;
}

// The decisions offered for an application. A locked one stays visible and says why. This only guards the screen:
// changeStatus (Admin.jsx) and the database check the same rules again when a button is used.
// reviewsState: "loading", "ready" or "unavailable". unchecked: the numbers of the forms not yet marked.
export function decisionOptions(status, { reviewsState, unchecked, aiFound, aiPassed = false, flagged = [], roundsUsed = [] }) {
  const option = (to, label, tone, extra = {}) => ({ to, label, tone, locked: "", options: undefined, ...extra });
  // with no round left, the application cannot be sent (back) to the on-site stage
  const capped = list => (freeRounds(roundsUsed).length ? list : list.map(item => (item.to === "onsite" && !item.locked ? { ...item, locked: ROUNDS_USED_UP } : item)));

  if (status === "pending" || status === "review") {
    const list = [
      option("approved", "Approve · no on-site", "approve"),
      option("onsite", "Send to on-site", "review"),
      option("correction", "Return for correction", "review"),
      option("rejected", "Reject", "reject"),
    ];
    let reason = "";
    if (reviewsState === "loading") reason = "Loading the form checks…";
    // either way of checking will do: the six forms marked by hand, or an AI check that found nothing at all (aiPassed)
    else if (reviewsState === "ready" && unchecked.length && !aiPassed) reason = `Check all six forms first. ${unchecked.length} left.`;
    if (!reason) {
      if (reviewsState !== "ready" || !flagged.length) return capped(list);
      // the same rule as the check made when the button is used (reviewGate): a form that needs a fix stops a pass
      const fix = `${flagged.length === 1 ? "1 form needs" : `${flagged.length} forms need`} a fix. Return the application, or remove the flag.`;
      return list.map(item => (item.to === "approved" || item.to === "onsite" ? { ...item, locked: fix } : item));
    }
    return list.map(item =>
      // points found by the AI check can be sent back before the forms are all read
      item.to === "correction" && aiFound && reviewsState === "ready" ? { ...item, options: { skipFormCheck: true } } : { ...item, locked: reason },
    );
  }
  if (status === "correction") return [option("review", "Back to pending review", "review"), option("rejected", "Reject", "reject")];
  if (status === "onsite") {
    // Reject needs no visit: it closes an application whose applicant gave up or can no longer be assessed.
    return [option("approved", "Approve · inspection passed", "approve"), option("onsite_failed", "Not passed · applicant fixes", "reject"), option("rejected", "Reject without a result", "reject")];
  }
  if (status === "onsite_failed") return capped([option("onsite", "New inspection round", "review"), option("rejected", "Reject", "reject")]);
  if (status === "rejected") return [option("pending", "Reopen application", "review")];
  if (status === "approved") return [option("review", "Reopen application", "review")];
  return [];
}
