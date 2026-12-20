// หน้าที่ของไฟล์นี้ คิวตรวจ AI ทีละใบ: หน้าเลือกใบก่อนรัน การเดินคิว และการ์ดแสดงความคืบหน้า
import { useEffect, useRef, useState } from "react";
import { fetchApplications, fetchLatestAiReview } from "../../lib/adminApi";
import { checkApplicationForBatch } from "../../lib/aiBatch";
import { uploadsOf } from "../../lib/aiFindings";
import { minutesLeft, moveToFront, planQueue } from "../../lib/aiQueue";

const PROGRESS_MS = 5000;
const PHASE = { eligibility: "starting", waiting: "waiting for the AI", checking: "checking", reports: "saving reports" };

// The queue lives in this page: one application at a time, so one AI server is not asked to read everything at once.
export function useAiQueue() {
  const [batch, setBatch] = useState(null);
  const control = useRef({ pending: [], stop: false, running: false });

  // options.after: an administrator confirmed another check of the one application given
  async function run(apps, options) {
    if (control.current.running) return;
    const queue = { pending: [...apps], stop: false, running: true };
    control.current = queue;
    setBatch({ running: true, apps, pending: queue.pending, active: {}, results: [], startedAt: Date.now(), filesDone: 0, stopping: false });

    while (queue.pending.length && !queue.stop) {
      const app = queue.pending.shift();
      const startedAt = Date.now();
      setBatch(current => ({ ...current, pending: [...queue.pending], active: { [app.id]: { app, phase: "eligibility", startedAt } }, filesDone: 0 }));
      const setPhase = phase => setBatch(current => (current.active[app.id] ? { ...current, active: { [app.id]: { app, phase, startedAt } } } : current));
      let outcome;
      try {
        outcome = await checkApplicationForBatch(app, setPhase, options);
      } catch (error) {
        outcome = { state: "failed", message: error.message };
      }
      // a failure is noted and the queue goes on with the next application
      setBatch(current => ({ ...current, active: {}, filesDone: 0, results: [...current.results, { app, ...outcome }] }));
    }

    queue.running = false;
    setBatch(current => ({ ...current, running: false, pending: [...queue.pending], active: {} }));
  }

  // how far the application being checked is: the saved review says how many of its files are done
  const activeId = batch ? Object.keys(batch.active)[0] : undefined;
  const activeStart = activeId ? batch.active[activeId].startedAt : 0;
  useEffect(() => {
    if (!activeId) return;
    let alive = true;
    const timer = setInterval(async () => {
      const { review } = await fetchLatestAiReview(activeId);
      // the finished review of an earlier run says nothing about this one
      const old = review?.status === "done" && Date.parse(review.finished_at) < activeStart;
      const filesDone = old ? 0 : (review?.result?.documents?.length ?? 0);
      const reading = !old && review?.status === "running";
      // the first call to the AI service returns only after a whole slice of work, so the saved review tells earlier that it is checking
      if (alive) setBatch(current => {
        const item = current.active[activeId];
        if (!item) return current;
        const phase = item.phase === "eligibility" && (reading || filesDone > 0) ? "checking" : item.phase;
        return { ...current, filesDone, active: { [activeId]: { ...item, phase } } };
      });
    }, PROGRESS_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [activeId, activeStart]);

  // closing or reloading the page ends the queue, so the browser asks first
  const running = Boolean(batch?.running);
  useEffect(() => {
    if (!running) return;
    const warn = event => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  return {
    batch,
    run,
    checkNext(id) {
      control.current.pending = moveToFront(control.current.pending, id);
      setBatch(current => ({ ...current, pending: [...control.current.pending] }));
    },
    stopAfterCurrent() {
      control.current.stop = true;
      setBatch(current => ({ ...current, stopping: true }));
    },
  };
}

// Shown before anything runs: what would be checked, with the choice to leave applications out.
export function AiQueueDialog({ onStart, onClose }) {
  const dialog = useRef(null);
  const [rows, setRows] = useState(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const node = dialog.current;
    if (!node.open) node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const apps = await fetchApplications();
      const reviews = {};
      await Promise.all(apps.map(async app => (reviews[app.id] = (await fetchLatestAiReview(app.id)).review)));
      if (alive) setRows(planQueue(apps, reviews));
    })().catch(error => alive && setProblem(error.message));
    return () => {
      alive = false;
    };
  }, []);

  const selected = (rows ?? []).filter(row => row.selected);
  const files = selected.reduce((sum, row) => sum + row.files, 0);
  const toggle = id => setRows(current => current.map(row => (row.app.id === id ? { ...row, selected: !row.selected } : row)));

  return (
    <dialog
      ref={dialog}
      className="ai-queue-dialog"
      aria-labelledby="ai-queue-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <h3 id="ai-queue-title">Run AI check</h3>
      <p className="ai-queue-help">Applications are checked one at a time, longest waiting first. Keep this page open until the queue is finished.</p>

      {problem && <p role="alert">Could not prepare the list: {problem}</p>}
      {!rows && !problem && <p role="status">Looking for applications…</p>}
      {rows?.length === 0 && <p>No application is waiting for review.</p>}

      {rows?.length > 0 && (
        <ul className="ai-queue-list">
          {rows.map(row => (
            <li key={row.app.id}>
              <label>
                <input type="checkbox" checked={row.selected} onChange={() => toggle(row.app.id)} />
                <span className="ai-queue-name">
                  <strong>{row.app.org}</strong>
                  <small>
                    {row.app.ref} · submitted {row.app.submitted}
                  </small>
                </span>
                <span className={`ai-queue-state ${row.state}`}>{row.label}</span>
                <span className="ai-queue-files">{row.files} files</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="ai-queue-foot">
        <span>
          {selected.length} application(s) · {files} files
        </span>
        <button type="button" className="topbar-btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="topbar-btn primary" disabled={!selected.length} onClick={() => onStart(selected.map(row => row.app))}>
          Start checking
        </button>
      </div>
    </dialog>
  );
}

export function AiBatchStatus({ batch, onOpen, onCheckNext, onStop, onRetry }) {
  const checked = batch.results.filter(result => result.state === "done" || result.state === "report_error").length;
  const skipped = batch.results.filter(result => result.state === "skipped").length;
  const issues = batch.results.filter(result => result.message);
  const failed = batch.results.filter(result => result.state === "failed");
  const needsAttention = issues.length > 0;
  const title = batch.running ? "AI check in progress" : needsAttention ? "AI check needs attention" : batch.pending.length ? "AI check stopped" : "AI check finished";

  const total = batch.apps.length;
  const active = Object.values(batch.active)[0];
  const filesTotal = batch.apps.reduce((sum, app) => sum + uploadsOf(app).length, 0);
  const filesDone = batch.results.reduce((sum, result) => sum + uploadsOf(result.app).length, 0) + batch.filesDone;
  const left = minutesLeft(Date.now() - batch.startedAt, filesDone, filesTotal);

  const description = batch.running
    ? active
      ? `Application ${batch.results.length + 1} of ${total}: ${active.app.ref} (${PHASE[active.phase] ?? active.phase}) · file ${filesDone} of ${filesTotal}${left ? ` · about ${left} min left` : ""}`
      : "Starting…"
    : total > 0
      ? `${checked} checked · ${skipped} skipped${batch.pending.length ? ` · ${batch.pending.length} not started` : ""}`
      : "No applications need an AI check.";

  return (
    <div className={`ai-batch-card${needsAttention ? " ai-batch-attention" : ""}`}>
      <div className="ai-batch-header">
        <span className="ai-batch-icon" aria-hidden="true">
          {batch.running ? <span className="ai-check-spinner" /> : needsAttention ? "!" : "✓"}
        </span>
        <div className="ai-batch-copy" role="status">
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
        {batch.running && batch.pending.length > 0 && (
          <button type="button" className="topbar-btn ghost" disabled={batch.stopping} onClick={onStop}>
            {batch.stopping ? "Stopping after this one…" : "Stop after this one"}
          </button>
        )}
        {!batch.running && failed.length > 0 && (
          <button type="button" className="topbar-btn primary" onClick={() => onRetry(failed.map(result => result.app), { retry: true })}>
            Try the failed again ({failed.length})
          </button>
        )}
      </div>
      {batch.running && filesTotal > 0 && <progress className="ai-batch-progress" aria-label="Files processed" value={filesDone} max={filesTotal} />}
      {batch.running && batch.pending.length > 0 && !batch.stopping && (
        <ol className="ai-batch-issues">
          {batch.pending.map((app, index) => (
            <li key={app.id}>
              <span>
                {index + 1}. {app.ref} · {app.org}
              </span>
              {index > 0 && (
                <button type="button" className="topbar-btn ghost" onClick={() => onCheckNext(app.id)}>
                  Check next
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {issues.length > 0 && (
        <ul className="ai-batch-issues">
          {issues.map(result => (
            <li key={result.app.id}>
              <button type="button" className="topbar-btn ghost" onClick={() => onOpen(result.app.id)}>
                {result.app.ref}
              </button>
              <span>{result.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
