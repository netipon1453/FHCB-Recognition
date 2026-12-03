// หน้าที่ของไฟล์นี้ แสดงรายละเอียดการตรวจสถานที่ให้ผู้สมัคร
import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";
import Page from "../../components/Page";
import { supabase } from "../../lib/supabase";
import { appointmentHtml, downloadAppointmentLetter } from "../../lib/appointmentDocument";
import {
  answerAppointment,
  APPOINTMENT_LABEL,
  describeSlot,
  endDateOf,
  downloadCalendarFile,
  earliestPickDate,
  fetchMyAppointments,
  isWorkingDay,
  latestPickDate,
  MAX_PICKS,
  MIN_LEAD_DAYS,
  openAppointment,
  requestDates,
  slotToIso,
} from "../../lib/onsite";
import { freeRounds, roundsUsedBy } from "../../lib/reviewStages";
import "./Onsite.css";

function Slot({ iso, end }) {
  const { local, bangkok } = describeSlot(iso, end);
  return (
    <>
      <strong>{local}</strong>
      {bangkok && <span className="onsite-muted"> · {bangkok}</span>}
    </>
  );
}

const emptyPicks = () => Array.from({ length: MAX_PICKS }, () => ({ date: "", part: "morning" }));

function DatePicker({ busy, onSend }) {
  const [picks, setPicks] = useState(emptyPicks);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const change = (index, changes) => setPicks(current => current.map((pick, i) => (i === index ? { ...pick, ...changes } : pick)));

  function send() {
    const chosen = picks.filter(pick => pick.date);
    if (!chosen.length) return setError("Choose at least one date.");
    if (chosen.some(pick => !isWorkingDay(pick.date))) return setError("Please choose working days (Monday to Friday).");
    if (chosen.some(pick => pick.date < earliestPickDate() || pick.date > latestPickDate())) {
      return setError(`Choose dates between ${MIN_LEAD_DAYS} and 90 days from today.`);
    }
    const slots = [...new Set(chosen.map(pick => slotToIso(pick.date, pick.part)))];
    setError("");
    onSend(slots, note);
  }

  return (
    <>
      <div className="onsite-intro">
        <h2>Choose your preferred dates</h2>
        <p>Select up to {MAX_PICKS} options. CICOT will review your choices and confirm one date.</p>
        <div className="onsite-guidance">Monday–Friday <span>·</span> At least {MIN_LEAD_DAYS} days from today <span>·</span> Bangkok time</div>
      </div>
      <div className="onsite-options onsite-date-options">
        {picks.map((pick, index) => (
          <div key={index} className="onsite-pick">
            <div className="onsite-pick-heading"><span className="onsite-number">{index + 1}</span><strong>Option {index + 1}</strong></div>
            <div className="onsite-fields">
            <label><span>Date</span>
            <input
              type="date"
              aria-label={`Date option ${index + 1}`}
              min={earliestPickDate()}
              max={latestPickDate()}
              value={pick.date}
              onChange={event => change(index, { date: event.target.value })}
            />
            </label>
            <label><span>Time</span>
            <select aria-label={`Time of day ${index + 1}`} value={pick.part} onChange={event => change(index, { part: event.target.value })}>
              <option value="morning">Morning · 09:00</option>
              <option value="afternoon">Afternoon · 13:00</option>
            </select>
            </label>
            </div>
            {pick.date && (
              <span className="onsite-muted">
                <Slot iso={slotToIso(pick.date, pick.part)} />
              </span>
            )}
          </div>
        ))}
      </div>
      <label className="onsite-label" htmlFor="onsite-pick-note">
        Anything the assessors should know (optional)
      </label>
      <textarea id="onsite-pick-note" className="onsite-textarea" placeholder="Add any details that may help us prepare for your assessment." value={note} onChange={event => setNote(event.target.value)} />
      {error && <p className="onsite-error" role="alert">{error}</p>}
      <button type="button" className="onsite-button" onClick={send} disabled={busy}>
        Send my dates
      </button>
    </>
  );
}

export default function OnsiteView() {
  const { applicationId } = useParams();
  const [searchParams] = useSearchParams();
  const [state, setState] = useState({ loading: true, application: null, appointments: [] });
  const [choice, setChoice] = useState("");
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const [{ data: application }, appointments] = await Promise.all([
      supabase.from("fhcb_applications").select("id, application_code, status, form1, review_note").eq("id", applicationId).maybeSingle(),
      fetchMyAppointments(),
    ]);
    setState({
      loading: false,
      application,
      appointments: appointments.filter(item => item.application_id === applicationId),
    });
  }, [applicationId]);

  useEffect(() => {
    load();
  }, [load]);

  const { loading, application, appointments } = state;
  const open = openAppointment(appointments);
  const past = appointments.filter(item => item !== open);
  const noRoundLeft = !open && !freeRounds(roundsUsedBy(appointments)).length;
  const organisation = application?.form1?.company_name;
  const letterInfo = { code: application?.application_code, organisation };

  async function confirm() {
    const picked = describeSlot(choice, endDateOf(open, choice));
    const answer = await Swal.fire({
      icon: "question",
      title: "Confirm this date?",
      html: `${picked.local}${picked.bangkok ? `<br>${picked.bangkok}` : ""}`,
      showCancelButton: true,
      confirmButtonText: "Confirm date",
      confirmButtonColor: "#0b6b3a",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const failure = await answerAppointment(open.id, { choice });
    setMessage(failure ? "Could not confirm the date. Please try again." : "");
    if (!failure) {
      setChoice("");
      await load();
    }
    setBusy(false);
  }

  async function sendDates(slots, text) {
    setBusy(true);
    const failure = await requestDates(applicationId, slots, text);
    setMessage(failure || "");
    if (!failure) await load();
    setBusy(false);
  }

  async function askForOtherDates() {
    if (!note.trim()) {
      setMessage("Please say which dates would suit you.");
      return;
    }
    setBusy(true);
    const failure = await answerAppointment(open.id, { note });
    setMessage(failure ? "Could not send your request. Please try again." : "");
    if (!failure) {
      setAsking(false);
      setNote("");
      await load();
    }
    setBusy(false);
  }

  if (searchParams.get("letter") === "1" && application && open?.status === "confirmed") {
    return (
      <Page name="onsite">
        <main className="onsite-wrap">
          <div className="onsite-actions onsite-row">
            <Link to="/dashboard">&larr; Back to dashboard</Link>
            <Link to={`/onsite/${applicationId}`}>On-site details</Link>
            <button type="button" className="onsite-button" onClick={() => downloadAppointmentLetter(open, letterInfo)}>
              Download letter (PDF)
            </button>
          </div>
          <iframe className="onsite-letter-frame" title="On-site appointment letter" srcDoc={appointmentHtml(open, { application: letterInfo })} />
        </main>
      </Page>
    );
  }

  return (
    <Page name="onsite">
      <main className="onsite-wrap">
        <div className="onsite-actions">
          <Link to="/dashboard">&larr; Back to dashboard</Link>
        </div>

        <section className="onsite-card">
          <h1>On-site assessment</h1>
          {application && (
            <p className="onsite-muted">
              Application {application.application_code}
              {organisation ? ` · ${organisation}` : ""}
            </p>
          )}

          {application?.status === "onsite_failed" && (
            <div role="status">
              <p><strong>The last on-site assessment was not passed.</strong>{!noRoundLeft && " Please fix the points raised before the next inspection."}</p>
              {application.review_note && <p className="onsite-note">{application.review_note}</p>}
            </div>
          )}
          {application?.status === "onsite_pending" && application.review_note && <p className="onsite-note">{application.review_note}</p>}

          {loading ? (
            <p>Loading...</p>
          ) : !application ? (
            <p>This application was not found.</p>
          ) : noRoundLeft && ["onsite_pending", "onsite_failed"].includes(application.status) ? (
            <p>All three on-site assessment rounds have been used. CICOT will inform you of its decision.</p>
          ) : !open ? (
            application.status === "onsite_pending" || application.status === "onsite_failed" ? (
              <>
                <p>CICOT will set the date of the on-site assessment and send you the appointment letter.</p>
                <p className="onsite-muted">
                  You will see the date here as soon as it is confirmed.
                  {application.status === "onsite_pending" && " There is nothing you need to do now."}
                </p>
              </>
            ) : (
              <p>There is no on-site assessment to arrange for this application.</p>
            )
          ) : open.status === "repick_needed" ? (
            <>
              <p>Please choose new dates for the on-site assessment.</p>
              {open.admin_note && <p className="onsite-note">{open.admin_note}</p>}
              <DatePicker busy={busy} onSend={sendDates} />
            </>
          ) : open.status === "requested" ? (
            <>
              <p>We received your dates. CICOT will confirm one of them and you will see it here.</p>
              <ul className="onsite-list">
                {open.options.map(iso => (
                  <li key={iso}>
                    <Slot iso={iso} end={endDateOf(open, iso)} />
                  </li>
                ))}
              </ul>
            </>
          ) : open.status === "confirmed" ? (
            <>
              <div className="onsite-confirmed">
                <div className="onsite-label">Your assessment is booked</div>
                <div className="onsite-when">
                  <Slot iso={open.scheduled_at} end={open.scheduled_end_date} />
                </div>
                <div className="onsite-muted">Expected duration: {open.duration_hours} hours{open.scheduled_end_date ? " per day" : ""}</div>
              </div>
              {open.location && <p>📍 {open.location}</p>}
              {open.admin_note && <p className="onsite-note">{open.admin_note}</p>}
              <div className="onsite-row">
                <Link className="onsite-button" to={`/onsite/${applicationId}?letter=1`}>
                  View appointment letter
                </Link>
                <button type="button" className="onsite-link" onClick={() => downloadAppointmentLetter(open, letterInfo)}>
                  Download letter (PDF)
                </button>
                <button type="button" className="onsite-link" onClick={() => downloadCalendarFile(open, organisation)}>
                  Add to my calendar
                </button>
              </div>
              <p className="onsite-muted">
                If you can no longer make this date, contact the CICOT secretariat and the assessor will arrange a new one.
              </p>
            </>
          ) : open.status === "change_requested" ? (
            <>
              <p>We received your request for other dates. The assessor will offer new dates and you will see them here.</p>
              <p className="onsite-note">Your message: “{open.applicant_note}”</p>
            </>
          ) : (
            <>
              <p>Please choose the date that suits you for the on-site assessment.</p>
              {open.location && <p>📍 {open.location}</p>}
              {open.admin_note && <p className="onsite-note">{open.admin_note}</p>}

              {!asking && (
                <>
                  <div className="onsite-options">
                    {open.options.map(iso => (
                      <label key={iso} className={`onsite-option${choice === iso ? " selected" : ""}`}>
                        <input type="radio" name="slot" checked={choice === iso} onChange={() => setChoice(iso)} />
                        <span>
                          <Slot iso={iso} end={endDateOf(open, iso)} />
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="onsite-row">
                    <button type="button" className="onsite-button" onClick={confirm} disabled={!choice || busy}>
                      Confirm this date
                    </button>
                    <button type="button" className="onsite-link" onClick={() => setAsking(true)} disabled={busy}>
                      None of these dates suit me
                    </button>
                  </div>
                </>
              )}

              {asking && (
                <>
                  <label className="onsite-label" htmlFor="onsite-note">
                    Which dates would suit you?
                  </label>
                  <textarea
                    id="onsite-note"
                    className="onsite-textarea"
                    value={note}
                    placeholder="For example: any weekday in the second half of the month, not during Ramadan…"
                    onChange={event => setNote(event.target.value)}
                  />
                  <div className="onsite-row">
                    <button type="button" className="onsite-button" onClick={askForOtherDates} disabled={busy}>
                      Send request
                    </button>
                    <button type="button" className="onsite-link" onClick={() => setAsking(false)} disabled={busy}>
                      Back to the offered dates
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {message && <p className="onsite-error">{message}</p>}
        </section>

        {past.length > 0 && (
          <section className="onsite-card">
            <h2>Earlier rounds</h2>
            {past.map(item => (
              <div key={item.id} className="onsite-past">
                <strong>Round {item.round}</strong> · {APPOINTMENT_LABEL[item.status]}
                {item.result ? (item.result === "pass" ? " · passed" : " · not passed") : ""}
                {item.scheduled_at && (
                  <div className="onsite-muted">
                    <Slot iso={item.scheduled_at} end={item.scheduled_end_date} />
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
      </main>
    </Page>
  );
}
