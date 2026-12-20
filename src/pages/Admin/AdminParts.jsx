// หน้าที่ของไฟล์นี้ รวมองค์ประกอบแสดงข้อมูลที่หลายหน้าของแอดมินใช้ร่วมกัน
import { isPendingReview, STATUS_LABEL } from "../../lib/adminApi";
import AiStageTag, { useAiReviews } from "./AiStageTag";
import { onsiteStage } from "../../lib/onsite";
import { bucketOf } from "../../lib/workQueue";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_BAR_HEIGHT = 100;

const STATUS_BADGE = {
  pending: "badge-pending",
  review: "badge-pending",
  correction: "badge-correction",
  onsite: "badge-onsite",
  onsite_failed: "badge-onsite-failed",
  approved: "badge-approved",
  rejected: "badge-rejected",
};

export function Badge({ status }) {
  return <span className={`badge ${STATUS_BADGE[status]}`}>{STATUS_LABEL[status]}</span>;
}

// Under the status badge: what the on-site stage is waiting for, and who has to act.
export function OnsiteStage({ app }) {
  if (app.status !== "onsite" && app.status !== "onsite_failed") return null;
  const { label, tone } = onsiteStage(app.appointment);
  return <div className={`stage-pill stage-${tone}`}>{label}</div>;
}

export function ViewApplicationButton({ app, onView, label = "View" }) {
  return (
    <button type="button" className="act-btn act-view" onClick={() => onView(app)}>
      {label}
    </button>
  );
}

const DAY = 86400000;
const waitClass = days => (days >= 7 ? "wait-late" : days >= 3 ? "wait-warn" : "wait-ok");

// How long ago an unfinished application was sent in; for a decided one, the date it was sent in.
export function Waiting({ app }) {
  if (app.status === "approved" || app.status === "rejected") return <span className="queue-sub">{app.submitted}</span>;
  const days = Math.max(0, Math.floor((Date.now() - app.submittedAt) / DAY));
  return (
    <span className={`wait-badge ${waitClass(days)}`} title={`Submitted ${app.submitted}`}>
      {days === 0 ? "Today" : `${days} d`}
    </span>
  );
}

export function BarChart({ data, height }) {
  const max = Math.max(...data, 1);
  const currentMonth = new Date().getMonth();
  return (
    <div className="bar-chart" style={height ? { height } : undefined}>
      {data.map((value, index) => (
        <div className="bar-col" key={MONTHS[index]}>
          <div className="bar-val" style={value ? undefined : { opacity: 0 }}>
            {value}
          </div>
          <div
            className="bar-fill"
            style={{
              height: (value / max) * MAX_BAR_HEIGHT,
              background: index === currentMonth ? "var(--green-mid)" : "var(--green-light)",
              opacity: value ? 1 : 0.2,
            }}
          />
          <div className="bar-label">{MONTHS[index]}</div>
        </div>
      ))}
    </div>
  );
}

export function ProgressRow({ label, value, total, color, thin, display = value }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4, fontSize: "0.8rem" }}>
        <span>{label}</span>
        <strong>{display}</strong>
      </div>
      <div style={{ height: thin ? 5 : 6, background: "#f0f0f0", borderRadius: 100 }}>
        <div
          style={{
            width: `${total ? (value / total) * 100 : 0}%`,
            height: "100%",
            background: color,
            borderRadius: 100,
          }}
        />
      </div>
    </div>
  );
}

export function AppTable({ apps, onView, empty = "No applications found", showOwners = false, myId }) {
  const aiReviews = useAiReviews(apps.filter(app => isPendingReview(app.status)).map(app => app.id));
  return (
    <div className="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th>Application</th>
            <th>Country</th>
            <th>Waiting</th>
            <th>Payment</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {apps.length === 0 ? (
            <tr>
              <td colSpan="6">
                <div className="tbl-no-data">
                  <div className="no-icon">📭</div>
                  {empty}
                </div>
              </td>
            </tr>
          ) : (
            apps.map(app => (
              <tr key={app.id}>
                <td>
                  <div className="tbl-org">
                    {app.org}
                    {app.noteCount > 0 && (
                      <span className="note-count" title={`Latest note: ${app.latestNote?.body ?? ""}`}>
                        📝 {app.noteCount}
                      </span>
                    )}
                  </div>
                  <div className="queue-sub">{[app.ref, app.type, app.contact].filter(Boolean).join(" · ")}</div>
                  {showOwners && app.ownerId && (
                    <div className={`owner-tag${app.ownerId === myId ? " mine" : ""}`} title={app.ownerEmail}>👤 {app.ownerId === myId ? "You" : app.ownerName}</div>
                  )}
                </td>
                <td>
                  <div className="tbl-country">🌍 {app.country}</div>
                </td>
                <td>
                  <Waiting app={app} />
                </td>
                <td
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: app.payment.paid ? "var(--green-mid)" : "#c0392b",
                  }}
                >
                  {app.payment.label}
                </td>
                <td>
                  <Badge status={app.status} />
                  <OnsiteStage app={app} />
                  <AiStageTag app={app} review={aiReviews[app.id]} />
                </td>
                <td>
                  <ViewApplicationButton app={app} onView={onView} label={bucketOf(app, onsiteStage) === "action" ? "Review" : "View"} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
