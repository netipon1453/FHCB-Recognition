// หน้าที่ของไฟล์นี้ เป็นจุดรวมเส้นทางและสถานะส่วนกลางของแอดมิน รวมถึงคิวตรวจและคำสั่งตัดสิน
import { useCallback, useEffect, useState } from "react";
import AdminBell from "./AdminBell";
import { useLocation, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { signOut, useAuth } from "../../lib/auth";
import Page from "../../components/Page";
import {
  STATUS_LABEL,
  UI_TO_DB as UI_TO_DB_STATUS,
  fetchApplications,
  fetchEmailFailureCount,
  fetchLatestAiReview,
  isPendingReview,
  resendUnsentEmails,
  updateStatus,
  watchPayments,
} from "../../lib/adminApi";
import { downloadApplicationsCsv, downloadApplicationsExcel } from "../../lib/adminCsv";
import { aiBatchCandidates } from "../../lib/aiBatch";
import { AiBatchStatus, AiQueueDialog, useAiQueue } from "./AiQueue";
import { aiPassed } from "../../lib/aiFindings";
import { fetchFormReviews, markReturnedForms, uncheckedForms } from "../../lib/formReviews";
import { formKeyForField } from "../../lib/corrections";
import { addNote } from "../../lib/notes";
import { createAppointment, fetchAppointments, isUnsentDraft, onsiteStage, openAppointment } from "../../lib/onsite";
import { ROUNDS_USED_UP, freeRounds, returnedForms, roundsUsedBy } from "../../lib/reviewStages";
import { returnTextFor, sendCorrectionReport } from "../../lib/reports";
import { fetchDefaultSignature, signatureSnapshot } from "../../lib/signatures";
import { countBuckets } from "../../lib/workQueue";
import { confirmAction } from "../../lib/notify";
import AdminDatabase from "./AdminDatabase";
import { askForDecision } from "./reviewDialogs";
import AdminDashboard from "./AdminDashboard";
import AdminApplication from "./AdminApplication";
import AdminList from "./AdminList";
import AdminReports from "./AdminReports";
import AdminAssessors from "./AdminAssessors";
import AdminActivity from "./AdminActivity";
import AdminSignature from "./AdminSignature";
import AdminData from "./AdminData";
import AdminUsers from "./AdminUsers";
import { useTeam } from "./useTeam";
import { fetchOwner } from "../../lib/admins";
import { adminLabel, isSomeoneElses, withOwners } from "../../lib/team";
import { applicationScopes } from "../../lib/scopes";
import "./AdminBase.css";
import "./Admin.css";

const POLL_MS = 60000;
const TOAST_MS = 3400;

const VIEW_TITLES = {
  dashboard: "Dashboard",
  queue: "Work queue",
  assessors: "Assessors",
  activity: "Activity log",
  reports: "Reports & Analytics",
  signature: "Signatories",
  users: "Users",
  reset: "Data management",
  database: "Database",
};

const VIEW_NOTES = {
  assessors: "The people who go on on-site visits",
  activity: "What has happened in the system",
  signature: "The people who sign your documents",
  users: "Who has an account, and who can use these pages",
  reset: "Back up, restore or permanently delete data",
  database: "Add, view, edit and delete table rows directly",
};

const NAV_GROUPS = [
  {
    label: "Applications",
    items: [
      { view: "dashboard", icon: "📊", text: "Dashboard" },
      { view: "queue", icon: "📋", text: "Work queue" },
    ],
  },
  {
    label: "Management",
    items: [
      { view: "assessors", icon: "🧑‍🔬", text: "Assessors" },
      { view: "activity", icon: "🕘", text: "Activity log" },
      { view: "reports", icon: "📈", text: "Reports & Analytics" },
      { view: "signature", icon: "✍️", text: "Signatories" },
      { view: "users", icon: "👥", text: "Users" },
      { view: "reset", icon: "💾", text: "Data management", className: "" },
      { view: "database", icon: "🗄️", text: "Database" },
    ],
  },
];

const currentTime = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function useToasts() {
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = "success") => {
    const id = Date.now() + Math.random();
    setToasts(current => [...current, { id, message, type }]);
    setTimeout(() => setToasts(current => current.filter(item => item.id !== id)), TOAST_MS);
  }, []);

  return { toasts, toast };
}

function useApplications(toast) {
  const [apps, setApps] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(currentTime);

  const load = useCallback(async () => {
    setApps(await fetchApplications());
    setUpdatedAt(currentTime());
    setLoaded(true);
  }, []);

  useEffect(() => {
    load().catch(error => console.error(error));
  }, [load]);

  useEffect(() => {
    const announced = new Set();
    let timer;

    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => load().catch(error => console.error(error)), 400);
    };

    const stopWatching = watchPayments(payment => {
      refresh();
      if (payment?.status === "successful" && !announced.has(payment.id)) {
        announced.add(payment.id);
        toast("New application received — payment confirmed");
      }
    });
    const poll = setInterval(refresh, POLL_MS);

    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      stopWatching();
    };
  }, [load, toast]);

  const patchApp = (id, changes) =>
    setApps(current => current.map(app => (app.id === id ? { ...app, ...changes } : app)));

  return { apps, loaded, updatedAt, load, patchApp };
}

export default function Admin() {
  const { toasts, toast } = useToasts();
  const { apps, loaded, updatedAt, load, patchApp } = useApplications(toast);
  // the menu item lives in the address (?view=), so refresh, Back and shared links keep it
  const [searchParams] = useSearchParams();
  const asked = searchParams.get("view");
  const view = NAV_GROUPS.some(group => group.items.some(item => item.view === asked)) ? asked : "dashboard";
  const [queueFilter, setQueueFilter] = useState({ bucket: "action", status: "", owner: "", search: "" });
  const { batch: aiBatch, run: runQueue, checkNext, stopAfterCurrent } = useAiQueue();
  // a check that ended in this page shows in the bell at once, not only at the next regular refresh
  const aiEnded = aiBatch?.results.length ?? 0;
  useEffect(() => {
    if (aiEnded) load().catch(error => console.error(error));
  }, [aiEnded, load]);
  const [planningAi, setPlanningAi] = useState(false);
  const [emailFailures, setEmailFailures] = useState(null);
  const navigate = useNavigate();
  const { session } = useAuth();
  const email = session?.user.email ?? "";
  const myId = session?.user.id ?? null;
  const team = useTeam(apps);
  const owned = withOwners(apps, team.assignments, team.admins);
  const myName = adminLabel(team.admins.find(admin => admin.user_id === myId)) || email;
  const openedId = useMatch("/admin/applications/:id")?.params.id;
  const location = useLocation();
  // "Back to list" returns to the list the first application was opened from
  const from = openedId ? location.state?.from : location.pathname + location.search;
  const openById = (id, state) => navigate(`/admin/applications/${id}`, { state: { ...state, from } });
  const openFromBell = (id, alert) => openById(id, alert?.kind === "ai" ? { aiReport: alert.reviewId } : {});
  // On narrow screens the sidebar is a drawer opened by the Menu button (see Admin.css).
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = event => event.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (view !== "dashboard" || openedId) return;
    let active = true;
    async function loadEmailFailures() {
      const count = await fetchEmailFailureCount();
      if (active) setEmailFailures(count);
    }
    loadEmailFailures();
    const timer = setInterval(loadEmailFailures, POLL_MS);
    return () => { active = false; clearInterval(timer); };
  }, [view, openedId]);

  async function sendEmailsAgain() {
    const agreed = await confirmAction({
      title: "Send the unsent emails again?",
      text: "Up to 20 of the oldest unsent emails are sent now, including old ones. Make sure e-mail is configured first.",
      confirmText: "Send again",
    });
    if (!agreed) return;
    const { queued, message } = await resendUnsentEmails();
    toast(message ?? `${queued} email(s) queued for sending`, message ? "info" : "success");
  }

  const opened = owned.find(app => app.id === openedId) ?? null;
  const goTo = target => navigate(target === "dashboard" ? "/admin" : `/admin?view=${target}`);
  const needsAction = countBuckets(apps, onsiteStage).action;

  // skipFormCheck: the Return button of the AI check asks the applicant to fix documents only, and the administrator still reads and confirms
  // the dialog, so it does not wait for the six forms to be marked. Every other decision does.
  async function changeStatus(app, status, { skipFormCheck = false } = {}) {
    if (status === "approved" && !isPendingReview(app.status) && app.status !== "onsite") {
      toast("Review the application before approving it.", "info");
      return false;
    }
    // The decision on an application under review (approve, send on to on-site, return, reject) comes after it has been checked one
    // way or the other: all six forms marked by hand, or an AI check that found nothing at all. Read again here, not from the screen.
    if (isPendingReview(app.status) && ["approved", "onsite", "correction", "rejected"].includes(status) && !(skipFormCheck && status === "correction")) {
      const { reviews, unavailable } = await fetchFormReviews(app.id);
      const left = uncheckedForms(reviews);
      if (unavailable) {
        toast("Could not verify the form reviews. Try again before recording a decision.", "info");
        return false;
      }
      if (left.length && !aiPassed((await fetchLatestAiReview(app.id)).review, app)) {
        toast(`Check all six forms first. Not checked yet: ${left.map(no => `Form ${no}`).join(", ")}.`, "info");
        return false;
      }
    }
    // A certificate names the scopes it covers, so none is issued for an application that has none.
    if (["approved", "onsite"].includes(status) && !applicationScopes(app.data.f1, app.data.f6).scopes.length) {
      toast("No scope of recognition is recorded. Return Form 1 or Form 6 for correction before passing this application.", "info");
      return false;
    }
    // Once the three on-site rounds are used there is no further visit to send the application to.
    if (status === "onsite" && app.status !== "onsite") {
      const { appointments, unavailable } = await fetchAppointments(app.id);
      if (unavailable) {
        toast("Could not verify the on-site rounds. Try again before recording a decision.", "info");
        return false;
      }
      if (!freeRounds(roundsUsedBy(appointments)).length) {
        toast(ROUNDS_USED_UP, "info");
        return false;
      }
    }
    // A result cannot be recorded for a visit whose appointment was never submitted: the applicant has not been told about it.
    if (app.status === "onsite" && ["approved", "onsite_failed"].includes(status)) {
      const { appointments } = await fetchAppointments(app.id);
      const appointment = openAppointment(appointments);
      if (!appointment || appointment.status !== "confirmed" || !appointment.scheduled_at) {
        toast("Confirm and submit an appointment before recording the assessment result.", "info");
        return false;
      }
      if (isUnsentDraft(appointment)) {
        toast("The appointment is still a draft. Submit it to the applicant before recording the result.", "info");
        return false;
      }
    }
    // Someone else looks after this application: anyone may still decide, but only after being told. Read now, not from the screen.
    const owner = team.unavailable ? null : await fetchOwner(app.id);
    if (isSomeoneElses(owner, myId)) {
      const name = adminLabel(team.admins.find(admin => admin.user_id === owner)) || "another administrator";
      const agreed = await confirmAction({
        title: "Assigned to someone else",
        text: `${app.ref} is looked after by ${name}. Do you want to record a decision anyway?`,
        confirmText: "Continue",
      });
      if (!agreed) return false;
    }
    const decision = await askForDecision(app, status);
    if (!decision.confirmed) return false;

    const reopening = ["approved", "rejected"].includes(app.status) && ["pending", "review"].includes(status);
    const message = reopening ? "" : decision.message;

    patchApp(app.id, { status, message: message ?? app.message });
    const { signature } = decision.correction ? await fetchDefaultSignature("report") : {};
    // The report that goes to the applicant carries the findings of the latest finished AI check (Parts A to C, conclusion, appendix).
    // The report that goes to the applicant carries the findings of the latest finished AI check (Parts A to C, conclusion, appendix).
    let verification = null;
    if (decision.correction) {
      try {
        const { review } = await fetchLatestAiReview(app.id);
        if (review?.status === "done") verification = (await returnTextFor(app, review)).verification;
      } catch (error) {
        console.warn("Could not add the AI findings to the report:", error);
      }
    }
    // A submitted application has to be taken into review before any decision (approve, on-site, return, reject): the database allows
    // no shortcut. Marking a form normally does this, but a form that was marked earlier does not.
    let fromStatus = app.status;
    if (app.status === "pending" && ["approved", "onsite", "correction", "rejected"].includes(status)) {
      const opened = await updateStatus(app.id, "review", "", "pending");
      if (opened === "ok") fromStatus = "review";
    }
    const outcome = decision.correction
      ? await sendCorrectionReport(app.id, UI_TO_DB_STATUS[fromStatus], decision.correction, message, signatureSnapshot(signature), verification)
      : await updateStatus(app.id, status, message, fromStatus);
    if (outcome !== "ok") {
      patchApp(app.id, { status: app.status, message: app.message });
      toast(
        outcome === "conflict"
          ? "This application was changed by someone else. The list has been refreshed; please check it and try again."
          : "Could not save the status change",
        "info",
      );
      if (outcome === "conflict") await load().catch(error => console.error(error));
      return false;
    }
    toast(decision.correction ? "Correction report sent to the applicant" : `${app.ref} — ${STATUS_LABEL[status]}`, "success");

    // What was sent back has to be checked again when it returns, even where it had been marked OK.
    if (decision.correction) {
      const stored = Object.fromEntries(Object.entries(app.data).map(([key, form]) => [key.replace("f", "form"), form]));
      const marked = await markReturnedForms(app.id, returnedForms(decision.correction, field => formKeyForField(field, stored)));
      if (!marked) toast("Sent, but the returned forms could not be marked. Check them again when the applicant resubmits.", "info");
    }

    if (decision.internal) {
      const saved = await addNote(app.id, decision.internal, { toStatus: UI_TO_DB_STATUS[status], label: STATUS_LABEL[status] });
      if (!saved) toast("Status saved, but your internal reason could not be saved. Add it from the History and files tab.", "info");
    }

    if (decision.appointment) {
      const { appointment, message: failure } = await createAppointment(app.id, decision.appointment);
      toast(
        appointment
          ? decision.appointment.fixed ? "On-site date fixed" : "Dates offered to the applicant"
          : `Status saved, but the dates were not sent: ${failure}`,
        "info",
      );
    }

    await load().catch(error => console.error(error));
    return true;
  }

  function exportApplications(selectedApps, format, scope) {
    if (format === "csv") downloadApplicationsCsv(selectedApps);
    else downloadApplicationsExcel(selectedApps, scope);
    toast(`${format === "csv" ? "CSV" : "Excel file"} exported successfully`);
  }

  const openApplication = app => openById(app.id);

  return (
    <Page name="admin">
      <div className="admin-layout">
        <div className="admin-menubar">
          <button type="button" className="admin-menu-btn" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="admin-sidebar">
            ☰ Menu
            {needsAction > 0 && <span className="nav-badge needs-action" title="Waiting for your action">{needsAction}</span>}
          </button>
          <span>{openedId ? "Application" : VIEW_TITLES[view]}</span>
        </div>
        {menuOpen && <div className="admin-backdrop" onClick={() => setMenuOpen(false)} />}
        <aside
          id="admin-sidebar"
          className={`sidebar${menuOpen ? " open" : ""}`}
          onClick={event => event.target.closest("a, button") && setMenuOpen(false)}
        >
          <button type="button" className="admin-menu-close" aria-label="Close menu">
            ✕ Close
          </button>
          <nav className="sidebar-nav">
            {NAV_GROUPS.map(group => (
              <div key={group.label}>
                <div className="nav-group-label">{group.label}</div>
                {group.items.map(({ view: target, icon, text, className = "" }) => (
                  <a
                    key={target}
                    href={target === "dashboard" ? "/admin" : `/admin?view=${target}`}
                    onClick={event => {
                      event.preventDefault();
                      goTo(target);
                    }}
                    className={`${className}${!openedId && view === target ? " active" : ""}`.trim()}
                  >
                    <span className="nav-icon">{icon}</span> {text}
                    {target === "queue" && (
                      <span className={`nav-badge${needsAction ? " needs-action" : " is-zero"}`} title="Waiting for your action">
                        {needsAction}
                      </span>
                    )}
                  </a>
                ))}
              </div>
            ))}
          </nav>

          <div className="sidebar-user">
            <div className="sidebar-account" title={email}>
              <span className="sidebar-avatar">{myName.slice(0, 2).toUpperCase()}</span>
              <span className="sidebar-meta">
                <span className="sidebar-email">{myName}</span>
                <span className="sidebar-role">Administrator</span>
              </span>
            </div>
            <button
              className="sidebar-logout"
              onClick={async () => {
                await signOut();
                navigate("/login");
              }}
            >
              Log out
            </button>
          </div>
        </aside>

        <main className="admin-main">
          {openedId ? (
            opened ? (
              <AdminApplication
                key={opened.id}
                app={opened}
                aiChecking={Boolean(aiBatch?.active?.[opened.id])}
                aiBatchRunning={Boolean(aiBatch?.running)}
                aiQueued={Boolean(aiBatch?.running && aiBatch.apps.length > 1)}
                aiResult={aiBatch?.results.find(result => result.app.id === opened.id)}
                onResumeAi={after => runQueue(aiBatchCandidates([opened]), { after })}
                onBack={() => navigate(from ?? "/admin")}
                bell={<AdminBell apps={apps} onOpen={openFromBell} />}
                onStatus={changeStatus}
                onChanged={() => load().catch(error => console.error(error))}
                team={team}
                myId={myId}
              />
            ) : (
              <div className="view-panel active">
                <p>{loaded ? "This application could not be found." : "Loading…"}</p>
                {loaded && (
                  <button className="topbar-btn ghost" onClick={() => navigate(from ?? "/admin")}>
                    ← Back to list
                  </button>
                )}
              </div>
            )
          ) : (
            <>
              <div className="topbar">
                <div className="topbar-left">
                  <div className="topbar-title">
                    <h1>{VIEW_TITLES[view]}</h1>
                    <AdminBell apps={apps} onOpen={openFromBell} />
                  </div>
                  <p>
                    {VIEW_NOTES[view] ?? "Overview of all FHCB applications"} · Updated:{" "}
                    <span>{updatedAt}</span>
                  </p>
                </div>
                {view === "dashboard" && (
                  <button type="button" className="topbar-btn primary" onClick={() => setPlanningAi(true)} disabled={!loaded || aiBatch?.running}>
                    {aiBatch?.running ? "AI check in progress…" : "Run AI check on all forms"}
                  </button>
                )}
              </div>

              {view === "dashboard" && (
                <>
                  {aiBatch && (
                    <AiBatchStatus batch={aiBatch} onOpen={id => openById(id)} onCheckNext={checkNext} onStop={stopAfterCurrent} onRetry={runQueue} />
                  )}
                  {planningAi && (
                    <AiQueueDialog
                      onClose={() => setPlanningAi(false)}
                      onStart={selected => {
                        setPlanningAi(false);
                        runQueue(selected);
                      }}
                    />
                  )}
                  {emailFailures > 0 && (
                    <p className="form-banner issue" role="status">
                      {emailFailures} email(s) have not been sent.{" "}
                      <button type="button" className="topbar-btn ghost" onClick={sendEmailsAgain}>Send again</button>
                    </p>
                  )}
                  <AdminDashboard apps={apps} onView={openApplication} onOpenQueue={() => goTo("queue")} />
                </>
              )}
              {view === "queue" && (
                <AdminList apps={owned} filter={queueFilter} onFilter={setQueueFilter} onView={openApplication} myId={myId} showOwners={!team.unavailable && !team.loading} />
              )}
              {view === "users" && <AdminUsers team={team} myId={myId} apps={owned} />}
              {view === "assessors" && (
                <div className="view-panel active">
                  <AdminAssessors />
                </div>
              )}
              {view === "activity" && <AdminActivity apps={apps} onOpen={id => openById(id)} />}
              {view === "reports" && <AdminReports apps={owned} admins={team.admins} onExport={exportApplications} />}
              {view === "signature" && <AdminSignature />}
              {view === "reset" && <AdminData apps={apps} onDone={load} />}
              {view === "database" && <AdminDatabase />}
            </>
          )}
        </main>
      </div>

      <div className="toast-wrap">
        {toasts.map(item => (
          <div key={item.id} className={`toast${item.type === "error" ? " error" : ""}`}>
            {item.type === "success" ? "✅ " : "ℹ️ "}
            {item.message}
          </div>
        ))}
      </div>
    </Page>
  );
}
