// หน้าที่ของไฟล์นี้ คำนวณว่าการตรวจ AI เหลืออีกกี่ไฟล์ และประมาณว่าอีกนานเท่าไร จากเวลาที่ไฟล์ก่อนหน้าใช้จริง
// ไม่ติดต่อฐานข้อมูล จึงทดสอบได้ตรง ๆ (tests/ai-progress.test.js)

// A longer silence than this between two files is a pause or a check left waiting, not time spent reading.
const IDLE_MS = 150_000;
// Fewer finished files than this say too little about the pace.
const ENOUGH = 3;

export function aiProgress(review, fileCount = 0) {
  const result = review?.result ?? {};
  // files that finished ahead of their turn wait in "buffered" until the ones before them are saved: they are checked too
  const docs = [...(result.documents ?? []), ...Object.values(result.buffered ?? {})];
  const total = result.total || fileCount;
  const checked = total ? Math.min(docs.length, total) : docs.length;
  const remaining = Math.max(0, total - checked);

  const started = Date.parse(review?.started_at ?? "");
  const times = docs.filter(doc => doc.at && !doc.reused && doc.at >= started).map(doc => doc.at).sort((a, b) => a - b);
  const gaps = times.map((at, index) => at - (index ? times[index - 1] : started)).filter(gap => gap <= IDLE_MS);
  const msLeft = remaining && gaps.length >= ENOUGH ? (gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length) * remaining : null;

  // after the last file the answers of the six forms are read, one form at a time
  const formsRead = Object.keys(result.formReads ?? {}).length;
  const readingForms = total > 0 && remaining === 0 && review?.status !== "done";

  return { total, checked, remaining, msLeft, formsRead, readingForms };
}

export function timeLeftText(msLeft) {
  if (msLeft === null) return "estimating time…";
  if (msLeft < 60_000) return "less than 1 min left";
  const minutes = Math.round(msLeft / 60_000);
  if (minutes < 60) return `about ${minutes} min left`;
  return `about ${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

// Between two rounds of the check nobody holds the work for a moment: a file finished this recently still counts as being checked.
const JUST_NOW_MS = 20_000;

// Where a check that is not finished stands, for the lists of applications. formCounts: how many files each of forms 1 to 6 has.
export function aiStage(review, formCounts, now = Date.now()) {
  if (review?.status !== "running" && review?.status !== "queued") return null;
  const progress = aiProgress(review, formCounts.reduce((sum, count) => sum + count, 0));
  // files are saved in order, so the first one without a saved result is the one the check is at
  const next = review.result?.documents?.length ?? 0;
  let seen = 0;
  let index = formCounts.findIndex(count => next < (seen += count));
  const reads = review.result?.formReads ?? {};
  if (index < 0 && progress.readingForms) index = formCounts.findIndex((_, position) => !reads[position + 1]);
  const lastAt = Math.max(0, ...[...(review.result?.documents ?? []), ...Object.values(reads)].map(item => (item.reused ? 0 : (item.at ?? 0))));
  const working = Date.parse(review.lease_until ?? "") > now || now - lastAt < JUST_NOW_MS;
  return { ...progress, form: index < 0 ? null : index + 1, state: review.paused_at ? "paused" : working ? "checking" : "waiting" };
}
