// หน้าที่ของไฟล์นี้ วางแผนคิวตรวจ AI ทีละใบ: ใบไหนต้องตรวจ เรียงลำดับ ดันคิว และประมาณเวลาที่เหลือ
import { isReviewCurrent, uploadsOf } from "./aiFindings.js";

// One row per application waiting for review, longest waiting first. reviews: { applicationId: latest AI review or null }.
// Applications whose finished check still covers what was submitted are not selected: checking them again is a choice.
export function planQueue(apps, reviews) {
  return apps
    .filter(app => app.status === "pending" || app.status === "review")
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .map(app => {
      const review = reviews[app.id] ?? null;
      const files = uploadsOf(app).length;
      const done = Math.min(files, review?.result?.documents?.length ?? 0);
      let state = "new";
      let label = "Not checked yet";
      if (isReviewCurrent(review, app)) {
        state = "current";
        label = "Already checked";
      } else if (review?.status === "done") {
        label = "Sent again since the last check";
      } else if (review?.status === "failed") {
        label = "The last check stopped";
      } else if (review) {
        label = `Partly checked · ${done} of ${files} files`;
      }
      return { app, files, state, label, selected: state !== "current" };
    });
}

export function moveToFront(list, id) {
  const index = list.findIndex(app => app.id === id);
  return index > 0 ? [list[index], ...list.slice(0, index), ...list.slice(index + 1)] : list;
}

// Minutes left at the speed so far, or null while there is too little to go on.
export function minutesLeft(elapsedMs, done, total) {
  if (done < 3 || total <= done) return null;
  return Math.max(1, Math.round(((elapsedMs / done) * (total - done)) / 60000));
}

// A check that goes on without saving a single further file is stuck (for example the server function is cut off on the same
// large file every time). A saved review tells how far it is; this answers whether nothing has moved for too long.
export const STALL_MS = 10 * 60 * 1000;

// Forms whose answers have been read count too: they are read after the last file.
export const savedFiles = review => (review?.result?.documents?.length ?? 0) + Object.keys(review?.result?.buffered ?? {}).length + Object.keys(review?.result?.formReads ?? {}).length;

export function createStallWatch(limit = STALL_MS) {
  let most = -1;
  let since = 0;
  return (done, now = Date.now()) => {
    if (done > most) {
      most = done;
      since = now;
    }
    return now - since >= limit;
  };
}
