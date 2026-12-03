// หน้าที่ของไฟล์นี้ แสดงแถบขั้นตอนของใบสมัคร และแผงตัดสินที่เห็นตลอดในหน้าตรวจใบสมัคร
import { FORM_TITLES } from "../../lib/reports";
import { decisionOptions, reviewStages } from "../../lib/reviewStages";
import { isPendingReview } from "../../lib/adminApi";

const MARKS = { done: "✓", failed: "✕", wait: "!" };

export function StageStepper({ app }) {
  return (
    <ol className="stage-steps" aria-label="Application progress">
      {reviewStages(app).map((step, index) => (
        <li key={step.key} className={`stage-step ${step.state}`} aria-current={step.state === "current" || step.state === "wait" ? "step" : undefined}>
          <span className="stage-mark">{MARKS[step.state] ?? index + 1}</span>
          <span>
            {step.label}
            {step.note && <small> · {step.note}</small>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function DecisionPanel({ app, reviewsState, unchecked, flagged, aiFound, aiPassed, onStatus, onGoToForm }) {
  const options = decisionOptions(app.status, { reviewsState, unchecked, aiFound, aiPassed, flagged, roundsUsed: app.roundsUsed });
  const pending = isPendingReview(app.status);
  const reason = options.find(item => item.locked)?.locked;

  return (
    <aside className="decision-panel" aria-label="Decision">
      <h3>Decision</h3>
      {pending && reviewsState === "ready" && (
        <p className="decision-progress">
          <b>
            {FORM_TITLES.length - unchecked.length} of {FORM_TITLES.length}
          </b>{" "}
          forms checked
        </p>
      )}
      {reason && (
        <p className="decision-reason" id="decision-reason">
          🔒 {reason}
        </p>
      )}
      {aiPassed && pending && unchecked.length > 0 && !flagged.length && <p className="decision-passed">✓ The AI check passed with no points, so a decision is possible without marking the forms.</p>}
      {aiFound && pending && unchecked.length > 0 && <p className="decision-note">The AI check found points to correct, so you can return the application now.</p>}
      {pending && reviewsState === "ready" && unchecked.length > 0 && (
        <button type="button" className="topbar-btn primary" onClick={() => onGoToForm(unchecked[0])}>
          Go to Form {unchecked[0]}
        </button>
      )}
      <div className="decision-buttons">
        {options.map(item => (
          <button
            key={`${item.to}:${item.label}`}
            type="button"
            className={`mf-btn mf-${item.tone}`}
            disabled={Boolean(item.locked)}
            aria-describedby={item.locked ? "decision-reason" : undefined}
            onClick={() => onStatus(app, item.to, item.options)}
          >
            {item.locked ? "🔒 " : ""}
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  );
}
