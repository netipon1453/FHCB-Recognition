// หน้าที่ของไฟล์นี้ ให้ผู้สมัครแก้รายการที่ผู้ตรวจระบุและส่งข้อมูลกลับเข้าระบบ
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Swal from "sweetalert2";
import FormShell, { ActionBar, Section, UploadSlot } from "../../components/FormKit/FormKit";
import { useUploads } from "../../components/FormKit/useFormKit";
import {
  acceptForField,
  clearCorrected,
  correctedForms,
  dropFiles,
  fetchCorrectionRequest,
  heldFiles,
  holdFiles,
  isMultipleField,
  submitCorrections,
} from "../../lib/corrections";
import { draft } from "../../lib/draft";
import { notifyError, notifySuccess, notifyWarning } from "../../lib/notify";
import { unsaved } from "../../lib/unsaved";
import "./Correct.css";

const FORM_KEYS = ["form1", "form2", "form3", "form4", "form5", "form6"];

// "Edit & resubmit": the applicant sends again only what the administrator ticked when returning the application, which is
// documents to replace and forms whose answers must be corrected. Everything else stays as it is.
export default function Correct() {
  const { applicationId } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, application: null, items: [], forms: [], formReasons: {}, full: false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCorrectionRequest(applicationId)
      .catch(() => ({ application: null, items: [], forms: [], formReasons: {}, full: false }))
      .then(result => !cancelled && setState({ loading: false, ...result }));
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  const { loading, application, items, forms, formReasons, full, progress, progressUnavailable } = state;
  const done = progress?.forms ?? (application ? correctedForms(application.id) : []);
  const completeDocuments = new Set(progress?.documents ?? []);
  const savedFor = field =>
    FORM_KEYS.flatMap(key => application?.[key]?.uploads || []).filter(upload => upload.field === field);
  const uploads = useUploads(savedFor, field => setErrors(prev => (prev[field] ? { ...prev, [field]: "" } : prev)), heldFiles(applicationId));

  useEffect(() => {
    holdFiles(applicationId, uploads.chosen);
    if (Object.values(uploads.chosen).some(list => list.length)) unsaved.mark();
  }, [applicationId, uploads.chosen]);

  const total = items.length + forms.length;
  const finished = items.filter(item => uploads.files(item.field).length || completeDocuments.has(item.field)).length
    + forms.filter(form => done.includes(form)).length;

  async function submit(event) {
    event.preventDefault();
    const found = {};
    items.forEach(item => {
      if (!uploads.files(item.field).length && !completeDocuments.has(item.field)) found[item.field] = "Please upload the corrected file.";
    });
    if (Object.keys(found).length) {
      setErrors(found);
      document.getElementById(Object.keys(found)[0])?.scrollIntoView({ behavior: "smooth", block: "center" });
      notifyWarning("Some documents still need a new file.");
      return;
    }
    const waiting = forms.filter(form => !done.includes(form));
    if (waiting.length) {
      notifyWarning(`Please correct and save ${waiting.map(form => form.replace("form", "Form ")).join(", ")} first.`);
      return;
    }

    setBusy(true);
    const filesByField = Object.fromEntries(items.filter(item => uploads.files(item.field).length).map(item => [item.field, uploads.files(item.field)]));
    const failure = await submitCorrections(application, filesByField);
    setBusy(false);
    if (failure) {
      notifyError(failure);
      return;
    }
    unsaved.clear();
    dropFiles(application.id);
    clearCorrected(application.id);
    draft.clear();
    await notifySuccess("Your corrections were sent for review. No new payment is needed.");
    navigate("/dashboard");
  }

  // Full revision: the applicant changed whatever the message asked for in the forms, and sends the application back for review.
  async function resubmitAll() {
    const answer = await Swal.fire({
      icon: "question",
      title: "Resubmit for review?",
      text: "Make sure you have corrected and saved everything the reviewer asked for. No new payment is needed.",
      showCancelButton: true,
      confirmButtonText: "Resubmit",
      confirmButtonColor: "#0b6b3a",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const failure = await submitCorrections(application, {});
    setBusy(false);
    if (failure) {
      notifyError(failure);
      return;
    }
    unsaved.clear();
    clearCorrected(application.id);
    draft.clear();
    await notifySuccess("Your corrections were sent for review. No new payment is needed.");
    navigate("/dashboard");
  }

  function openForm(formKey) {
    draft.set(application);
    navigate(`/apply/${formKey.replace("form", "")}`);
  }

  const shell = (children, withFooter = false) => (
    <FormShell
      name="correct"
      title="Correct your application"
      applicationCode={application?.application_code}
      applicationDate={application?.created_at}
      footer={
        withFooter ? (
          <ActionBar formId="correct-form" onPrevious={() => navigate("/dashboard")} saving={busy} nextLabel="Resubmit for review" />
        ) : null
      }
    >
      {children}
    </FormShell>
  );

  if (loading) return shell(<p>Loading…</p>);

  if (!application || application.status !== "needs_correction") {
    return shell(
      <section className="fk-card">
        <p>This application is not waiting for corrections.</p>
        <Link to="/dashboard">Back to dashboard</Link>
      </section>,
    );
  }

  if (progressUnavailable || (!full && !total)) {
    return shell(
      <section className="fk-card">
        <p>The correction instructions are unavailable. Please contact CICOT with your application reference.</p>
        <Link to="/dashboard">Back to dashboard</Link>
      </section>,
    );
  }

  if (full) {
    return shell(
      <section className="fk-card">
        {application.review_note && <p className="correct-note">{application.review_note}</p>}
        <p>
          The reviewer asked for a full revision, so you can correct any part of the application. Open the forms, change what the
          message above asks for and save each form, then come back here and press Resubmit. No new payment is needed.
        </p>
        <div className="correct-actions">
          <button type="button" className="fk-btn fk-btn-outline" onClick={() => openForm("form1")} disabled={busy}>
            Open all forms
          </button>
          <button type="button" className="fk-btn fk-btn-primary" onClick={resubmitAll} disabled={busy}>
            Resubmit for review
          </button>
          <Link to="/dashboard">Back to dashboard</Link>
        </div>
      </section>,
    );
  }

  return shell(
    <form id="correct-form" noValidate onSubmit={submit}>
      {application.review_note && <p className="correct-note">{application.review_note}</p>}
      <p className="correct-progress">
        {finished} of {total} item{total === 1 ? "" : "s"} done
      </p>

      {items.length > 0 && (
        <Section title="Documents to replace" description="Choose a new file for each outstanding document. They are sent when you press Resubmit for review. Files already saved in this round can be kept.">
          {items.map(item => (
            <UploadSlot
              key={item.field}
              field={item.field}
              label={item.label}
              description={item.text}
              uploads={uploads}
              savedFor={savedFor}
              error={errors[item.field]}
              multiple={isMultipleField(item.field)}
              accept={acceptForField(item.field)}
              required={!completeDocuments.has(item.field)}
            />
          ))}
        </Section>
      )}

      {forms.length > 0 && (
        <Section title="Answers to correct" description="Open each form below, correct the answers described, and save it.">
          {forms.map(formKey => (
            <div key={formKey} className="correct-form-row fk-full">
              <div>
                <strong>{formReasons[formKey]?.label || formKey.replace("form", "Form ")}</strong>
                <p>{formReasons[formKey]?.text}</p>
              </div>
              <div className="correct-form-state">
                <span className={done.includes(formKey) ? "correct-done" : "correct-todo"}>
                  {done.includes(formKey) ? "✓ Saved" : "To do"}
                </span>
                <button type="button" className="fk-btn fk-btn-outline" onClick={() => openForm(formKey)}>
                  {done.includes(formKey) ? "Open again" : "Open form"}
                </button>
              </div>
            </div>
          ))}
        </Section>
      )}
    </form>,
    true,
  );
}
