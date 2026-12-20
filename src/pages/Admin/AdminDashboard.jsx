// หน้าที่ของไฟล์นี้ สรุปจำนวนใบสมัคร สถานะ ค่าธรรมเนียม และงานตรวจที่กำลังทำ
import { useMemo } from "react";
import { isPendingReview, STATUS_LABEL } from "../../lib/adminApi";
import { onsiteStage } from "../../lib/onsite";
import { ViewApplicationButton, Badge, MONTHS, OnsiteStage, ProgressRow, Waiting } from "./AdminParts";
import AiStageTag, { useAiReviews } from "./AiStageTag";
import PendingPayments from "./PendingPayments";

const DAY = 86400000;
const TREND_MONTHS = 6;
const QUEUE_LIMIT = 8;
const EVENT_LIMIT = 8;
const COUNTRY_COLORS = ["var(--green-mid)", "var(--gold)", "#3498db", "#9b59b6", "#e67e22"];
const STATUS_COLORS = { pending: "#f39c12", correction: "#d97706", onsite: "#0e7490", onsite_failed: "#b45309", approved: "#1a7a45", rejected: "#e74c3c" };
const STATUS_ORDER = ["pending", "correction", "onsite", "onsite_failed", "approved", "rejected"];

const money = (currency, value) => `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const when = time =>
  new Date(time).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const isOnsite = app => app.status === "onsite" || app.status === "onsite_failed";

function summarise(apps) {
  const now = Date.now();
  const byStatus = Object.fromEntries(
    STATUS_ORDER.map(status => [status, apps.filter(a => status === "pending" ? isPendingReview(a.status) : a.status === status).length]),
  );

  const queue = apps
    .filter(a => isPendingReview(a.status) || (isOnsite(a) && onsiteStage(a.appointment).tone === "action"))
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .map(a => ({ ...a, waitingDays: Math.max(0, Math.floor((now - a.submittedAt) / DAY)) }));

  const revenueByCurrency = {};
  apps.forEach(a => {
    if (a.payment.paid)
      revenueByCurrency[a.payment.currency] = (revenueByCurrency[a.payment.currency] || 0) + a.payment.value;
  });
  const revenue = Object.entries(revenueByCurrency).map(([currency, value]) => money(currency, value));

  const decided = byStatus.approved + byStatus.rejected;
  const processed = apps.filter(a => a.processingDays !== null);

  const thisWeek = apps.filter(a => a.submittedAt >= now - 7 * DAY).length;
  const lastWeek = apps.filter(a => a.submittedAt >= now - 14 * DAY && a.submittedAt < now - 7 * DAY).length;

  const today = new Date();
  const trend = Array.from({ length: TREND_MONTHS }, (_, i) => {
    const first = new Date(today.getFullYear(), today.getMonth() - (TREND_MONTHS - 1 - i), 1);
    const next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
    return {
      label: MONTHS[first.getMonth()],
      current: i === TREND_MONTHS - 1,
      value: apps.filter(a => a.submittedAt >= first.getTime() && a.submittedAt < next.getTime()).length,
    };
  });

  const tally = {};
  apps.forEach(a => a.country && (tally[a.country] = (tally[a.country] || 0) + 1));
  const countries = Object.entries(tally)
    .sort((a, b) => b[1] - a[1])
    .slice(0, COUNTRY_COLORS.length);

  const events = apps
    .flatMap(a => [
      { id: `${a.id}-in`, time: a.submittedAt, icon: "📋", tone: "pending", text: `${a.org} submitted`, ref: a.ref },
      ...(a.reviewedAt
        ? [
            {
              id: `${a.id}-out`,
              time: a.reviewedAt,
              icon: { review: "🔍", correction: "✏️", onsite: "🏢", onsite_failed: "↩️", approved: "✅", rejected: "❌", pending: "🔄" }[a.status],
              tone: a.status,
              text: `${STATUS_LABEL[a.status]}`,
              ref: a.ref,
              org: a.org,
            },
          ]
        : []),
    ])
    .sort((a, b) => b.time - a.time)
    .slice(0, EVENT_LIMIT);

  return {
    byStatus,
    queue,
    revenue,
    paidCount: apps.filter(a => a.payment.paid).length,
    approvalRate: decided ? Math.round((byStatus.approved / decided) * 100) : null,
    averageDays: processed.length
      ? Math.round(processed.reduce((sum, a) => sum + a.processingDays, 0) / processed.length)
      : null,
    thisWeek,
    weekDelta: thisWeek - lastWeek,
    trend,
    countries,
    events,
  };
}

function Donut({ counts, total }) {
  let angle = 0;
  const segments = STATUS_ORDER.filter(status => counts[status]).map(status => {
    const start = angle;
    angle += (counts[status] / total) * 360;
    return `${STATUS_COLORS[status]} ${start}deg ${angle}deg`;
  });
  return (
    <div className="donut" style={{ background: total ? `conic-gradient(${segments.join(", ")})` : "#eceeec" }}>
      <div className="donut-center">
        <strong>{total}</strong>
        <span>{total === 1 ? "application" : "applications"}</span>
      </div>
    </div>
  );
}

export default function AdminDashboard({ apps, onView, onOpenQueue }) {
  const stats = useMemo(() => summarise(apps), [apps]);
  const { byStatus, queue, trend } = stats;
  const maxTrend = Math.max(...trend.map(t => t.value), 1);
  const oldest = queue[0]?.waitingDays ?? 0;
  const aiReviews = useAiReviews(queue.slice(0, QUEUE_LIMIT).map(app => app.id));

  return (
    <div className="view-panel active">
      <PendingPayments />
      <div className="tbl-card dashboard-queue">
        <div className="tbl-card-header">
          <h3>⚡ Needs your action · longest waiting first</h3>
          <div className="tbl-filters">
            {queue.length > QUEUE_LIMIT && (
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Showing {QUEUE_LIMIT} of {queue.length}
              </span>
            )}
            <button type="button" className="topbar-btn ghost" onClick={onOpenQueue}>
              Open work queue
            </button>
          </div>
        </div>
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Organisation</th>
                <th>Country</th>
                <th>Waiting</th>
                <th>Payment</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {queue.length === 0 ? (
                <tr>
                  <td colSpan="7">
                    <div className="tbl-no-data">All caught up! ✅</div>
                  </td>
                </tr>
              ) : (
                queue.slice(0, QUEUE_LIMIT).map(app => (
                  <tr key={app.id}>
                    <td>
                      <div className="tbl-ref">{app.ref}</div>
                    </td>
                    <td>
                      <div className="tbl-org">{app.org}</div>
                    </td>
                    <td style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>{app.country}</td>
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
                      <ViewApplicationButton app={app} onView={onView} label="Review" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card s-pending">
          <div className="stat-icon-box">⏳</div>
          <div>
            <div className="stat-num">{queue.length}</div>
            <div className="stat-label">Needs action</div>
            <div className="stat-delta" style={{ color: oldest >= 7 ? "#e74c3c" : "#f39c12" }}>
              {queue.length ? `Oldest waiting ${oldest} ${oldest === 1 ? "day" : "days"}` : "All caught up"}
            </div>
          </div>
        </div>

        <div className="stat-card s-total">
          <div className="stat-icon-box">📁</div>
          <div>
            <div className="stat-num">{apps.length}</div>
            <div className="stat-label">Total applications</div>
            <div className="stat-delta">
              {stats.weekDelta >= 0 ? "↑" : "↓"} {stats.thisWeek} this week
              {stats.weekDelta !== 0 && ` (${stats.weekDelta > 0 ? "+" : ""}${stats.weekDelta})`}
            </div>
          </div>
        </div>

        <div className="stat-card s-approved">
          <div className="stat-icon-box">💳</div>
          <div>
            <div className="stat-num stat-money">{stats.revenue.length ? stats.revenue.join(" + ") : "—"}</div>
            <div className="stat-label">Fees collected</div>
            <div className="stat-delta">
              {stats.paidCount} paid {stats.paidCount === 1 ? "application" : "applications"}
            </div>
          </div>
        </div>

        <div className="stat-card s-review">
          <div className="stat-icon-box">✅</div>
          <div>
            <div className="stat-num">{stats.approvalRate === null ? "—" : `${stats.approvalRate}%`}</div>
            <div className="stat-label">Approval rate</div>
            <div className="stat-delta" style={{ color: "#3498db" }}>
              {byStatus.approved} approved · {byStatus.rejected} rejected
            </div>
          </div>
        </div>

        <div className="stat-card s-rejected">
          <div className="stat-icon-box">⏱️</div>
          <div>
            <div className="stat-num">{stats.averageDays === null ? "—" : stats.averageDays}</div>
            <div className="stat-label">Avg. days to decide</div>
            <div className="stat-delta" style={{ color: "#e74c3c" }}>
              From payment to decision
            </div>
          </div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="chart-card">
          <h3>🧭 Status Breakdown</h3>
          <div className="donut-wrap">
            <Donut counts={byStatus} total={apps.length} />
            <div className="legend">
              {STATUS_ORDER.map(status => (
                <div className="legend-row" key={status}>
                  <span className="legend-dot" style={{ background: STATUS_COLORS[status] }} />
                  <span className="legend-name">{STATUS_LABEL[status]}</span>
                  <strong>{byStatus[status]}</strong>
                  <span className="legend-pct">
                    {apps.length ? `${Math.round((byStatus[status] / apps.length) * 100)}%` : "0%"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="chart-card">
          <h3>📈 Submissions · Last {TREND_MONTHS} Months</h3>
          <div className="bar-chart" style={{ height: 120 }}>
            {trend.map((month, index) => (
              <div className="bar-col" key={index}>
                <div className="bar-val" style={month.value ? undefined : { opacity: 0 }}>
                  {month.value}
                </div>
                <div
                  className="bar-fill"
                  style={{
                    height: (month.value / maxTrend) * 80,
                    background: month.current ? "var(--green-mid)" : "var(--green-light)",
                    opacity: month.value ? 1 : 0.2,
                  }}
                />
                <div className="bar-label">{month.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="chart-card">
          <h3>🌍 Applications by Country</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {stats.countries.length === 0 && (
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>No data yet.</p>
            )}
            {stats.countries.map(([country, count], index) => (
              <ProgressRow
                key={country}
                label={country}
                value={count}
                total={apps.length}
                color={COUNTRY_COLORS[index]}
                thin
              />
            ))}
          </div>
        </div>

        <div className="chart-card">
          <h3>🔔 Recent Activity</h3>
          <div className="activity-list">
            {stats.events.length === 0 && (
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>No activity yet.</p>
            )}
            {stats.events.map(event => (
              <div className="activity-item" key={event.id}>
                <div
                  className="act-dot"
                  style={{
                    background: { approved: "#d1f0e0", review: "#cff4fc", correction: "#ffe8cc", onsite: "#cffafe", onsite_failed: "#fde2c8", pending: "#fff3cd", rejected: "#f8d7da" }[
                      event.tone
                    ],
                  }}
                >
                  {event.icon}
                </div>
                <div>
                  <div className="act-text">
                    <strong>{event.ref}</strong> — {event.text}
                  </div>
                  <span className="act-time">
                    {when(event.time)}
                    {event.org ? ` · ${event.org}` : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

    </div>
  );
}
