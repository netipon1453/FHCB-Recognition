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

// The decisions offered for an application. A locked one stays visible and says why. This only guards the screen:
// changeStatus (Admin.jsx) and the database check the same rules again when a button is used.
// reviewsState: "loading", "ready" or "unavailable". unchecked: the numbers of the forms not yet marked.
export function decisionOptions(status, { reviewsState, unchecked, aiFound, aiPassed = false, flagged = [] }) {
  const option = (to, label, tone, extra = {}) => ({ to, label, tone, locked: "", options: undefined, ...extra });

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
      if (reviewsState !== "ready" || !flagged.length) return list;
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
  if (status === "onsite") return [option("approved", "Approve · inspection passed", "approve"), option("onsite_failed", "Not passed · applicant fixes", "reject")];
  if (status === "onsite_failed") return [option("onsite", "New inspection round", "review"), option("rejected", "Reject", "reject")];
  if (status === "rejected") return [option("pending", "Reopen application", "review")];
  if (status === "approved") return [option("review", "Reopen application", "review")];
  return [];
}
