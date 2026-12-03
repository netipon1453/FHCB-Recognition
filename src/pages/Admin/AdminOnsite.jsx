// หน้าที่ของไฟล์นี้ จัดการนัดหมายและบันทึกผลตรวจสถานที่ของใบสมัคร
import { useCallback, useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import { appointmentHtml, downloadAppointmentLetter } from "../../lib/appointmentDocument";
import { assessorLine, composeAssessors, listAssessors, splitAssessors } from "../../lib/assessors";
import { fetchDefaultSignature, signatureReminder } from "../../lib/signatures";
import {
  APPOINTMENT_LABEL,
  ASSESSMENT_TYPES,
  CRITERIA,
  DEFAULT_ASSESSMENT_TYPES,
  DEFAULT_CRITERIA,
  askToChooseAgain,
  cancelAppointment,
  confirmRequestedDate,
  createAppointment,
  describeSlot,
  endDateOf,
  fetchAppointments,
  draftsSupported,
  openAppointment,
  sendAppointment,
  updateAppointmentPlan,
} from "../../lib/onsite";
import { ONSITE_ROUNDS, ROUNDS_USED_UP, freeRounds, roundsUsedBy } from "../../lib/reviewStages";

// the summary shown in the confirmation dialogs is HTML, so what the administrator typed is escaped first
const escapeText = value => String(value ?? "").replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);

const MAX_OPTIONS = 3;
const when = value => (value ? new Date(value).toLocaleString("en-GB") : "");
const RESULT_LABEL = { pass: "✅ Passed", fail: "❌ Failed" };
const LABEL = { fontSize: "0.78rem", fontWeight: 600, display: "block", margin: "10px 0 3px" };
const muted = { fontSize: "0.78rem", color: "var(--text-muted)" };

const Slot = ({ iso, end }) => {
  const { local, bangkok } = describeSlot(iso, end);
  return (
    <>
      {local}
      {bangkok && <span style={{ color: "var(--text-muted)" }}> · {bangkok}</span>}
    </>
  );
};

// A box that holds one part of the round: a number, a title and what belongs to it.
const Card = ({ step, title, hint, children }) => (
  <div className="detail-entry onsite-card">
    <div className="detail-entry-title">
      <span className="onsite-card-step">{step}</span> {title}
    </div>
    {hint && <p style={{ ...muted, margin: "2px 0 8px" }}>{hint}</p>}
    {children}
  </div>
);

// The stages of a round: the date and the plan (a draft the applicant cannot see), the submission to the applicant, the result.
function Stepper({ current }) {
  const steps = ["Date", "Plan", "Submitted", "Result"];
  return (
    <div className="onsite-steps">
      {steps.map((label, index) => (
        <span key={label} className={`onsite-step${index < current ? " done" : ""}${index === current ? " now" : ""}`}>
          {index < current ? "✓ " : `${index + 1}. `}
          {label}
        </span>
      ))}
    </div>
  );
}

const toggle = (list, key, on) => (on ? [...list, key] : list.filter(item => item !== key));

// The assessment plan: everything the appointment letter says about the visit itself. The same form is used before the
// appointment exists (it is saved with the dates) and afterwards (it is saved on its own and the letter follows it).
function PlanForm({ plan, setPlan, assessorList, perDay, showDuration }) {
  const set = changes => setPlan(current => ({ ...current, ...changes }));
  return (
    <>
      {showDuration && (
        <>
          <span style={{ ...LABEL, marginTop: 0 }}>{perDay ? "Hours per day" : "Duration (hours)"}</span>
          <input
            type="number"
            min="1"
            max="24"
            step="0.5"
            className="notes-area"
            style={{ minHeight: 0, height: 36, width: 110 }}
            value={plan.duration}
            onChange={event => set({ duration: event.target.value })}
          />
        </>
      )}

      <span style={showDuration ? LABEL : { ...LABEL, marginTop: 0 }}>Assessment type</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: "2px 12px" }}>
        {ASSESSMENT_TYPES.map(item => (
          <label key={item.key} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.82rem" }}>
            <input type="checkbox" checked={plan.types.includes(item.key)} onChange={event => set({ types: toggle(plan.types, item.key, event.target.checked) })} />
            <span>{item.label}</span>
          </label>
        ))}
      </div>

      <span style={LABEL}>Assessment criteria and reference documents</span>
      {CRITERIA.map(item => (
        <label key={item.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.82rem", margin: "3px 0" }}>
          <input type="checkbox" checked={plan.criteria.includes(item.key)} onChange={event => set({ criteria: toggle(plan.criteria, item.key, event.target.checked) })} />
          <span>{item.label}</span>
        </label>
      ))}

      <span style={LABEL}>Assessors</span>
      {assessorList.length === 0 && (
        <p style={{ ...muted, margin: "0 0 6px" }}>
          No assessors in the list yet. Add them under <b>Assessors</b> in the menu, or type names below.
        </p>
      )}
      {assessorList.map(assessor => {
        const line = assessorLine(assessor);
        return (
          <label key={assessor.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.82rem", margin: "3px 0" }}>
            <input type="checkbox" checked={plan.picked.includes(line)} onChange={event => set({ picked: toggle(plan.picked, line, event.target.checked) })} />
            <span>{line}</span>
          </label>
        );
      })}
      <textarea
        className="notes-area"
        style={{ minHeight: 48, margin: "6px 0 0" }}
        value={plan.extra}
        placeholder="Other assessors, one name per line (optional)"
        onChange={event => set({ extra: event.target.value })}
      />

      <span style={LABEL}>Place</span>
      <input className="notes-area" style={{ minHeight: 0, height: 36 }} value={plan.location} placeholder="Address of the assessment" onChange={event => set({ location: event.target.value })} />

      <span style={LABEL}>Note to the applicant</span>
      <textarea
        className="notes-area"
        style={{ minHeight: 56 }}
        value={plan.note}
        placeholder="What to prepare, who will attend…"
        onChange={event => set({ note: event.target.value })}
      />
    </>
  );
}

const emptyPlan = address => ({ types: DEFAULT_ASSESSMENT_TYPES, criteria: DEFAULT_CRITERIA, picked: [], extra: "", location: address || "", duration: 4, note: "" });

// The plan as it is saved in an appointment.
const planValues = plan => ({
  location: plan.location,
  note: plan.note,
  durationHours: Number(plan.duration) || 4,
  criteria: plan.criteria,
  assessmentTypes: plan.types,
  assessors: composeAssessors(plan.picked, plan.extra),
});

// What the appointment letter needs before an applicant may see it. Nothing the letter prints should read "To be confirmed".
const planMissing = (plan, hasSignature) => {
  const missing = [];
  if (!plan.types.length) missing.push("Assessment type");
  if (!plan.criteria.length) missing.push("Assessment criteria and reference documents");
  if (!plan.picked.length && !plan.extra.trim()) missing.push("Assessor names");
  if (!plan.location.trim()) missing.push("Place");
  if (!hasSignature) missing.push("A signatory for appointment letters (Signatories page)");
  return missing;
};

// A short checklist under the plan: what is still missing before the appointment can go to the applicant.
function ReadyList({ missing }) {
  return (
    <div
      style={{
        marginTop: 12,
        padding: "8px 12px",
        borderRadius: 8,
        border: `1px solid ${missing.length ? "#fdba74" : "#86efac"}`,
        background: missing.length ? "#fff7ed" : "#f0fdf4",
        fontSize: "0.82rem",
        color: missing.length ? "#7c2d12" : "#166534",
      }}
    >
      {missing.length ? (
        <>
          <b>The letter is not complete yet.</b> Still missing:
          <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
            {missing.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      ) : (
        <b>✅ The letter is complete.</b>
      )}
    </div>
  );
}

const sameList = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());

export default function AdminOnsite({ app }) {
  const [state, setState] = useState({ loading: true, appointments: [], unavailable: false });
  const [assessorList, setAssessorList] = useState([]);
  const [plan, setPlan] = useState(() => emptyPlan(app.address));
  // one date, or one period of several days (from the first day to the last), and the time each day starts
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [multiDay, setMultiDay] = useState(false);
  const [round, setRound] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showLetter, setShowLetter] = useState(false);
  // null while it is being checked; a signature that could not be loaded counts as missing
  const [hasSignature, setHasSignature] = useState(null);
  const [canDraft, setCanDraft] = useState(null);

  const load = useCallback(async () => {
    const { appointments, unavailable } = await fetchAppointments(app.id);
    setState({ loading: false, appointments, unavailable });
  }, [app.id]);

  useEffect(() => {
    load();
    listAssessors({ activeOnly: true }).then(({ assessors }) => setAssessorList(assessors));
    fetchDefaultSignature("appointment").then(({ signature }) => setHasSignature(Boolean(signature?.image)));
    draftsSupported().then(setCanDraft);
  }, [load]);

  const { appointments, loading, unavailable } = state;
  const open = openAppointment(appointments);
  const past = appointments.filter(item => item !== open);
  const atOnsiteStage = app.status === "onsite" || app.status === "onsite_failed";
  const nextRound = Math.max(0, ...appointments.map(item => item.round)) + 1;
  // the rounds are 1 to 3; each can be used once (a cancelled round can be used again)
  const usedRounds = roundsUsedBy(appointments);
  const free = freeRounds(usedRounds);
  const noRoundLeft = !loading && !open && !free.length;
  const chosenRound = round ? Number(round) : free.includes(nextRound) ? nextRound : free[0];

  // The form follows the appointment: what is saved in it is what the form shows.
  useEffect(() => {
    if (!open) return;
    const { picked, extra } = splitAssessors(open.assessor_names, assessorList);
    setPlan({
      types: open.assessment_types ?? DEFAULT_ASSESSMENT_TYPES,
      criteria: open.criteria ?? DEFAULT_CRITERIA,
      picked,
      extra,
      location: open.location || app.address || "",
      duration: Number(open.duration_hours) || 4,
      note: open.admin_note || "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, open?.updated_at, assessorList.length]);

  const missing = useMemo(() => planMissing(plan, hasSignature !== false), [plan, hasSignature]);

  const planChanged = useMemo(() => {
    if (!open) return false;
    const now = planValues(plan);
    return (
      now.location !== (open.location || app.address || "") ||
      now.note !== (open.admin_note || "") ||
      now.durationHours !== (Number(open.duration_hours) || 4) ||
      !sameList(now.criteria, open.criteria ?? DEFAULT_CRITERIA) ||
      !sameList(now.assessmentTypes, open.assessment_types ?? DEFAULT_ASSESSMENT_TYPES) ||
      now.assessors !== (open.assessor_names ?? "")
    );
  }, [plan, open, app.address]);

  // A fixed date is a draft until it is sent; once sent, the applicant sees it, so a change has to be sent again.
  const draft = Boolean(open) && open.sent_at === null;

  async function savePlan() {
    if (!draft) return;
    setBusy(true);
    const ok = await updateAppointmentPlan(open.id, planValues(plan));
    setMessage(ok ? "" : "Could not save the plan.");
    if (ok) await Swal.fire({ icon: "success", title: "Plan saved", text: draft ? "Not sent yet: the applicant does not see it." : undefined, timer: 1600, showConfirmButton: false });
    await load();
    setBusy(false);
  }

  // What the applicant is about to receive, shown before anything is submitted.
  const visitSummary = dateText => {
    const names = composeAssessors(plan.picked, plan.extra).split(String.fromCharCode(10)).filter(Boolean);
    const list = items => items.map(item => escapeText(item)).join(", ") || "-";
    return `<div style="text-align:left;font-size:0.88rem;margin:8px 0 0">
      <div><b>Date:</b> ${escapeText(dateText)}</div>
      <div><b>Place:</b> ${escapeText(plan.location)}</div>
      <div><b>Type:</b> ${list(ASSESSMENT_TYPES.filter(item => plan.types.includes(item.key)).map(item => item.label))}</div>
      <div><b>Assessors:</b> ${list(names)}</div>
      <div><b>Criteria and reference documents:</b> ${plan.criteria.length} selected</div>
    </div>`;
  };

  // Saves the plan (if it was changed) and submits the appointment and its letter to the applicant.
  async function submitToApplicant() {
    if (missing.length) return setMessage(`The letter is not complete. Missing: ${missing.join(", ")}.`);
    const resubmit = !draft;
    const reminder = await signatureReminder("appointment");
    const answer = await Swal.fire({
      icon: "question",
      title: resubmit ? "Submit the changes to the applicant?" : "Submit to the applicant?",
      html: `The applicant will see ${resubmit ? "the changes" : "the date"} on their dashboard and can download the appointment letter. No email is sent.${visitSummary(
        describeSlot(open.scheduled_at, open.scheduled_end_date).local,
      )}${reminder}`,
      showCancelButton: true,
      confirmButtonText: "Submit",
      confirmButtonColor: "#0e7490",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const sent = await sendAppointment(open.id, planChanged ? planValues(plan) : null);
    setMessage(sent ? "" : "Could not submit the appointment.");
    if (sent) await Swal.fire({ icon: "success", title: "Submitted to the applicant", text: "They can now see the date and download the letter.", timer: 2200, showConfirmButton: false });
    await load();
    setBusy(false);
  }

  // submit = false saves a draft that only the administrator sees; submit = true also sends it to the applicant.
  async function arrange(submit) {
    setMessage("");
    if (submit && missing.length) return setMessage(`Complete the assessment plan first. Missing: ${missing.join(", ")}.`);
    const last = multiDay ? to : "";
    if (!from) return setMessage(multiDay ? "Choose the first day." : "Choose the date.");
    if (multiDay && !to) return setMessage("Choose the last day.");
    if (!startTime) return setMessage("Choose the start time of each day.");
    if (new Date(`${from}T${startTime}`) <= new Date()) return setMessage("The date must be in the future.");
    if (last && last < from) return setMessage("The last day cannot be before the first day.");

    const dateText = describeSlot(new Date(`${from}T${startTime}`).toISOString(), last).local;
    const answer = submit
      ? await Swal.fire({
          icon: "question",
          title: "Submit to the applicant?",
          html: `The applicant will see the confirmed date on their dashboard and can download the appointment letter. No email is sent.${visitSummary(dateText)}`,
          showCancelButton: true,
          confirmButtonText: "Submit",
          confirmButtonColor: "#0e7490",
        })
      : await Swal.fire({
          icon: "question",
          title: "Save as a draft?",
          html: "The date and the plan are saved. The applicant sees nothing until you submit.",
          showCancelButton: true,
          confirmButtonText: "Save draft",
          confirmButtonColor: "#0e7490",
        });
    if (!answer.isConfirmed) return;

    setBusy(true);
    const { appointment, message: failure } = await createAppointment(app.id, {
      dates: [`${from}T${startTime}`],
      ends: [last],
      fixed: true,
      send: submit,
      round: chosenRound,
      ...planValues(plan),
    });
    if (appointment) {
      setFrom("");
      setTo("");
      setMultiDay(false);
      setRound("");
      await load();
      if (submit) await Swal.fire({ icon: "success", title: "Submitted to the applicant", text: "They can now see the date and download the letter.", timer: 2200, showConfirmButton: false });
    } else {
      setMessage(failure || "Could not create the appointment.");
    }
    setBusy(false);
  }

  async function confirmDate(iso) {
    if (missing.length) return setMessage(`Complete the assessment plan before confirming the date. Missing: ${missing.join(", ")}.`);
    const { local } = describeSlot(iso, endDateOf(open, iso));
    const reminder = await signatureReminder("appointment");
    const answer = await Swal.fire({
      icon: "question",
      title: "Confirm this date?",
      html: `${local}<br><small>The applicant sees the date as confirmed on their dashboard. The details of the plan below are saved with it and printed in the appointment letter.</small>${reminder}`,
      showCancelButton: true,
      confirmButtonText: "Confirm date",
      confirmButtonColor: "#0e7490",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await confirmRequestedDate(open, iso, planValues(plan));
    setMessage(ok ? "" : "Could not confirm the date.");
    await load();
    setBusy(false);
  }

  async function chooseAgain() {
    const answer = await Swal.fire({
      icon: "warning",
      title: "Ask the applicant to choose again?",
      input: "textarea",
      inputLabel: "Why do these dates not work?",
      inputValidator: value => (value.trim() ? undefined : "A reason is required."),
      showCancelButton: true,
      confirmButtonText: "Ask again",
      confirmButtonColor: "#d97706",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await askToChooseAgain(open, answer.value);
    setMessage(ok ? "" : "Could not send the request.");
    await load();
    setBusy(false);
  }

  async function cancel() {
    const answer = await Swal.fire({
      icon: "warning",
      title: "Cancel this appointment?",
      text: draft
        ? "The draft is discarded. The applicant never saw it."
        : "The applicant has already seen this appointment and will see that it was cancelled. No email is sent, so please tell them yourself.",
      showCancelButton: true,
      confirmButtonText: "Cancel appointment",
      confirmButtonColor: "#c0392b",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await cancelAppointment(open.id);
    if (!ok) setMessage("Could not cancel the appointment.");
    await load();
    setBusy(false);
  }

  if (unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The appointments table is not set up yet. Run supabase-schema.sql first.</p>;
  }

  const confirmed = open?.status === "confirmed";
  // no appointment yet: choosing the dates; dates arranged: waiting for the confirmation; confirmed: the letter is ready, the result is next
  const currentStep = !open ? 0 : draft ? 1 : confirmed ? 3 : 1;
  const roundNumber = open ? open.round : chosenRound;

  return (
    <>
      <div className="modal-section-title">On-site assessment</div>

      {loading && <p style={{ fontSize: "0.85rem" }}>Loading…</p>}

      {!loading && !atOnsiteStage && !open && (
        <p style={{ fontSize: "0.85rem" }}>
          Appointments are available once the documents have passed with the on-site assessment pending (use <b>Docs passed · onsite pending</b> on the
          application).
        </p>
      )}

      {atOnsiteStage && noRoundLeft && (
        <p role="status" style={{ fontSize: "0.88rem" }}>
          <b>{ROUNDS_USED_UP}</b> No further visit can be arranged.
          {app.status === "onsite_failed" && " Use Reject under Decision to close the application."}
        </p>
      )}

      {!loading && (open || (atOnsiteStage && !noRoundLeft)) && (
        <>
          <div className="onsite-head">
            <div>
              <div className="onsite-round">Round {roundNumber}</div>
              <div style={muted}>{open ? (draft ? "Draft: the applicant cannot see it yet" : APPOINTMENT_LABEL[open.status]) : "No appointment yet"}</div>
            </div>
            <Stepper current={currentStep} />
          </div>

          <Card
            step={1}
            title={open ? "Date" : "Date of the visit"}
            hint={open ? undefined : "Set the date and the plan, then save a draft or submit. The applicant sees nothing until you submit."}
          >
            {open ? (
              <>
                {confirmed ? (
                  <p style={{ margin: "4px 0", fontSize: "0.95rem" }}>
                    📅 <b><Slot iso={open.scheduled_at} end={open.scheduled_end_date} /></b> · {open.duration_hours} h{open.scheduled_end_date ? " per day" : ""}
                  </p>
                ) : open.status === "requested" ? (
                  <>
                    <p style={{ margin: "4px 0", fontSize: "0.85rem" }}>The applicant chose these dates. Check the plan below, then confirm one:</p>
                    {open.options.map(iso => (
                      <div key={iso} style={{ display: "flex", gap: 10, alignItems: "center", margin: "4px 0", fontSize: "0.88rem" }}>
                        <span><Slot iso={iso} end={endDateOf(open, iso)} /></span>
                        <button className="topbar-btn primary" onClick={() => confirmDate(iso)} disabled={busy}>
                          ✔ Confirm
                        </button>
                      </div>
                    ))}
                  </>
                ) : (
                  <ul style={{ margin: "4px 0 6px 18px", fontSize: "0.88rem" }}>
                    {open.options.map(iso => (
                      <li key={iso}><Slot iso={iso} end={endDateOf(open, iso)} /></li>
                    ))}
                  </ul>
                )}
                {open.applicant_note && <p style={{ margin: "6px 0 2px", fontSize: "0.85rem", color: "#92400e" }}>Applicant’s message: “{open.applicant_note}”</p>}
                <span style={muted}>
                  Started {when(open.created_at)}
                  {open.responded_at ? ` · answered ${when(open.responded_at)}` : ""}
                </span>
                <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {open.status === "requested" && (
                    <button className="topbar-btn ghost" onClick={chooseAgain} disabled={busy}>
                      ↩ Ask the applicant to choose again
                    </button>
                  )}
                  <button className="topbar-btn ghost" onClick={cancel} disabled={busy}>
                    ✖ Cancel and set another date
                  </button>
                </div>
              </>
            ) : (
              <>
                <span style={LABEL}>Assessment round</span>
                <select
                  className="notes-area"
                  style={{ minHeight: 0, height: 40, maxWidth: 230, paddingTop: 0, paddingBottom: 0 }}
                  value={String(chosenRound)}
                  onChange={event => setRound(event.target.value)}
                >
                  {ONSITE_ROUNDS.map(number => (
                    <option key={number} value={number} disabled={usedRounds.includes(number)}>
                      Round {number}
                      {usedRounds.includes(number) ? " (already used)" : ""}
                    </option>
                  ))}
                </select>

                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", margin: "10px 0 6px", fontSize: "0.85rem" }}>
                  <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="radio" name="onsite-days" checked={!multiDay} onChange={() => setMultiDay(false)} /> 1 day
                  </label>
                  <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="radio" name="onsite-days" checked={multiDay} onChange={() => setMultiDay(true)} /> Several days (from – to)
                  </label>
                </div>

                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", marginTop: 6 }}>
                  <div>
                    <span style={{ ...LABEL, margin: "0 0 3px" }}>{multiDay ? "From" : "Date"}</span>
                    <input
                      type="date"
                      className="notes-area"
                      style={{ minHeight: 0, height: 36, width: 170 }}
                      value={from}
                      onChange={event => {
                        const day = event.target.value;
                        setFrom(day);
                        // the last day can never come before the first day
                        if (to && to < day) setTo("");
                      }}
                    />
                  </div>
                  {multiDay && (
                    <div>
                      <span style={{ ...LABEL, margin: "0 0 3px" }}>To</span>
                      <input
                        type="date"
                        className="notes-area"
                        style={{ minHeight: 0, height: 36, width: 170 }}
                        value={to}
                        min={from || undefined}
                        disabled={!from}
                        onChange={event => setTo(event.target.value)}
                      />
                    </div>
                  )}
                  <div>
                    <span style={{ ...LABEL, margin: "0 0 3px" }}>Start time{multiDay ? " each day" : ""}</span>
                    <input type="time" className="notes-area" style={{ minHeight: 0, height: 36, width: 130 }} value={startTime} onChange={event => setStartTime(event.target.value)} />
                  </div>
                  <div>
                    <span style={{ ...LABEL, margin: "0 0 3px" }}>{multiDay ? "Hours per day" : "Duration (hours)"}</span>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      step="0.5"
                      className="notes-area"
                      style={{ minHeight: 0, height: 36, width: 110 }}
                      value={plan.duration}
                      onChange={event => setPlan(current => ({ ...current, duration: event.target.value }))}
                    />
                  </div>
                </div>
                <p style={{ ...muted, margin: "6px 0 0" }}>Times are in your own time zone; the applicant sees them in theirs, with Bangkok time next to it.</p>
              </>
            )}
          </Card>

          {(
            <Card
              step={2}
              title="Assessment plan"
              hint={
                open
                  ? "What the appointment letter says about the visit. After a letter is sent, use Submit changes to publish edits."
                  : "What the appointment letter will say about the visit. It is saved together with the date."
              }
            >
              <PlanForm plan={plan} setPlan={setPlan} assessorList={assessorList} perDay={open ? Boolean(open.scheduled_end_date) : multiDay} showDuration={Boolean(open)} />
              {canDraft === false && !open && (
                <p style={{ margin: "10px 0 0", padding: "8px 12px", borderRadius: 8, background: "#fef2f2", border: "1px solid #fca5a5", color: "#991b1b", fontSize: "0.82rem" }}>
                  <b>Drafts are not available yet.</b> The database has no <code>sent_at</code> column, so anything saved now would be visible to the applicant at once. Run the latest
                  supabase-schema.sql in the Supabase SQL Editor; until then only <b>Submit to applicant</b> works.
                </p>
              )}
              <ReadyList missing={missing} />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                {open ? (draft && (
                  <button className="topbar-btn primary" onClick={savePlan} disabled={busy || !planChanged}>
                    💾 {"Save draft"}
                  </button>
                )) : (
                  <>
                    <button className="topbar-btn ghost" onClick={() => arrange(false)} disabled={busy || canDraft === false} title={canDraft === false ? "Run the latest supabase-schema.sql first" : undefined}>
                      💾 Save draft
                    </button>
                    <button className="topbar-btn primary" onClick={() => arrange(true)} disabled={busy || missing.length > 0} title={missing.length ? "Complete the plan first" : undefined}>
                      📨 Submit to applicant
                    </button>
                  </>
                )}
              </div>
            </Card>
          )}

          {confirmed && (
            <Card
              step={3}
              title="Appointment letter"
              hint={draft ? "A draft. Check the letter, then submit it: the applicant sees nothing until you do." : "Submitted to the applicant. It follows the plan above."}
            >
              {!draft && open.sent_at && (
                <p style={{ margin: "0 0 8px", fontSize: "0.85rem", color: "#166534" }}>✅ Submitted to the applicant on {when(open.sent_at)}</p>
              )}
              {!draft && planChanged && (
                <p style={{ margin: "0 0 8px", fontSize: "0.82rem", color: "#92400e" }}>
                  You changed the plan after sending. The applicant sees the changes only when you submit them.
                </p>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="topbar-btn ghost" onClick={() => setShowLetter(current => !current)}>
                  {showLetter ? "🙈 Hide preview" : "👁 Preview letter"}
                </button>
                <button className="topbar-btn ghost" onClick={() => downloadAppointmentLetter(open, { code: app.ref, organisation: app.org })}>
                  ⬇️ Download PDF
                </button>
                {(draft || planChanged) && (
                  <button className="topbar-btn primary" onClick={submitToApplicant} disabled={busy || missing.length > 0} title={missing.length ? "Complete the plan first" : undefined}>
                    {draft ? "📨 Submit to applicant" : "📨 Submit changes"}
                  </button>
                )}
              </div>
              {showLetter && (
                <iframe
                  title="Appointment letter"
                  srcDoc={appointmentHtml(open, { application: { code: app.ref, organisation: app.org } })}
                  style={{ width: "100%", height: 640, marginTop: 10, border: "1px solid #cbd5d1", borderRadius: 8, background: "#e9ebea" }}
                />
              )}
              <p style={{ ...muted, margin: "8px 0 0" }}>
                When the visit is done, record the result with <b>Approve</b> or <b>Not passed</b> at the bottom of this page. A failed visit is done again as a new round.
              </p>
            </Card>
          )}
        </>
      )}

      {past.length > 0 && (
        <>
          <div className="modal-section-title" style={{ marginTop: 18 }}>
            Earlier rounds
          </div>
          {past.map(item => (
            <div key={item.id} className="detail-entry">
              <div className="detail-entry-title">
                Round {item.round} · {APPOINTMENT_LABEL[item.status]}
                {item.result ? ` · ${RESULT_LABEL[item.result]}` : ""}
              </div>
              <span style={{ fontSize: "0.8rem" }}>
                {item.scheduled_at ? <Slot iso={item.scheduled_at} end={item.scheduled_end_date} /> : "No date was agreed"}
                {item.result_note ? ` — “${item.result_note}”` : ""}
              </span>
            </div>
          ))}
        </>
      )}

      {message && <p style={{ fontSize: "0.85rem", color: "#c0392b", marginTop: 10 }}>{message}</p>}
    </>
  );
}
