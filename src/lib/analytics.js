// หน้าที่ของไฟล์นี้ คำนวณตัวเลขของหน้า Reports & Analytics จากรายการใบสมัคร (ไม่ติดต่อฐานข้อมูล จึงทดสอบได้ตรง ๆ)

// Years and months are those of the office in Thailand, wherever the browser is.
const calendar = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "numeric", timeZone: "Asia/Bangkok" });

export function monthOf(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  const parts = calendar.formatToParts(timestamp);
  const value = type => Number(parts.find(part => part.type === type).value);
  return { year: value("year"), month: value("month") - 1 };
}

export const STATUS_ROWS = [
  ["pending", "Pending review"],
  ["correction", "Needs correction"],
  ["onsite", "On-site pending"],
  ["onsite_failed", "On-site failed"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
];

const isDecided = app => app.status === "approved" || app.status === "rejected";
const yearOfSubmission = app => monthOf(app.submittedAt)?.year ?? null;
const countryOf = app => app.country?.trim() || "Not stated";

export const yearsOf = (apps, currentYear) =>
  [...new Set([currentYear, ...apps.map(yearOfSubmission).filter(year => year !== null)])].sort((a, b) => b - a);

export const countriesOf = apps => [...new Set(apps.map(countryOf))].sort((a, b) => a.localeCompare(b));

// The largest groups first; whatever does not fit is added up as "Other".
export function ranking(values, limit = 5) {
  const counts = new Map();
  values.forEach(value => counts.set(value, (counts.get(value) ?? 0) + 1));
  const sorted = [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit - 1);
  return [...sorted.slice(0, limit - 1), { label: `Other (${rest.length})`, count: rest.reduce((sum, row) => sum + row.count, 0) }];
}

function feesOf(apps) {
  const totals = new Map();
  apps.forEach(app => {
    if (!app.payment?.paid) return;
    totals.set(app.payment.currency, (totals.get(app.payment.currency) ?? 0) + app.payment.value);
  });
  return [...totals].map(([currency, value]) => ({ currency, value })).sort((a, b) => b.value - a.value);
}

function onsiteOf(apps) {
  const result = { entered: 0, passed: 0, failed: 0, open: 0, closed: 0 };
  apps.forEach(app => {
    const onsiteNow = app.status === "onsite" || app.status === "onsite_failed";
    if (!app.inspection?.rounds && !onsiteNow) return;
    result.entered++;
    const outcome = app.inspection?.last?.result;
    if (outcome === "pass") result.passed++;
    else if (outcome === "fail") result.failed++;
    else if (onsiteNow) result.open++;
    else result.closed++;
  });
  return result;
}

// Who looks after what. apps carry ownerId (see withOwners in lib/team).
function workloadOf(apps, admins) {
  const rows = new Map(admins.map(admin => [admin.user_id, { id: admin.user_id, open: 0, finished: 0 }]));
  const nobody = { id: null, open: 0, finished: 0 };
  apps.forEach(app => {
    const row = rows.get(app.ownerId) ?? nobody;
    row[isDecided(app) ? "finished" : "open"]++;
  });
  return [...rows.values(), nobody];
}

// year and country narrow the applications down; country "" means every country. The monthly "decided" series counts the decisions
// made in that year, whenever the application came in.
export function summarize(apps, { year, country = "", admins = [] }) {
  const inCountry = country ? apps.filter(app => countryOf(app) === country) : apps;
  const selected = inCountry.filter(app => yearOfSubmission(app) === year);
  const previous = inCountry.filter(app => yearOfSubmission(app) === year - 1).length;

  const decided = selected.filter(isDecided);
  const approved = decided.filter(app => app.status === "approved").length;
  const durations = decided.filter(app => Number.isFinite(app.reviewedAt) && Number.isFinite(app.submittedAt)).map(app => Math.max(0, app.reviewedAt - app.submittedAt));

  const months = Array.from({ length: 12 }, () => ({ received: 0, decided: 0 }));
  selected.forEach(app => months[monthOf(app.submittedAt).month].received++);
  inCountry.filter(isDecided).forEach(app => {
    const when = monthOf(app.reviewedAt);
    if (when?.year === year) months[when.month].decided++;
  });

  const status = STATUS_ROWS.map(([key, label]) => ({
    key,
    label,
    count: selected.filter(app => (app.status === "review" ? "pending" : app.status) === key).length,
  }));

  return {
    selected,
    total: selected.length,
    previous,
    fees: feesOf(selected),
    paid: selected.filter(app => app.payment?.paid).length,
    approved,
    decided: decided.length,
    approvalRate: decided.length ? Math.round((approved / decided.length) * 100) : null,
    averageDecisionMs: durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null,
    timed: durations.length,
    months,
    status,
    countries: ranking(selected.map(countryOf)),
    types: ranking(selected.map(app => app.type?.trim() || "Not stated")),
    onsite: onsiteOf(selected),
    workload: admins.length ? workloadOf(selected, admins) : [],
  };
}

// "Same day" decisions would read as 0 days, so short times are given in hours or minutes.
export function duration(ms) {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const minutes = ms / 60000;
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} days`;
}
