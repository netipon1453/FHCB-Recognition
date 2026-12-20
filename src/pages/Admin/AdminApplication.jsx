// หน้าที่ของไฟล์นี้ จัดแท็บรายละเอียดใบสมัครและเชื่อมผลตรวจเข้ากับการตัดสินของแอดมิน
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AuditTab,
  Form1Tab,
  OverviewTab,
  PersonnelTab,
  RegistrationTab,
  ScopeTab,
  StandardsTab,
  SupportingTab,
} from "./AdminDetailTabs";
import AdminAiCheck from "./AdminAiCheck";
import { fetchLatestAiReview, isPendingReview } from "../../lib/adminApi";
import AdminReport from "./AdminReport";
import { aiFindingsByForm, aiPassed, aiSummary, countAiPoints } from "../../lib/aiFindings";
import { GENERAL, composeNote, fetchFormReviews, itemsOf, saveFormReview, uncheckedForms } from "../../lib/formReviews";
import { FlagContext, ReasonEditor } from "./FormFlags";
import Swal from "sweetalert2";
import DocViewer, { DocPreviewContext } from "./DocViewer";
import { fieldLabel, formOf } from "./AdminDetailTabs";
import AdminNotes from "./AdminNotes";
import AdminOnsite from "./AdminOnsite";
import OwnerBar from "./OwnerBar";
import { Badge } from "./AdminParts";
import { FORM_TITLES, fetchReports } from "../../lib/reports";
import { DecisionPanel, StageStepper } from "./ReviewPanels";

// The review of the forms, the AI check of the documents, the on-site visit, and everything kept about the application.
const DETAIL_TABS = [
  { key: "review", label: "📝 Review" },
  { key: "ai", label: "🤖 AI Check" },
  { key: "onsite", label: "🏢 On-site", when: app => ["onsite", "onsite_failed", "approved"].includes(app.status) },
  { key: "history", label: "🗂️ History and files" },
];

// The tab an application opens on: where the work for its status is.
const firstTab = status => (status === "onsite" || status === "onsite_failed" ? "onsite" : status === "approved" || status === "rejected" ? "history" : "review");

// One form of the application with the administrator's decision about it. "OK" marks it as checked. "Needs fix" lists what is wrong:
// any answer or document in the form can be flagged with ⚑ and its own reason, and a note about the whole form can be added. The
// list becomes the correction request for this form when the application is returned.
function FormSection({ id, title, review, onReview, open, onToggle, suggestions = [], children }) {
  const body = useRef(null);
  const [missing, setMissing] = useState(0);
  const [active, setActive] = useState(null);
  const status = review?.status;
  const items = itemsOf(review);
  const flagged = items.filter(item => item.key !== GENERAL);
  const general = items.find(item => item.key === GENERAL) ?? null;

  useEffect(() => {
    const count = body.current ? [...body.current.querySelectorAll(".info-val")].filter(node => node.textContent === "—").length : 0;
    if (count !== missing) setMissing(count);
  });

  const save = (key, label, reason) => {
    onReview({ status: "issue", items: [...items.filter(item => item.key !== key), { key, label, reason }] });
    setActive(null);
  };
  // Removing the last flag leaves nothing to fix, so the form goes back to "not decided yet".
  const remove = key => {
    const next = items.filter(item => item.key !== key);
    onReview(next.length ? { status: "issue", items: next } : { status: null });
    setActive(null);
  };
  const markOk = async () => {
    setActive(null);
    if (status === "ok") return;
    if (items.length) {
      const answer = await Swal.fire({
        icon: "question",
        title: "Mark this form OK?",
        text: `The ${items.length} flagged item(s) of this form will be removed.`,
        showCancelButton: true,
        confirmButtonText: "Mark OK",
        confirmButtonColor: "#0b6b3a",
      });
      if (!answer.isConfirmed) return;
    }
    onReview({ status: "ok" });
  };
  const goTo = key => {
    const target = body.current?.querySelector(`[data-flag-key="${CSS.escape(key)}"]`);
    target?.closest("details")?.setAttribute("open", "");
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <FlagContext.Provider value={{ items, active, setActive, save, remove }}>
      <section id={id} className={`form-section${status === "ok" ? " reviewed" : ""}${status === "issue" ? " flagged" : ""}${onToggle ? "" : " single"}`}>
        <div className="form-section-head">
          {onToggle ? (
            <button type="button" className="form-section-title" onClick={onToggle} aria-expanded={open}>
              <span>{open ? "▾" : "▸"}</span> {title}
            </button>
          ) : (
            <h3 className="form-section-title">{title}</h3>
          )}
          {missing > 0 && <span className="form-missing">{missing} empty</span>}
          <div className="form-review-btns">
            <button type="button" className={`form-review-btn ok${status === "ok" ? " active" : ""}`} onClick={markOk}>
              ✓ OK
            </button>
            <button
              type="button"
              className={`form-review-btn issue${status === "issue" || active === GENERAL ? " active" : ""}`}
              title="Add a note about the whole form. To point at one answer, use the ⚑ next to it."
              onClick={() => setActive(active === GENERAL ? null : GENERAL)}
            >
              ⚠ Needs fix{items.length ? ` (${items.length})` : ""}
            </button>
          </div>
        </div>

        {active === GENERAL && (
          <div className="flag-general">
            <ReasonEditor
              initial={general?.reason ?? ""}
              placeholder="A note about the whole form (optional when single answers are flagged with ⚑)"
              onSave={reason => save(GENERAL, "", reason)}
              onCancel={() => setActive(null)}
              onRemove={general ? () => remove(GENERAL) : undefined}
            />
          </div>
        )}

        {status === "issue" && active !== GENERAL && (
          <div className="flag-summary">
            <div className="flag-summary-head">
              <b>To fix in this form</b>
              {review?.reviewed_by_email && <span className="form-note-by">by {review.reviewed_by_email}</span>}
            </div>
            <ul>
              {flagged.map(item => (
                <li key={item.key}>
                  <button type="button" className="flag-summary-item" onClick={() => goTo(item.key)}>
                    <b>{item.label}</b> — {item.reason}
                  </button>
                </li>
              ))}
              {general && (
                <li>
                  <button type="button" className="flag-summary-item" onClick={() => setActive(GENERAL)}>
                    <b>Whole form</b> — {general.reason}
                  </button>
                </li>
              )}
            </ul>
          </div>
        )}
        {suggestions.length > 0 && active !== GENERAL && (
          <div className="ai-suggest">
            <div className="ai-suggest-head">
              <b>✨ AI found in this form</b>
              <span>Only a suggestion. Check the form and its documents, then add it if it is right.</span>
            </div>
            <ul>
              {suggestions.map(item => {
                const added = items.some(entry => entry.key === item.key);
                return (
                  <li key={item.key}>
                    <span>
                      <b>{item.label}</b> — {item.reason}
                    </span>
                    <button type="button" className="topbar-btn ghost" disabled={added} onClick={() => save(item.key, item.label, item.reason)}>
                      {added ? "Added" : "Add to Needs fix"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {status !== "issue" && active !== GENERAL && (
          <p className="flag-tip">Something wrong? Press ⚑ next to the answer or document to flag it, or Needs fix for a note about the whole form.</p>
        )}

        <div ref={body} hidden={!open}>
          {children}
        </div>
      </section>
    </FlagContext.Provider>
  );
}

const SHORT_TITLES = ["Organisation", "Registration", "Audit & affiliation", "Standards & guidelines", "Supporting documents", "Personnel & scope"];

// Reading the six forms: the forms are a list on the left, one form is open at a time, the decision (OK / Needs fix) stays at the top
// while reading, and a file opens in a pop-up instead of a new browser tab.
function FormsWorkspace({ app, aiReview, reviews, changeReview, okCount, flagged, onStatus, formNo, setFormNo, preview, setPreview }) {
  const bodyOf = no =>
    [
      <Form1Tab key="1" app={app} />,
      <RegistrationTab key="2" app={app} />,
      <AuditTab key="3" app={app} />,
      <StandardsTab key="4" app={app} />,
      <SupportingTab key="5" app={app} />,
      <>
        <PersonnelTab app={app} />
        <ScopeTab app={app} />
      </>,
    ][no - 1];

  const filesOf = no => app.docs.filter(doc => formOf(doc) === no);
  // What the finished AI check found in each form. It is only offered: the administrator adds each point.
  const findings = aiFindingsByForm(aiReview, app.docs, formOf);
  const suggestions = findings[formNo] ?? [];
  const here = filesOf(formNo);
  const open = no => {
    setFormNo(no);
    document.querySelector(".detail-body")?.scrollTo({ top: 0 });
  };
  // the files the preview steps through: those of the form being read (or all of them, for a file from elsewhere)
  const stepFiles = preview && !here.some(doc => doc.path === preview.path) ? app.docs : here;
  const context = { current: preview, show: doc => setPreview(doc) };

  return (
    <DocPreviewContext.Provider value={context}>
      {flagged.length > 0 ? (
        <div className="form-banner issue">
          <div>
            <b>{flagged.length} form{flagged.length > 1 ? "s" : ""} need{flagged.length > 1 ? "" : "s"} a fix:</b> {flagged.map(no => `Form ${no}`).join(", ")}. The
            application cannot pass or be approved until they are fixed or the flags are removed.
          </div>
          {isPendingReview(app.status) && (
            <button type="button" className="topbar-btn primary" onClick={() => onStatus(app, "correction")}>
              Return for correction
            </button>
          )}
        </div>
      ) : okCount === FORM_TITLES.length ? (
        <div className="form-banner ok">All six forms are checked and OK.</div>
      ) : null}

      <div className="review-layout">
        <nav className="form-rail" aria-label="Application forms">
          <div className="form-rail-progress">{okCount} of {FORM_TITLES.length} OK{flagged.length ? ` · ${flagged.length} need a fix` : ""}</div>
          {FORM_TITLES.map((_, index) => {
            const no = index + 1;
            const mark = reviews[no]?.status;
            const count = filesOf(no).length;
            return (
              <button key={no} type="button" className={`form-rail-item${formNo === no ? " current" : ""}${mark === "ok" ? " done" : ""}${mark === "issue" ? " issue" : ""}`} onClick={() => open(no)}>
                <span className="form-rail-mark">{mark === "ok" ? "✓" : mark === "issue" ? "⚠" : no}</span>
                <span className="form-rail-text">
                  <strong>Form {no}</strong>
                  <small>{SHORT_TITLES[index]}</small>
                </span>
                {findings[no]?.length > 0 && <span className="form-rail-ai" title="Points found by the AI check">AI {findings[no].length}</span>}
                {count > 0 && <span className="form-rail-count" title={`${count} uploaded file(s)`}>📎 {count}</span>}
              </button>
            );
          })}
        </nav>

        <div className="review-main">
          <FormSection
            key={formNo}
            id={`form-${formNo}`}
            title={FORM_TITLES[formNo - 1]}
            review={reviews[formNo]}
            onReview={change => changeReview(formNo, change)}
            suggestions={suggestions}
            open
          >
            {bodyOf(formNo)}
          </FormSection>

          {/* The decision (OK / Needs fix) is made with the two buttons at the top of the form; this only moves on to the next form. */}
          {formNo < FORM_TITLES.length && (
            <div className="form-stepper">
              <button type="button" className="topbar-btn primary" onClick={() => open(formNo + 1)}>
                Next form: Form {formNo + 1} ›
              </button>
            </div>
          )}
        </div>

        {preview && (
          <DocViewer
            docs={stepFiles}
            current={preview}
            labelOf={fieldLabel}
            onSelect={setPreview}
            onClose={() => setPreview(null)}
          />
        )}
      </div>
    </DocPreviewContext.Provider>
  );
}

export default function AdminApplication({ app, onBack, onStatus, onChanged, bell, aiChecking, aiBatchRunning, aiQueued, aiResult, onResumeAi, team, myId }) {
  // The latest AI check of this application: read when the page opens, and kept up to date by the AI panel while it is on screen.
  const [aiReview, setAiReview] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchLatestAiReview(app.id).then(({ review }) => !cancelled && setAiReview(review ?? null));
    return () => {
      cancelled = true;
    };
  }, [app.id, app.status, aiChecking]);
  // A finished AI check that found something can send the application back by itself, without the six forms being checked.
  const aiFound = aiReview?.status === "done" && countAiPoints(aiReview.result) > 0;
  const ai = aiSummary(aiReview, aiChecking);
  const [chosenTab, setTab] = useState(() => firstTab(app.status));
  // the section of "History and files" to show when that tab opens
  const [section, setSection] = useState(null);
  const [reportId, setReportId] = useState(null);
  const visibleTabs = DETAIL_TABS.filter(item => !item.when || item.when(app));
  // the On-site tab disappears when the application leaves that stage
  const tab = visibleTabs.some(item => item.key === chosenTab) ? chosenTab : "review";
  const [reviews, setReviews] = useState({});
  const [reviewsState, setReviewsState] = useState("loading");
  const [formNo, setFormNo] = useState(1);
  const [preview, setPreview] = useState(null);

  const detailBody = useRef(null);

  function showSection(name) {
    setTab("history");
    setSection(name);
  }
  function openReport(id) {
    setReportId(id);
    showSection("report");
  }
  // opened from the "AI check finished" notification: go straight to the report draft of that check
  const location = useLocation();
  const navigate = useNavigate();
  const wantedReview = location.state?.aiReport;
  useEffect(() => {
    if (!wantedReview) return;
    let cancelled = false;
    fetchReports(app.id).then(({ reports }) => {
      if (cancelled) return;
      const overall = reports.find(report => report.verification?.aiReviewId === wantedReview && !report.verification.aiFormNumber);
      if (overall) openReport(overall.id);
      else setTab("ai");
      // used once: reloading the page must not jump again
      navigate(location.pathname, { replace: true, state: { from: location.state?.from } });
    });
    return () => {
      cancelled = true;
    };
  }, [location.key]);

  useEffect(() => {
    if (tab !== "history" || !section) return;
    detailBody.current?.querySelector(`#section-${section}`)?.scrollIntoView({ block: "start" });
    setSection(null);
  }, [tab, section]);

  // Read again whenever the application is reloaded, not only when its status changes: the status on screen changes before the
  // database has cleared or added marks (reopening, returning for correction), so a read made at that moment is out of date.
  useEffect(() => {
    let cancelled = false;
    fetchFormReviews(app.id).then(({ reviews: loaded, unavailable }) => {
      if (cancelled) return;
      setReviews(loaded);
      setReviewsState(unavailable ? "unavailable" : "ready");
    });
    return () => {
      cancelled = true;
    };
  }, [app]);

  // The decision is saved for everyone; the screen follows at once and goes back to what is stored if saving fails.
  async function changeReview(formNo, { status, items = [] }) {
    const kept = status === "issue" ? items : [];
    setReviews(current => {
      const next = { ...current };
      if (status) next[formNo] = { ...next[formNo], form_no: formNo, status, items: kept, note: composeNote(kept) };
      else delete next[formNo];
      return next;
    });
    const ok = await saveFormReview(app.id, formNo, status, kept);
    const { reviews: stored } = await fetchFormReviews(app.id);
    if (ok || stored) setReviews(stored);
  }
  const okCount = FORM_TITLES.filter((_, index) => reviews[index + 1]?.status === "ok").length;
  const flagged = FORM_TITLES.map((_, index) => index + 1).filter(no => reviews[no]?.status === "issue");

  return (
    <div className="detail-page">
      <div className="detail-head">
        <button className="topbar-btn ghost" onClick={onBack}>
          ← Back to list
        </button>
        <div className="detail-title">
          <h2>{app.org}</h2>
          <div className="detail-ref">
            {app.ref} · Submitted {app.submitted} · {app.payment.paid ? `Paid ${app.payment.amount}` : app.payment.label}
          </div>
        </div>
        <Badge status={app.status} />
        {bell}
      </div>

      <StageStepper app={app} />

      {team && !team.unavailable && !team.loading && <OwnerBar app={app} team={team} myId={myId} />}

      <div className="detail-tabs">
        {visibleTabs.map(item => (
          <button key={item.key} className={`detail-tab${tab === item.key ? " active" : ""}`} onClick={() => setTab(item.key)}>
            {item.label}
            {item.key === "ai" && aiFound && <span className="tab-count" title={ai.text}>{countAiPoints(aiReview.result)}</span>}
            {item.key === "history" && app.noteCount > 0 ? ` (${app.noteCount} note${app.noteCount > 1 ? "s" : ""})` : ""}
          </button>
        ))}
      </div>

      {/* The decision stays beside the details on a wide screen; on a narrow screen it moves under them. */}
      <div className="detail-work">
      <div className="detail-body" ref={detailBody}>
        <div className={`detail-card${tab === "review" ? " wide" : ""}`}>
          {tab !== "history" && app.latestNote && (
            <button type="button" className="note-banner" onClick={() => showSection("notes")} title="Open the notes and history">
              <span className="note-banner-head">
                📝 Latest note · {app.latestNote.author_email ?? "Earlier note"} · {new Date(app.latestNote.created_at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                {app.noteCount > 1 ? ` · ${app.noteCount} notes` : ""}
              </span>
              <span className="note-banner-body">{app.latestNote.body}</span>
            </button>
          )}
          {tab === "review" && (
            <FormsWorkspace
              app={app}
              aiReview={aiReview}
              reviews={reviews}
              changeReview={changeReview}
              okCount={okCount}
              flagged={flagged}
              onStatus={onStatus}
              formNo={formNo}
              setFormNo={setFormNo}
              preview={preview}
              setPreview={setPreview}
            />
          )}
          {tab === "ai" && (
            <AdminAiCheck
              app={app}
              checking={aiChecking}
              batchRunning={aiBatchRunning}
              queued={aiQueued}
              resultMessage={aiResult?.message}
              onLoaded={setAiReview}
              onResume={isPendingReview(app.status) ? onResumeAi : undefined}
              onOpenReport={openReport}
              onReturn={isPendingReview(app.status) ? () => onStatus(app, "correction", { skipFormCheck: true }) : undefined}
            />
          )}
          {tab === "onsite" && <AdminOnsite key={app.status} app={app} />}

          {tab === "history" && (
            <div className="modal-tab-panel active">
              <nav className="section-links" aria-label="Sections of this tab">
                {[["files", "Certificates and payment"], ["report", "Reports"], ["notes", "Notes"], ["history", "History"]].map(([name, label]) => (
                  <button key={name} type="button" className="topbar-btn ghost" onClick={() => showSection(name)}>
                    {label}
                  </button>
                ))}
              </nav>

              <section id="section-files">
                <OverviewTab app={app} onChanged={onChanged} />
              </section>
              <section id="section-report">
                <AdminReport key={app.id} app={app} initialReportId={reportId} />
              </section>
              <section id="section-notes">
                <AdminNotes app={app} onAdded={onChanged} />
              </section>
              <section id="section-history">
              <div className="modal-section-title" style={{ marginTop: 24 }}>
                History
              </div>
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 8px" }}>
                Everything that happened to this application, newest first: the steps, and the notes and reasons written by the team.
              </p>
              <div className="timeline">
                {app.history.map((entry, index) => (
                  <div key={index} className={`timeline-item ${entry.kind}`}>
                    <div className="timeline-dot">{entry.kind === "note" ? "📝" : entry.kind === "reason" ? "🔒" : ""}</div>
                    <div className="timeline-body">
                      <div className="timeline-action">{entry.action}</div>
                      {entry.body && <div className="timeline-text">{entry.body}</div>}
                      <div className="timeline-meta">
                        {entry.date} · {entry.officer}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              </section>
            </div>
          )}
        </div>
      </div>
      <DecisionPanel
        app={app}
        reviewsState={reviewsState}
        unchecked={uncheckedForms(reviews)}
        flagged={flagged}
        aiFound={aiFound}
        aiPassed={aiPassed(aiReview, app)}
        onStatus={onStatus}
        onGoToForm={no => {
          setTab("review");
          setFormNo(no);
        }}
      />
      </div>
    </div>
  );
}
