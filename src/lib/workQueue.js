// หน้าที่ของไฟล์นี้ แบ่งใบสมัครในคิวงานตามว่าใครต้องลงมือ และกรองกับเรียงรายการ
// One work queue instead of a menu per status. stageOf is onsiteStage (lib/onsite): during the on-site stage it tells who has to act.

export const BUCKETS = [
  { key: "action", label: "Needs your action" },
  { key: "waiting", label: "Waiting" },
  { key: "finished", label: "Finished" },
  { key: "all", label: "All" },
];

export function bucketOf(app, stageOf) {
  if (app.status === "pending" || app.status === "review") return "action";
  if (app.status === "approved" || app.status === "rejected") return "finished";
  if ((app.status === "onsite" || app.status === "onsite_failed") && stageOf(app.appointment).tone === "action") return "action";
  return "waiting";
}

export const countBuckets = (apps, stageOf) =>
  apps.reduce(
    (counts, app) => ({ ...counts, [bucketOf(app, stageOf)]: counts[bucketOf(app, stageOf)] + 1 }),
    { action: 0, waiting: 0, finished: 0, all: apps.length },
  );

// status "" means every status of the bucket; "pending" covers both submitted and under review.
const hasStatus = (app, status) => !status || (status === "pending" ? app.status === "pending" || app.status === "review" : app.status === status);

// Unfinished work is listed longest waiting first, the rest newest first.
export function queueRows(apps, { bucket, status = "", search = "" }, stageOf) {
  const text = search.trim().toLowerCase();
  const oldestFirst = bucket === "action" || bucket === "waiting";
  return apps
    .filter(app => bucket === "all" || bucketOf(app, stageOf) === bucket)
    .filter(app => hasStatus(app, status))
    .filter(app => !text || [app.ref, app.org, app.country, app.contact].some(field => String(field ?? "").toLowerCase().includes(text)))
    .sort((a, b) => (oldestFirst ? a.submittedAt - b.submittedAt : b.submittedAt - a.submittedAt));
}
