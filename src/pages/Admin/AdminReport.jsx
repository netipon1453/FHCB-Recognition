// หน้าที่ของไฟล์นี้ เปิดและแก้ร่างรายงานของใบสมัคร รวมถึงแสดงตัวอย่างเอกสาร
import { useCallback, useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import ReportVerificationFields from "./ReportVerificationFields";
import { verificationError } from "../../lib/reportVerification";
import { fetchLatestAiReview } from "../../lib/adminApi";
import { downloadReport, reportHtml } from "../../lib/reportDocument";
import { fetchDefaultSignature, signatureSnapshot } from "../../lib/signatures";
import {
  aiCoverage,
  buildReportDraft,
  collectReportInputs,
  createAiDraftReport,
  createAiFormDrafts,
  createReport,
  deleteReportDraft,
  documentSlots,
  fetchReports,
  ITEM_SNIPPETS,
  REPORT_TEMPLATES,
  saveReportDraft,
  sendReport,
} from "../../lib/reports";

const when = value => (value ? new Date(value).toLocaleString("en-GB") : "");
const SOURCE_TAG = { ai: "AI-written, please review", ai_edited: "AI-written, edited", system: "Automatic" };

const copyOf = report => ({
  title: report.title,
  summary: report.summary,
  verification: report.verification,
  items: report.items.map(item => ({ ...item })),
});

const reportSource = (report, items) =>
  report?.source === "ai" || items.some(item => item.source === "ai" || item.source === "ai_edited") ? "ai" : "manual";

export default function AdminReport({ app, initialReportId }) {
  const previewDialog = useRef(null);
  const [previewHtml, setPreviewHtml] = useState("");
  const [state, setState] = useState({ loading: true, reports: [], unavailable: false });
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [picker, setPicker] = useState(null);
  const [mySignature, setMySignature] = useState(null);

  const load = useCallback(async () => {
    const { reports, unavailable } = await fetchReports(app.id);
    setState({ loading: false, reports, unavailable });
    return reports;
  }, [app.id]);

  useEffect(() => {
    let active = true;
    load().then(reports => {
      if (!active) return;
      const report = reports.find(item => item.id === initialReportId)
        ?? reports.find(item => item.status === "draft")
        ?? reports[0];
      if (report) {
        setOpenId(report.id);
        setForm(copyOf(report));
      }
    });
    fetchDefaultSignature("report").then(({ signature }) => {
      if (active) setMySignature(signatureSnapshot(signature));
    });
    return () => { active = false; };
  }, [initialReportId, load]);

  const { reports, loading, unavailable } = state;
  const slots = documentSlots(app);
  const current = reports.find(report => report.id === openId) ?? null;
  const editable = current?.status === "draft";
  const dirty = editable && form && JSON.stringify(form) !== JSON.stringify(copyOf(current));

  function open(report) {
    setOpenId(report.id);
    setForm(copyOf(report));
    setMessage("");
  }

  async function canSwitch() {
    if (!dirty) return true;
    const answer = await Swal.fire({
      icon: "warning",
      title: "Discard unsaved edits?",
      showCancelButton: true,
      confirmButtonText: "Discard edits",
    });
    return answer.isConfirmed;
  }

  async function useAiCheck() {
    if (!(await canSwitch())) return;
    setBusy(true);
    setMessage("");
    try {
      const { review, unavailable } = await fetchLatestAiReview(app.id);
      if (unavailable || review?.status !== "done") {
        setMessage(unavailable ? "Could not load the latest AI check." : "Run the AI Document Check and wait for it to finish.");
        return;
      }
      const [result, forms] = await Promise.all([createAiDraftReport(app, review), createAiFormDrafts(app, review)]);
      const report = result.report ?? forms.reports[0];
      if (report) {
        await load();
        setPicker(null);
        open(report);
        if (forms.failed) setMessage("Some form reports could not be saved. Check that supabase-schema.sql has been applied.");
      } else {
        setMessage(result.state === "unreadable"
          ? "The AI could not read any files. Run supabase-schema.sql to draft the manual-review findings."
          : "Could not save the AI report draft.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function openPicker() {
    if (picker) {
      setPicker(null);
      return;
    }
    setMessage("");
    const { review } = await fetchLatestAiReview(app.id);
    const { missing, fromAi, toConfirm } = collectReportInputs(app, review);
    const coverage = aiCoverage(review);
    setPicker({
      review,
      missing: missing.length,
      issues: fromAi.length,
      toConfirm,
      aiDone: coverage.done,
      unreadable: coverage.unreadable,
      readNone: coverage.readNone,
      templateId: "verification",
    });
  }

  async function create() {
    if (!(await canSwitch())) return;
    setBusy(true);
    setMessage("");
    const draft = buildReportDraft(app, picker.review, picker.templateId);
    const created = await createReport(app.id, draft);
    if (!created) {
      setMessage("Could not create the report.");
    } else {
      setPicker(null);
      const list = await load();
      const fresh = list.find(report => report.id === created.id);
      if (fresh) open(fresh);
    }
    setBusy(false);
  }

  function addSnippet(id) {
    const snippet = ITEM_SNIPPETS.find(item => item.id === id);
    if (!snippet) return;
    setForm(prev => ({
      ...prev,
      items: [...prev.items, { kind: snippet.kind, label: "", text: snippet.text, source: "admin", hint: snippet.label }],
    }));
  }

  const changeItem = (index, patch) =>
    setForm(prev => ({
      ...prev,
      items: prev.items.map((item, i) => {
        if (i !== index) return item;
        const next = { ...item, ...patch };
        if (patch.text !== undefined && item.source === "ai") next.source = "ai_edited";
        return next;
      }),
    }));

  const removeItem = index => setForm(prev => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));

  const addItem = kind =>
    setForm(prev => ({ ...prev, items: [...prev.items, { kind, label: "", text: "", source: "admin" }] }));

  async function save() {
    setBusy(true);
    const saved = await saveReportDraft(openId, { ...form, source: reportSource(current, form.items) });
    setMessage(saved ? "Draft saved." : "Could not save the draft. If detailed verification was added, check that supabase-schema.sql has been applied.");
    if (saved) await load();
    setBusy(false);
    return Boolean(saved);
  }

  async function send() {
    if (!editable || busy) return;
    const error = verificationError(form.verification ?? {});
    if (error) {
      setMessage(error);
      return;
    }

    const incomplete = form.items.some(item => !item.label.trim() || !item.text.trim());
    if (incomplete) {
      setMessage("Every item needs a document name and a description. Fill them in or remove the item.");
      return;
    }

    // Items ask the applicant to upload or correct something, which they can only do while the application is returned for
    // correction. Otherwise the report would give them an instruction they cannot follow.
    if (form.items.length > 0 && app.status !== "correction") {
      await Swal.fire({
        icon: "info",
        title: "The applicant cannot act on this report yet",
        html: `This report lists ${form.items.length} item(s) to upload or correct, but the application is not returned for correction, so the applicant cannot change anything.<br><br>Use <b>Return for correction</b> instead: tick the same documents or forms there and a report is sent with it. To send this report only as information, remove its items first.`,
        confirmButtonColor: "#0b6b3a",
      });
      return;
    }

    setBusy(true);
    // A report that AI wrote only goes out when the person sending it says they read it.
    const fromAi = current?.source === "ai" || form.items.some(item => item.source === "ai");
    const answer = await Swal.fire({
      icon: "question",
      title: "Send this report to the applicant?",
      html: `The applicant will see the report on their dashboard and can download it.<br>A sent report can no longer be edited.${
        mySignature ? "" : "<br><br><b>No signatory is set for review reports.</b> The report will have a blank signature line. Choose one under Signatories first if you want it printed."
      }`,
      ...(fromAi
        ? {
            input: "checkbox",
            inputPlaceholder: "I have read this AI-written report, checked it against the documents and changed what was wrong.",
            inputValidator: value => (value ? undefined : "Tick the box to confirm you reviewed the report."),
          }
        : {}),
      showCancelButton: true,
      confirmButtonText: "Send report",
      confirmButtonColor: "#0b6b3a",
    });
    if (!answer.isConfirmed) {
      setBusy(false);
      return;
    }

    const sent = await sendReport(openId, mySignature, { ...form, source: reportSource(current, form.items) });
    if (sent) {
      setState(prev => ({ ...prev, reports: prev.reports.map(report => report.id === sent.id ? sent : report) }));
      setForm(copyOf(sent));
      setMessage("Report sent to the applicant.");
    } else {
      const reports = await load();
      const latest = reports.find(report => report.id === openId);
      if (latest?.status === "sent") {
        setForm(copyOf(latest));
        setMessage("This report has already been sent.");
      } else {
        setMessage("Could not send the report.");
      }
    }
    setBusy(false);
  }

  async function discard() {
    const answer = await Swal.fire({
      icon: "warning",
      title: "Delete this draft?",
      showCancelButton: true,
      confirmButtonText: "Delete",
      confirmButtonColor: "#c0392b",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    if (await deleteReportDraft(openId)) {
      setOpenId(null);
      setForm(null);
      await load();
      setMessage("Draft deleted.");
    } else {
      setMessage("Could not delete the draft.");
    }
    setBusy(false);
  }

  const forApplicant = report => ({
    ...report,
    fhcb_applications: { application_code: app.ref, form1: { company_name: app.org, country: app.country } },
  });
  const download = report => downloadReport(forApplicant(report));
  function preview() {
    const report = editable ? { ...current, ...form, signature: mySignature } : current;
    setPreviewHtml(reportHtml(forApplicant(report)));
    previewDialog.current.showModal();
  }

  if (unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The reports table is not set up yet. Run supabase-schema.sql first.</p>;
  }

  return (
    <>
      <div className="modal-section-title">Review Report</div>
      <div className="report-toolbar">
        <label className="report-select">
          Open report
          <select
            className="notes-area"
            value={openId ?? ""}
            disabled={loading || busy || !reports.length}
            onChange={async event => {
              const selected = reports.find(report => report.id === event.target.value);
              if (selected && await canSwitch()) open(selected);
            }}
          >
            <option value="" disabled>{loading ? "Loading reports…" : "No reports yet"}</option>
            {reports.map(report => (
              <option key={report.id} value={report.id}>
                {report.status === "sent" ? "Sent" : report.source === "ai" ? "AI draft" : "Draft"} · {report.title} · {when(report.sent_at ?? report.created_at)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="topbar-btn ghost" onClick={useAiCheck} disabled={busy || loading}>Use latest AI check</button>
        <button type="button" className="topbar-btn primary" onClick={openPicker} disabled={busy || loading} aria-expanded={Boolean(picker)}>
          {picker ? "Close templates" : "Create report"}
        </button>
      </div>

      {picker && (
        <div className="detail-entry" style={{ marginTop: 12 }}>
          <div className="detail-entry-title">Choose a ready-made report</div>
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 8px" }}>
            Found for this application: {picker.missing} missing document(s) ·{" "}
            {picker.readNone
              ? "the AI check could not read any file, so it is not used"
              : picker.aiDone
                ? `${picker.issues} point(s) from the AI check${picker.unreadable ? ` (${picker.unreadable} file(s) it could not read)` : ""}`
                : "no finished AI check yet"}
            . A report written from an AI check is marked as AI-written and can be edited in full; it is only sent when you send it.
          </p>
          {REPORT_TEMPLATES.map(template => {
            const blocked = template.needsNoMissing && (picker.missing > 0 || picker.issues > 0 || picker.toConfirm > 0 || picker.unreadable > 0);
            return (
              <label
                key={template.id}
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                  padding: "8px 10px",
                  marginBottom: 6,
                  border: "1px solid var(--border, #e5e7eb)",
                  borderRadius: 8,
                  opacity: blocked ? 0.5 : 1,
                  cursor: blocked ? "not-allowed" : "pointer",
                  background: picker.templateId === template.id ? "#ecfdf5" : "transparent",
                }}
              >
                <input
                  type="radio"
                  name="report-template"
                  disabled={blocked}
                  checked={picker.templateId === template.id}
                  onChange={() => setPicker(prev => ({ ...prev, templateId: template.id }))}
                />
                <span>
                  <strong style={{ fontSize: "0.88rem" }}>{template.name}</strong>
                  <br />
                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    {template.description}
                    {blocked ? " (The check has findings or unread files.)" : ""}
                  </span>
                </span>
              </label>
            );
          })}
          <button className="topbar-btn primary" style={{ marginTop: 6 }} onClick={create} disabled={busy}>
            Create from this template
          </button>
        </div>
      )}

      {current && form && (
        <div style={{ marginTop: 20, borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 14 }}>
          <div className="modal-section-title">{editable ? "Edit report" : "Sent report"}</div>

          {editable && current.source === "ai" && (
            <div className="form-banner issue" style={{ marginBottom: 10 }}>
              <div>
                <b>🤖 Written by AI from the document check.</b> It can be wrong. Read every line against the documents, edit or remove
                what is not right, then send it yourself. <b>Nothing is sent until you press Send to applicant.</b>
              </div>
            </div>
          )}

          <label htmlFor="report-title" style={{ fontSize: "0.8rem", fontWeight: 600 }}>Title</label>
          <input
            id="report-title"
            className="notes-area"
            style={{ minHeight: 0, height: 38, marginBottom: 10 }}
            value={form.title}
            disabled={!editable}
            onChange={event => setForm(prev => ({ ...prev, title: event.target.value }))}
          />

          <label htmlFor="report-summary" style={{ fontSize: "0.8rem", fontWeight: 600 }}>Executive summary</label>
          <textarea
            id="report-summary"
            className="notes-area"
            value={form.summary}
            disabled={!editable}
            onChange={event => setForm(prev => ({ ...prev, summary: event.target.value }))}
          />

          <ReportVerificationFields
            key={current.id}
            openByDefault={editable}
            showReview={editable && current.source === "ai"}
            value={form.verification}
            disabled={!editable || busy}
            onChange={verification => setForm(prev => ({ ...prev, verification }))}
          />

          <div className="modal-section-title" style={{ marginTop: 16 }}>
            Application corrections ({form.items.length})
          </div>
          {form.items.length === 0 && <p style={{ fontSize: "0.85rem" }}>No application correction items.</p>}

          {form.items.map((item, index) => (
            <div key={index} className="detail-entry">
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
                <span className={`badge ${item.kind === "missing" ? "badge-rejected" : "badge-pending"}`}>
                  {item.kind === "missing" ? "Missing" : "To correct"}
                </span>
                {item.hint && <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Ready-made: {item.hint}</span>}
                {SOURCE_TAG[item.source] && (
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>🤖 {SOURCE_TAG[item.source]}</span>
                )}
                {editable && (
                  <button
                    className="topbar-btn ghost"
                    style={{ marginLeft: "auto" }}
                    onClick={() => removeItem(index)}
                    disabled={busy}
                  >
                    Remove
                  </button>
                )}
              </div>
              <input
                className="notes-area"
                style={{ minHeight: 0, height: 36, marginBottom: 6 }}
                placeholder="Document name"
                value={item.label}
                disabled={!editable}
                onChange={event => changeItem(index, { label: event.target.value })}
              />
              <select
                className="notes-area"
                style={{ minHeight: 0, height: 36, marginBottom: 6 }}
                value={item.field || ""}
                disabled={!editable}
                onChange={event => {
                  const slot = slots.find(entry => entry.field === event.target.value);
                  changeItem(index, { field: event.target.value || undefined, ...(slot && !item.label.trim() ? { label: slot.label } : {}) });
                }}
              >
                <option value="">Document the applicant must upload again (optional)</option>
                {slots.map(slot => (
                  <option key={slot.field} value={slot.field}>
                    {slot.label}
                  </option>
                ))}
              </select>
              <textarea
                className="notes-area"
                style={{ minHeight: 64 }}
                placeholder="What is missing or what must be corrected"
                value={item.text}
                disabled={!editable}
                onChange={event => changeItem(index, { text: event.target.value })}
              />
            </div>
          ))}

          {editable && (
            <div style={{ marginTop: 8 }}>
              <select
                className="topbar-btn ghost"
                aria-label="Add correction item"
                value=""
                disabled={busy}
                onChange={event => {
                  const choice = event.target.value;
                  if (choice === "missing" || choice === "issue") addItem(choice);
                  else addSnippet(choice);
                }}
              >
                <option value="" disabled>+ Add correction item…</option>
                <optgroup label="Write your own">
                  <option value="missing">Missing document</option>
                  <option value="issue">Point to correct</option>
                </optgroup>
                <optgroup label="Ready-made reasons">
                  {ITEM_SNIPPETS.map(snippet => (
                    <option key={snippet.id} value={snippet.id}>{snippet.label}</option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}

          <div className="report-editor-actions">
            {editable ? (
              <>
                <button className="topbar-btn ghost" onClick={save} disabled={busy}>
                  Save draft
                </button>
                <button className="topbar-btn ghost" onClick={preview} disabled={busy}>
                  Preview
                </button>
                <button className="topbar-btn primary" onClick={send} disabled={busy}>
                  Send to applicant
                </button>
                <button className="topbar-btn ghost report-delete-draft" onClick={discard} disabled={busy}>
                  Delete draft
                </button>
              </>
            ) : (
              <>
                <button className="topbar-btn primary" onClick={() => download(current)}>
                  ⬇️ Download PDF
                </button>
                <button className="topbar-btn ghost" onClick={preview}>
                  👁️ View
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <dialog ref={previewDialog} className="report-preview-dialog" aria-labelledby="report-preview-title" onClose={() => setPreviewHtml("")}>
        <div className="report-preview-header">
          <strong id="report-preview-title">Report preview</strong>
          <form method="dialog">
            <button type="submit" className="topbar-btn ghost">Close</button>
          </form>
        </div>
        {previewHtml && <iframe title="Report document" srcDoc={previewHtml} />}
      </dialog>

      {message && <p role="status" style={{ fontSize: "0.85rem", marginTop: 10 }}>{message}</p>}
    </>
  );
}
