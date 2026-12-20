// หน้าที่ของไฟล์นี้ แสดงความคืบหน้าการตรวจ รายการไฟล์ และผลที่ใช้ประกอบการพิจารณา
import { useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import { controlAiReview, fetchLatestAiReview } from "../../lib/adminApi";
import { followCheck } from "../../lib/aiFindings";
import { aiProgress, timeLeftText } from "../../lib/aiProgress";
import { fetchReports, FORM_TITLES } from "../../lib/reports";

const OVERALL = {
  complete: { label: "Complete", badge: "badge-approved" },
  needs_attention: { label: "Needs attention", badge: "badge-pending" },
  incomplete: { label: "Incomplete", badge: "badge-rejected" },
};

const VERDICT = {
  problem: { icon: "❌", rank: 0 },
  attention: { icon: "⚠️", rank: 1 },
  ok: { icon: "✅", rank: 2 },
};

const time = value => (value ? new Date(value).toLocaleString("en-GB") : "");

const ago = value => {
  // the review function stores the time of a file as milliseconds, other times arrive as ISO text: new Date takes both
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
};

// The state of the check at a glance, with the buttons that fit it. The check itself runs in the background; these buttons only
// start it, or take it up again when nothing is working on it.
// แยกสถานะที่เก็บในฐานข้อมูลออกจากคำขอที่หน้าเว็บกำลังรอ เพื่อแสดงปุ่มพัก ทำต่อ หรือหยุดให้ตรงกับงานปัจจุบัน
function ControlBar({ review, fileCount, workerActive, canRun, checking, batchRunning, onRun, appId, onChanged }) {
  const [controlling, setControlling] = useState(false);
  const [problem, setProblem] = useState("");
  const { total, checked, remaining, msLeft, formsRead, readingForms } = aiProgress(review, fileCount);
  const running = review?.status === "running" || review?.status === "queued";
  const finished = review?.status === "done";
  const failed = review?.status === "failed";
  const paused = running && Boolean(review?.paused_at);
  // The page may still be waiting for the file that was being checked when Pause or Stop was pressed (a file cannot be cut in half),
  // but what the check IS is told by the database: a stopped or paused check says so at once.
  const inFlight = checking || batchRunning;
  const busy = inFlight && !paused && !failed && !finished;
  const last = [...(review?.result?.documents ?? [])].reverse().find(doc => doc.at);

  let label = "Not checked yet";
  let tone = "idle";
  if (failed) {
    label = "Check stopped";
    tone = "failed";
  } else if (paused) {
    label = "Paused";
    tone = "waiting";
  } else if (busy || (running && workerActive)) {
    label = !readingForms ? "Checking documents" : formsRead >= 6 ? "Writing the report" : "Reading the form answers";
    tone = "busy";
  } else if (running) {
    label = "Waiting to continue";
    tone = "waiting";
  } else if (finished) {
    label = "Check finished";
    tone = "done";
  }

  async function start() {
    if (finished) {
      const answer = await Swal.fire({
        icon: "question",
        title: "Check this application again?",
        text: "Every file and every form is read again, so it takes as long as the first check. A new report draft is made; the earlier ones are kept.",
        showCancelButton: true,
        confirmButtonText: "Check again",
        confirmButtonColor: "#0b6b3a",
      });
      if (!answer.isConfirmed) return;
    }
    // a finished check is repeated only on this confirmation; "Start again" after a repeat that failed asks the same way
    onRun(finished || failed ? review.id : undefined);
  }

  const buttonText = busy ? "Checking…" : paused ? "Resume" : running ? "Resume the check" : finished ? "Check again" : failed ? "Start again" : "Run AI check";

  async function control(action) {
    setControlling(true);
    setProblem("");
    const outcome = await controlAiReview(appId, action);
    if (!outcome.ok) setProblem(outcome.message);
    setControlling(false);
    onChanged?.();
    return outcome.ok;
  }
  async function pause() {
    await control("pause");
  }
  async function stop() {
    const answer = await Swal.fire({
      icon: "warning",
      title: "Stop this check?",
      text: "The check ends here. The files already checked keep their result and are reused the next time the check is run.",
      showCancelButton: true,
      confirmButtonText: "Stop the check",
      confirmButtonColor: "#b91c1c",
    });
    if (answer.isConfirmed) await control("stop");
  }
  async function resume() {
    if (await control("resume")) onRun();
  }

  return (
    <div className={`ai-control ${tone}`} role="status">
      <div className="ai-control-top">
        <div>
          <strong>{label}</strong>
          {running || busy ? (
            <span>
              {" "}
              · {checked} of {total || "?"} files checked
              {readingForms ? ` · ${formsRead} of 6 forms read` : total ? ` · ${remaining} remaining` : ""}
              {remaining > 0 && busy ? ` · ${timeLeftText(msLeft)}` : ""}
            </span>
          ) : null}
        </div>
        {canRun ? (
          <div className="ai-control-buttons">
            {running && !paused && (
              <button type="button" className="topbar-btn ghost" disabled={controlling} onClick={pause}>
                Pause
              </button>
            )}
            <button type="button" className="topbar-btn primary" disabled={controlling || inFlight || (running && workerActive && !paused)} onClick={paused ? resume : start}>
              {buttonText}
            </button>
            {running && (
              <button type="button" className="topbar-btn ghost ai-control-stop" disabled={controlling} onClick={stop}>
                Stop
              </button>
            )}
          </div>
        ) : (
          <span className="ai-control-note">The AI check runs only while the application is waiting for review or under review.</span>
        )}
      </div>
      {(running || busy) && total > 0 && (
        <div className="ai-control-bar" aria-label={`${checked} of ${total} files checked, ${remaining} remaining`}>
          <span style={{ width: `${Math.min(100, Math.round((checked / total) * 100))}%` }} />
        </div>
      )}
      <div className="ai-control-meta">
        {review?.started_at && <span>Started {time(review.started_at)}</span>}
        {last && (
          <span>
            Last file: {last.label} · {ago(last.at)}
          </span>
        )}
        {paused && <span>Paused {ago(review.paused_at)}. What was checked is kept. Press “Resume” to go on.</span>}
        {(paused || failed) && inFlight && <span>Finishing the files that were already being checked. This takes up to a minute.</span>}
        {running && !busy && !paused && !workerActive && <span>Nothing is working on it right now. Press “Resume the check”.</span>}
        {problem && <span className="ai-control-error">{problem}</span>}
        {failed && review?.error && <span className="ai-control-error">{review.error}</span>}
      </div>
    </div>
  );
}

const FILE_LABELS = {
  "application-logo": "Organisation logo",
  "registration-certificate": "Business registration certificate",
  "audit-report": "Internal audit report",
  "international-standards": "International standards accreditation",
  "other-country-recognition": "Recognition from other countries",
  "Attach-Halal-certificate-proof": "Halal certificate proof (certified company)",
  "abattoir-halal-certificate": "Halal certificate proof (abattoir)",
  "halal-regulation-file": "Standards / guidelines document",
  "certification-process": "Certification process and management system",
  "fhcb-processes": "FHCB halal processes",
  "fhcb-terms-conditions": "Terms & conditions",
  "sop-approval": "Approval procedure (SOP)",
  "logo-guidelines": "Halal certificate and logo guidelines",
  surveillance: "Surveillance procedure",
  "internal-audit-samples": "Internal audit documents",
  HalalApplicationFormClient: "Client application form",
  officialCertificate: "Official halal certificate",
  officialHalalLogo: "Official halal logo",
  statutoryDeclaration: "Statutory declaration",
  certificateRegistration: "Certificate registration",
  proofBilling: "Proof of billing",
  otherDocuments: "Organisation chart, statute or constitution",
  signature: "Authorised signature",
};
const PERSON_ROLES = {
  president: "President / Chairman",
  overallInCharge: "Halal Certification Overall In-Charge",
  shariahAdvisoryBoard: "Shariah Advisory Board",
  technicalAuditors: "Technical Auditor",
  halalAuditors: "Halal Auditor",
  shariahAuditors: "Shariah Auditor",
};
const PERSON_FILE_NAMES = {
  photo: "Photo",
  appointmentLetter: "Appointment letter",
  jobDescription: "Job description",
  educationCertificates: "Educational certificate",
  trainingCertificates: "Training certificate",
  tasCertificate: "TAS 8400-2025 certificate",
};
function fileLabel(field) {
  if (FILE_LABELS[field]) return FILE_LABELS[field];
  if (field.startsWith("proof-")) return "Halal certificate proof";
  const [section, , file] = field.split(".");
  if (file) return `${PERSON_ROLES[section] ?? section} — ${PERSON_FILE_NAMES[file] ?? file}`;
  return field;
}

// Every file of the application, in the order the check goes through them, with what has happened to each: waiting, being read now,
// or finished with its result. The files are in the same order as the check (form 1 to form 6), so the n-th result belongs to the n-th file.
function FileList({ app, review }) {
  const files = [1, 2, 3, 4, 5, 6].flatMap(no =>
    (app.data?.[`f${no}`]?.uploads || []).map(upload => ({ form: no, field: upload.field, name: upload.name })),
  );
  if (!files.length) return null;
  const results = review?.result?.documents ?? [];
  const running = review?.status === "running" || review?.status === "queued";
  const paused = running && Boolean(review?.paused_at);
  const stopped = review?.status === "failed";
  const workerActive = Date.parse(review?.lease_until ?? "") > Date.now();
  const counts = { ok: 0, attention: 0, problem: 0, failed: 0 };
  results.forEach(doc => {
    if (doc.failed || doc.readable === false) counts.failed++;
    else if (counts[doc.verdict] !== undefined) counts[doc.verdict]++;
  });

  return (
    <section className="ai-files">
      <div className="modal-section-title">
        All files in this check ({results.length} of {files.length})
      </div>
      <div className="ai-files-summary">
        <span>✅ {counts.ok} no issue</span>
        <span>⚠️ {counts.attention} to look at</span>
        <span>❌ {counts.problem} problem</span>
        <span>🛑 {counts.failed} not read</span>
        <span>⏳ {Math.max(0, files.length - results.length - Object.keys(review?.result?.buffered ?? {}).length)} remaining</span>
      </div>
      {[1, 2, 3, 4, 5, 6].map(no => {
        const list = files.map((file, index) => ({ ...file, index })).filter(file => file.form === no);
        if (!list.length) return null;
        return (
          <div className="ai-files-group" key={no}>
            <div className="ai-files-title">{FORM_TITLES[no - 1] ?? `Form ${no}`}</div>
            {list.map(file => {
              const doc = results[file.index] ?? review?.result?.buffered?.[file.index];
              let icon = "⏳";
              let text = "Waiting";
              let tone = "wait";
              if (doc) {
                const unread = doc.failed || doc.readable === false;
                const verdict = VERDICT[doc.verdict] ?? VERDICT.attention;
                icon = unread ? "🛑" : verdict.icon;
                tone = unread ? "failed" : doc.verdict;
                text = unread ? "Could not be read: check by hand" : doc.issues?.length ? `${doc.issues.length} point(s)` : doc.verdict === "ok" ? "No issue" : "To look at";
                if (doc.reused) text += " · result kept from before";
              } else if (file.index === results.length && running && !paused && workerActive) {
                icon = "🔄";
                text = "Reading now…";
                tone = "busy";
              } else if (file.index === results.length && (paused || stopped)) {
                icon = "⏸";
                text = paused ? "Paused here" : "Stopped here";
              }
              return (
                <div className={`ai-file-row ${tone}`} key={`${file.field}-${file.index}`}>
                  <span className="ai-file-icon">{icon}</span>
                  <span className="ai-file-name">
                    <strong>{fileLabel(file.field)}</strong>
                    <small>{file.name}</small>
                  </span>
                  <span className="ai-file-state">{text}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

function Document({ doc }) {
  const verdict = VERDICT[doc.verdict] ?? VERDICT.attention;

  return (
    <div className="detail-entry">
      <div className="detail-entry-title">
        {verdict.icon} {doc.label}
        <span style={{ fontWeight: 400, color: "var(--text-muted)" }}> · {doc.file}</span>
      </div>
      {doc.pages > 0 && (
        <p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
          Pages read: {doc.pagesRead} of {doc.pages}{doc.pagesNotRead ? ` (not read: ${doc.pagesNotRead})` : ""}
        </p>
      )}
      {doc.note && <p style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>{doc.note}</p>}
      {doc.issues?.length > 0 && (
        <ul style={{ margin: "0 0 6px 18px", fontSize: "0.85rem" }}>
          {doc.issues.map(issue => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {doc.evidence && (
        <blockquote style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-muted)", fontStyle: "italic" }}>
          “{doc.evidence}”
        </blockquote>
      )}
      {!doc.issues?.length && !doc.note && !doc.evidence && (
        <span style={{ fontSize: "0.82rem" }}>No issues found.</span>
      )}
    </div>
  );
}

function Result({ result }) {
  const overall = OVERALL[result.overall] ?? OVERALL.needs_attention;
  const documents = [...(result.documents || [])].sort(
    (a, b) => (VERDICT[a.verdict]?.rank ?? 1) - (VERDICT[b.verdict]?.rank ?? 1),
  );

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <span className={`badge ${overall.badge}`}>{overall.label}</span>
        <span style={{ fontSize: "0.85rem" }}>{result.summary}</span>
      </div>

      {result.missing?.length > 0 && (
        <>
          <div className="modal-section-title">Missing required documents</div>
          <ul style={{ margin: "0 0 12px 18px", fontSize: "0.88rem" }}>
            {result.missing.map(item => (
              <li key={item.label}>
                <strong>{item.label}</strong>
                {item.reason ? ` — ${item.reason}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}

      {result.cross?.length > 0 && (
        <>
          <div className="modal-section-title">Contradictions between documents</div>
          {result.cross.map(item => (
            <div className="detail-entry" key={item.title}>
              <div className="detail-entry-title">❌ {item.title}</div>
              <ul style={{ margin: "0 0 6px 18px", fontSize: "0.85rem" }}>
                {item.points.map(point => (
                  <li key={`${point.file}-${point.value}`}>
                    <strong>{point.label}</strong> ({point.file}): {point.value}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      {result.forms?.length > 0 && (
        <>
          <div className="modal-section-title">Form answers ({result.forms.length})</div>
          {[1, 2, 3, 4, 5, 6].map(no => {
            const list = result.forms.filter(item => item.form === no);
            if (!list.length) return null;
            return (
              <div className="detail-entry" key={no}>
                <div className="detail-entry-title">❌ {list[0].formTitle}</div>
                <ul style={{ margin: "0 0 6px 18px", fontSize: "0.85rem" }}>
                  {list.map(item => (
                    <li key={`${item.title}-${item.detail}`}>
                      {item.title}
                      {item.detail ? ` — ${item.detail}` : ""}
                      {item.source === "read" ? " (from reading the form with its files — confirm in the file; not put into the report drafts)" : ""}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}

      {result.formReads?.length > 0 && (
        <>
          <div className="modal-section-title">Each form read with its files</div>
          {result.formReads.map(read => (
            <div className="detail-entry" key={read.form}>
              <div className="detail-entry-title">
                {read.failed ? "⚠️" : read.points.length ? "❌" : "✅"} {FORM_TITLES[read.form - 1] ?? `Form ${read.form}`}
              </div>
              <p style={{ margin: "0 0 6px", fontSize: "0.85rem" }}>
                {read.failed ? read.note : `${read.summary} (${read.answers} answers, ${read.files} files; ${read.points.length} point(s) listed under Form answers)`}
              </p>
            </div>
          ))}
        </>
      )}

      <div className="modal-section-title">Documents ({documents.length})</div>
      {documents.map(doc => (
        <Document key={`${doc.label}-${doc.file}`} doc={doc} />
      ))}
    </>
  );
}

export default function AdminAiCheck({ app, checking, batchRunning, queued, resultMessage, onResume, onOpenReport, onReturn, onLoaded }) {
  const [state, setState] = useState({ loading: true, review: null, unavailable: false, reports: [] });
  const [tick, setTick] = useState(0);
  const { review, unavailable, loading, reports } = state;
  const running = review?.status === "running" || review?.status === "queued";
  // a check that finishes while this panel is open takes the administrator to its report draft
  const watch = useRef(null);
  const queuedNow = useRef(queued);
  queuedNow.current = queued;

  useEffect(() => {
    let active = true;
    async function load() {
      const { review, unavailable } = await fetchLatestAiReview(app.id);
      const saved = review?.status === "done" ? await fetchReports(app.id) : { reports: [] };
      const reports = saved.reports.filter(report => report.verification?.aiReviewId === review?.id);
      if (!active) return;
      setState({ loading: false, review, unavailable, reports });
      onLoaded?.(review ?? null);
      const next = followCheck(watch.current, review, reports, queuedNow.current);
      watch.current = next.watch;
      if (next.open) onOpenReport(next.open);
    }
    load();
    const timer = checking || running ? setInterval(load, 4000) : null;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [app.id, checking, running, tick, onLoaded]);

  const workerActive = Date.parse(review?.lease_until ?? "") > Date.now();
  const overall = reports.find(report => !report.verification.aiFormNumber);
  const forms = reports.filter(report => report.verification.aiFormNumber)
    .sort((a, b) => a.verification.aiFormNumber - b.verification.aiFormNumber);

  if (unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The AI review table is not set up yet. Run the database script first.</p>;
  }

  return (
    <>
      <div className="modal-section-title">AI Document Check</div>
      <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 10 }}>
        A local AI model reads the attached documents and checks them against the conditions in its system prompt. It
        only gives suggestions with evidence; the reviewer makes the decision.
      </p>

      {!loading && <ControlBar review={review} fileCount={[1, 2, 3, 4, 5, 6].reduce((sum, no) => sum + (app.data?.[`f${no}`]?.uploads?.length ?? 0), 0)} workerActive={workerActive} canRun={Boolean(onResume)} checking={checking} batchRunning={batchRunning} onRun={onResume} appId={app.id} onChanged={() => setTick(value => value + 1)} />}

      {!loading && review && <FileList app={app} review={review} />}

      {!checking && review?.status === "done" && onReturn && (() => {
        const found = (review.result?.documents ?? []).reduce((sum, doc) => sum + (doc.issues?.length ?? 0), 0) + (review.result?.cross?.length ?? 0) + (review.result?.forms?.length ?? 0) + (review.result?.missing?.length ?? 0);
        return found > 0 ? (
          <div className="form-banner issue" style={{ marginTop: 12 }}>
            <strong>The AI found {found} point(s) to correct</strong>
            <button type="button" className="topbar-btn primary" onClick={onReturn}>
              Return to the applicant with these findings
            </button>
          </div>
        ) : null;
      })()}

      {overall && (
        <div className="form-banner ok" style={{ marginTop: 12 }}>
          <strong>Overall AI report</strong>
          <button type="button" className="topbar-btn primary" onClick={() => onOpenReport(overall.id)}>
            {overall.status === "draft" ? "Open report draft" : "View report"}
          </button>
        </div>
      )}
      {forms.length > 0 && (
        <section style={{ marginTop: 12 }}>
          <div className="modal-section-title">AI reports by form</div>
          {forms.map(report => (
            <div className="form-banner ok" key={report.id}>
              <strong>{FORM_TITLES[report.verification.aiFormNumber - 1]}</strong>
              <button type="button" className="topbar-btn ghost" onClick={() => onOpenReport(report.id)}>
                {report.status === "draft" ? "Open report draft" : "View report"}
              </button>
            </div>
          ))}
        </section>
      )}
      <div style={{ marginTop: 16 }}>
        {loading && <p style={{ fontSize: "0.85rem" }}>Loading…</p>}

        {resultMessage && <p role="status">{resultMessage}</p>}

        {review?.status === "done" && review.result && (
          <>
            <Result result={review.result} />
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 14 }}>
              Model {review.model} · finished {time(review.finished_at)}
            </p>
          </>
        )}

      </div>
    </>
  );
}
