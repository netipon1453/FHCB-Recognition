// หน้าที่ของไฟล์นี้ รวบรวมรายงานเพื่อค้นหาและเปิดเอกสารที่เกี่ยวข้อง
import { useMemo, useState } from "react";
import { FORM_TITLES } from "../../lib/reports";
import { isPendingReview } from "../../lib/adminApi";
import { MONTHS } from "./AdminParts";
import "./AdminReports.css";

const calendarMonth = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "numeric", timeZone: "Asia/Bangkok" });
const number = new Intl.NumberFormat("en-GB");
const STATUSES = [
  ["pending", "Pending review", "#b68a38"],
  ["correction", "Needs correction", "#c76537"],
  ["onsite", "On-site pending", "#2e7b86"],
  ["onsite_failed", "On-site failed", "#9b553b"],
  ["approved", "Approved", "#157354"],
  ["rejected", "Rejected", "#9d4757"],
];

function monthOf(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  const parts = calendarMonth.formatToParts(timestamp);
  return {
    year: Number(parts.find(part => part.type === "year").value),
    month: Number(parts.find(part => part.type === "month").value) - 1,
  };
}

export default function AdminReports({ apps, onExport }) {
  const currentYear = monthOf(Date.now()).year;
  const [year, setYear] = useState(currentYear);
  const dated = useMemo(() => apps.flatMap(app => {
    const date = monthOf(app.submittedAt);
    return date ? [{ app, ...date }] : [];
  }), [apps]);
  const years = [...new Set([currentYear, year, ...dated.map(entry => entry.year)])].sort((a, b) => b - a);
  const entries = dated.filter(entry => entry.year === year);
  const selected = entries.map(entry => entry.app);
  const total = selected.length;
  const statusCounts = Object.fromEntries(STATUSES.map(([status]) => [status, 0]));
  const months = Array(12).fill(0);
  for (const { app, month } of entries) {
    months[month]++;
    const status = isPendingReview(app.status) ? "pending" : app.status;
    if (Object.hasOwn(statusCounts, status)) statusCounts[status]++;
  }

  const decided = selected.filter(app => app.status === "approved" || app.status === "rejected");
  const timed = decided.filter(app => Number.isFinite(app.processingDays));
  const average = timed.length ? Math.round(timed.reduce((sum, app) => sum + app.processingDays, 0) / timed.length) : null;
  const rate = decided.length ? Math.round(statusCounts.approved / decided.length * 100) : null;
  const peak = Math.max(1, ...months);
  const metrics = [
    ["Applications received", number.format(total), `Submitted in ${year}`],
    ["Pending review", number.format(statusCounts.pending), "Current status"],
    ["Approval rate", rate === null ? "—" : `${rate}%`, `${number.format(statusCounts.approved)} approved of ${number.format(decided.length)} decided`],
    ["Average time to decision", average === null ? "—" : `${number.format(average)} d`, `Based on ${number.format(timed.length)} decisions`],
  ];

  return (
    <div className="view-panel active analytics-page">
      <div className="analytics-toolbar">
        <p>Applications grouped by submission year.</p>
        <div className="analytics-controls">
          <label htmlFor="analytics-year">Submission year</label>
          <select id="analytics-year" value={year} onChange={event => setYear(Number(event.target.value))}>
            {years.map(value => <option key={value}>{value}</option>)}
          </select>
          <button type="button" className="topbar-btn primary" onClick={() => onExport(selected)} disabled={!total}>
            Export CSV
          </button>
        </div>
      </div>

      <dl className="analytics-metrics">
        {metrics.map(([label, value, detail]) => (
          <div className="analytics-metric" key={label}>
            <dt>{label}</dt>
            <dd className="analytics-value">{value}</dd>
            <dd className="analytics-metric-detail">{detail}</dd>
          </div>
        ))}
      </dl>

      <div className="analytics-grid">
        <section className="analytics-card">
          <h2>Monthly submissions</h2>
          {total ? (
            <div className="analytics-chart-scroll">
              <ol className="analytics-chart" aria-label={`Monthly application counts for ${year}`}>
                {months.map((count, month) => (
                  <li key={month} aria-label={`${MONTHS[month]}: ${count}`}>
                    <div className="analytics-bar-slot" aria-hidden="true">
                      <div className="analytics-bar" style={{ "--bar-height": `${count / peak * 100}%` }}>
                        <span>{count}</span>
                      </div>
                    </div>
                    <span aria-hidden="true">{MONTHS[month]}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : <p className="analytics-empty">No applications were submitted in {year}.</p>}
        </section>

        <section className="analytics-card">
          <h2>Current status</h2>
          <ul className="analytics-breakdown">
            {STATUSES.map(([status, label, color]) => (
              <li key={status}>
                <span className="analytics-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                <span>{label}</span>
                <strong>{number.format(statusCounts[status])}</strong>
              </li>
            ))}
          </ul>
        </section>

        <section className="analytics-card analytics-coverage">
          <h2>Form coverage</h2>
          <p>Applications with data saved in each form.</p>
          <div className="analytics-form-grid">
            {FORM_TITLES.map((title, index) => {
              const count = selected.filter(app => app.forms?.[index]).length;
              return (
                <div className="analytics-form" key={title}>
                  <div><span>{title}</span><strong>{number.format(count)} / {number.format(total)}</strong></div>
                  <progress value={count} max={total || 1} aria-label={title} />
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
