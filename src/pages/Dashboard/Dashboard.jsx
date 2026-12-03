// หน้าที่ของไฟล์นี้ แสดงใบสมัครของผู้ใช้ พร้อมสถานะและลิงก์ไปยังงานที่ทำต่อได้
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Page from "../../components/Page";
import { signOut, useAuth } from "../../lib/auth";
import { confirmAction, notifyError, notifySuccess, notifyWarning, showProgress } from "../../lib/notify";
import { currentCertificate, fetchMyCertificates } from "../../lib/certificates";
import { draft } from "../../lib/draft";
import { removeFiles } from "../../lib/dataReset";
import { checkPayment, PAYMENT_CHECK_MESSAGE } from "../../lib/payments";
import { describeSlot, fetchMyAppointments, openAppointment } from "../../lib/onsite";
import { freeRounds, roundsUsedBy } from "../../lib/reviewStages";
import { supabase } from "../../lib/supabase";
import "./Dashboard.css";

const STATUS_LABEL = {
  draft: "Draft",
  submitted: "Pending review",
  under_review: "Pending review",
  needs_correction: "Needs correction",
  onsite_pending: "Awaiting on-site assessment",
  onsite_failed: "On-site failed · reassessment needed",
  approved: "Approved",
  rejected: "Rejected",
};

// The statuses that can carry a message from the reviewer, and the heading it is shown under.
const NOTE_LABEL = {
  needs_correction: "Message from CICOT",
  onsite_pending: "Message from CICOT",
  onsite_failed: "What to fix before the next inspection",
  approved: "Message from CICOT",
  rejected: "Reason for rejection",
};

function paymentLabel(payments) {
  if (!payments.length) return "Not paid";
  if (payments.some(p => p.status === "successful")) return "Paid";
  if (payments.some(p => p.status === "pending")) return "Awaiting verification";
  return "Failed";
}

const statusLabel = status => STATUS_LABEL[status] || status;

const fetchApps = () =>
  supabase
    .from("fhcb_applications")
    .select("id, application_code, status, current_step, form1, review_note, updated_at, payments(status), application_reports(id, title, sent_at)")
    .order("updated_at", { ascending: false });

const POLL_INTERVAL_MS = 2000;
const POLL_ATTEMPTS = 15;

async function waitForPaymentResult(isCancelled, applicationId) {
  for (let attempt = 0; attempt < POLL_ATTEMPTS && !isCancelled(); attempt++) {
    const { data } = await fetchApps();
    const payments = data?.find(app => app.id === applicationId)?.payments ?? [];
    if (payments.some(p => p.status === "successful")) return { data, outcome: "successful" };
    if (payments.length && !payments.some(p => p.status === "pending")) return { data, outcome: "failed" };
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return { data: null, outcome: "pending" };
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const returnedFromBank = searchParams.get("payment") === "return";
  const { session } = useAuth();
  const [apps, setApps] = useState(null);
  const [failed, setFailed] = useState(false);
  const [certificates, setCertificates] = useState([]);
  const [appointments, setAppointments] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [checks, setChecks] = useState({});

  useEffect(() => {
    fetchMyCertificates().then(setCertificates);
    fetchMyAppointments().then(setAppointments);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (returnedFromBank) {
        showProgress(
          "Checking payment status",
          "Waiting for confirmation from your bank. Please do not close this page.",
        );
        const applicationId = searchParams.get("application");
        let { data, outcome } = await waitForPaymentResult(() => cancelled, applicationId);
        if (cancelled) return;

        // No word from the webhook yet: ask the payment provider once.
        if (outcome === "pending" && applicationId) {
          const result = await checkPayment(applicationId).catch(error => (console.error(error), null));
          if (cancelled) return;
          if (result?.state === "successful") outcome = "successful";
          else if (["failed", "released"].includes(result?.state)) outcome = "failed";
          if (outcome !== "pending") data = null;
        }

        setSearchParams({}, { replace: true });
        if (outcome === "successful") {
          draft.clear();
          notifySuccess("Payment received. Your application has been submitted.");
        } else if (outcome === "failed") {
          notifyError("The payment was not completed. You can try again from your application.");
        } else {
          notifyWarning("We are still waiting for confirmation from your bank. Use \"Check payment status\" on your application to look again.");
        }
        if (data) {
          setApps(data);
          return;
        }
      }

      const { data, error } = await fetchApps();
      if (cancelled) return;
      if (error) {
        console.error(error);
        setFailed(true);
      } else {
        setApps(data);
      }
    }
    load();

    return () => {
      cancelled = true;
    };
  }, []);

  const appointmentFor = id => openAppointment((appointments ?? []).filter(item => item.application_id === id));
  const todo = (apps ?? []).flatMap(app => {
    const open = appointmentFor(app.id);
    const paid = (app.payments || []).some(p => p.status === "successful");
    if (app.status === "needs_correction" && paid) {
      return [{ key: app.id, code: app.application_code, text: "needs correction.", action: <button type="button" className="link-button" onClick={() => reopenRejected(app)}>Edit &amp; resubmit</button> }];
    }
    if (appointments && ["onsite_pending", "onsite_failed"].includes(app.status) && ["proposed", "repick_needed"].includes(open?.status)) {
      const text = open.status === "proposed" ? "Please respond to the proposed on-site dates." : "Please choose new on-site dates.";
      return [{ key: app.id, text, action: <Link to={`/onsite/${app.id}`}>Choose dates</Link> }];
    }
    return [];
  });

  function startNewApplication() {
    const current = apps?.find(app => app.id === draft.id);
    if (!current || current.status !== "draft") draft.clear();
    navigate("/apply/1");
  }

  // Edit & resubmit opens the page that asks only for the documents named in the review report.
  function reopenRejected(app) {
    navigate(`/correct/${app.id}`);
  }

  // An applicant can throw away an application that was never sent: its answers and its uploaded files are removed.
  async function deleteDraft(app) {
    const label = app.form1?.company_name ? `${app.application_code} (${app.form1.company_name})` : app.application_code;
    const agreed = await confirmAction({
      title: `Delete the draft ${label}?`,
      text: "Your answers and the files you uploaded for it will be removed. This cannot be undone.",
      confirmText: "Delete draft",
      danger: true,
    });
    if (!agreed) return;
    setDeletingId(app.id);
    try {
      const files = await removeFiles([{ userId: session.user.id, applicationId: app.id }]);
      if (files.failed) throw new Error("The uploaded files could not be removed.");
      const { data, error } = await supabase.from("fhcb_applications").delete().eq("id", app.id).eq("status", "draft").select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("This application can no longer be deleted.");
      if (draft.id === app.id) draft.clear();
      setApps(current => (current ?? []).filter(item => item.id !== app.id));
      notifySuccess("The draft was deleted.");
    } catch (error) {
      console.error(error);
      notifyError(error.message || "The draft could not be deleted. Please try again.");
    } finally {
      setDeletingId(null);
    }
  }

  async function checkPendingPayment(app) {
    setChecks(current => ({ ...current, [app.id]: { busy: true } }));
    try {
      const result = await checkPayment(app.id);
      setChecks(current => ({ ...current, [app.id]: { message: PAYMENT_CHECK_MESSAGE[result.state] ?? result.state, authorizeUri: result.authorizeUri } }));
      if (["successful", "failed", "released", "none"].includes(result.state)) {
        if (result.state === "successful" && draft.id === app.id) draft.clear();
        const { data } = await fetchApps();
        if (data) setApps(data);
      }
    } catch (error) {
      console.error(error);
      setChecks(current => ({ ...current, [app.id]: { message: error.message } }));
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate("/login");
  }

  return (
    <Page name="dashboard" ownStyles>
      <main className="dashboard">
        <section className="welcome-card">
          <div>
            <p className="label">User Dashboard</p>
            <h2>FHCB Recognition Status</h2>
            <p>Track your application progress, payment status, and final recognition result.</p>
            <p style={{ marginTop: 6, fontSize: "0.85rem" }}>{session?.user.email}</p>
          </div>

          <div>
            <button className="apply-main-btn" onClick={startNewApplication}>
              Apply for Recognition
            </button>
            <button className="apply-main-btn" style={{ marginLeft: 8 }} onClick={handleSignOut}>
              Log out
            </button>
          </div>
        </section>

        <section className="table-card">
          <div className="table-header">
            <h2>Application Progress</h2>
            <p>Overview of your FHCB recognition application</p>
          </div>

          <div className="table-wrapper">
            <table className="dashboard-table">
              <thead>
                <tr>
                  <th>Application ID</th>
                  <th>Organisation</th>
                  <th>Step</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Last Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {failed ? (
                  <tr>
                    <td colSpan="7">Unable to load your applications.</td>
                  </tr>
                ) : apps === null ? (
                  <tr>
                    <td colSpan="7">Loading...</td>
                  </tr>
                ) : apps.length === 0 ? (
                  <tr>
                    <td colSpan="7">No application yet. Click "Apply for Recognition" to start.</td>
                  </tr>
                ) : (
                  apps.map(app => (
                    <tr key={app.id}>
                      <td data-label="Application ID">
                        <strong>{app.application_code}</strong>
                      </td>
                      <td data-label="Organisation">{app.form1?.company_name || "-"}</td>
                      <td data-label="Step">{app.current_step} / 6</td>
                      <td data-label="Payment">{paymentLabel(app.payments || [])}</td>
                      <td data-label="Status">
                        <span className={`status-pill status-${app.status}`}>{statusLabel(app.status)}</span>
                        {app.review_note && NOTE_LABEL[app.status] && (
                          <div className="review-message">
                            <strong>
                              {app.status === "onsite_failed" && !freeRounds(roundsUsedBy((appointments ?? []).filter(item => item.application_id === app.id))).length ? "Message from CICOT" : NOTE_LABEL[app.status]}
                            </strong>
                            <p>{app.review_note}</p>
                          </div>
                        )}
                        {todo.filter(item => item.key === app.id).map(item => (
                          <div className="todo-card" key={item.key} role="status">
                            <strong>Waiting for you</strong>
                            <div>{item.text} {item.action}</div>
                          </div>
                        ))}
                        {((app.payments || []).some(p => p.status === "pending") || checks[app.id]?.message) && (
                          <div className="status-note" role="status">
                            <div>{checks[app.id]?.message ?? "A payment is waiting for confirmation. The application is locked until it has a result."}</div>
                            {checks[app.id]?.authorizeUri && <div><a href={checks[app.id].authorizeUri}>Continue at your bank</a></div>}
                            {(app.payments || []).some(p => p.status === "pending") && (
                              <button type="button" className="link-button" disabled={checks[app.id]?.busy} onClick={() => checkPendingPayment(app)}>
                                {checks[app.id]?.busy ? "Checking…" : "Check payment status"}
                              </button>
                            )}
                          </div>
                        )}
                        {(() => {
                          const open = appointmentFor(app.id);
                          if (!["onsite_pending", "onsite_failed"].includes(app.status)) return null;
                          if (open?.status === "confirmed") {
                            return <div className="status-note">📅 On-site assessment: {describeSlot(open.scheduled_at, open.scheduled_end_date).local}</div>;
                          }
                          if (!open && appointments) {
                            const left = freeRounds(roundsUsedBy(appointments.filter(item => item.application_id === app.id))).length;
                            return <div className="status-note"><strong>{left ? "Waiting for CICOT to set the on-site date" : "All three on-site rounds have been used. Waiting for CICOT's decision"}</strong></div>;
                          }
                          const waiting = ["requested", "change_requested"].includes(open?.status);
                          if (!waiting) return null;
                          return (
                            <div className="status-note">
                              <strong>
                                {open.status === "requested"
                                  ? "Waiting for CICOT to confirm your on-site dates"
                                  : "Waiting for new on-site dates"}
                              </strong>
                            </div>
                          );
                        })()}
                        {(() => {
                          const reports = (app.application_reports ?? [])
                            .filter(report => report.sent_at)
                            .sort((a, b) => new Date(b.sent_at) - new Date(a.sent_at));
                          if (!reports.length) return null;
                          return (
                            <details className="dashboard-messages" open>
                              <summary>Reports</summary>
                              <div className="dashboard-messages-content">
                                {reports.map(report => <div key={report.id}><strong>{report.title || "Review report"}</strong><p>Sent {new Date(report.sent_at).toLocaleDateString("en-GB")}</p><Link to={`/report/${report.id}`}>View report</Link></div>)}
                              </div>
                            </details>
                          );
                        })()}
                      </td>
                      <td data-label="Last Updated">{new Date(app.updated_at).toLocaleDateString("en-GB")}</td>
                      <td data-label="Actions">
                        <div className="dashboard-actions">
                        {app.status === "draft" && (
                          <Link to={`/apply/${Math.min(app.current_step + 1, 6)}`}>Continue</Link>
                        )}
                        {app.status === "draft" && !(app.payments || []).some(p => ["successful", "pending"].includes(p.status)) && (
                          <button type="button" className="dashboard-delete" disabled={deletingId === app.id} onClick={() => deleteDraft(app)}>
                            {deletingId === app.id ? "Deleting…" : "Delete draft"}
                          </button>
                        )}
                        {["onsite_pending", "onsite_failed"].includes(app.status) && !todo.some(item => item.key === app.id) && (
                          appointmentFor(app.id)?.status === "confirmed"
                            ? <Link to={`/onsite/${app.id}?letter=1`}>Appointment letter</Link>
                            : <Link to={`/onsite/${app.id}`}>On-site date</Link>
                        )}
                        {(() => {
                          const certificate = currentCertificate(certificates, app.id, app.status);
                          return (
                            certificate && (
                              <Link to={`/certificate/${certificate.id}`}>
                                {certificate.kind === "full" ? "Certificate" : "Provisional certificate"}
                              </Link>
                            )
                          );
                        })()}
                        {(app.payments || []).some(p => p.status === "successful") && (
                          <Link to={`/receipt/${app.id}`}>Receipt</Link>
                        )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </Page>
  );
}
