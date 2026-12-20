// หน้าที่ของไฟล์นี้ เลือกใบสมัครที่เข้าตรวจได้และเดินงานตรวจต่อเป็นรอบจนจบหรือพบข้อผิดพลาด
import { controlAiReview, fetchLatestAiReview, isPendingReview, runAiReview } from "./adminApi";
import { createStallWatch, savedFiles, STALL_MS } from "./aiQueue";
import { createAiDraftReport, createAiFormDrafts } from "./reports";

export function aiBatchCandidates(apps) {
  return apps.filter(app => isPendingReview(app.status));
}

export async function checkApplicationForBatch(app, onProgress, { after, retry } = {}) {
  let repeatOf = after;
  // trying a broken-off check again also works when it was a repeat of a completed one
  if (retry) {
    const { review } = await fetchLatestAiReview(app.id);
    if (review?.status === "failed") repeatOf = review.id;
  }
  let outcome;
  let hiccups = 0;
  const stalled = createStallWatch();
  do {
    outcome = await runAiReview(app.id, repeatOf);
    // sent only until the service has answered: from then on the new check exists, and if it is stopped it must stay stopped
    if (!(outcome.state === "error" && outcome.retryable)) repeatOf = undefined;
    // A call that was cut off (the service closes a long request, or the connection dropped) is not the end of the check: what was
    // already checked is saved, so ask again a few times before giving up.
    if (outcome.state === "error" && outcome.retryable && hiccups < 5) {
      hiccups++;
      onProgress?.("waiting");
      await new Promise(resolve => setTimeout(resolve, 5000));
      outcome = { state: "more", busy: false };
      continue;
    }
    if (outcome.state === "more") {
      hiccups = 0;
      onProgress?.(outcome.busy ? "waiting" : "checking");
    }
    if (outcome.state === "more" && outcome.busy) {
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
    // without this a check that never gets further would say "in progress" for as long as the page is open
    if (outcome.state === "more") {
      const { review } = await fetchLatestAiReview(app.id);
      if (review && stalled(savedFiles(review))) {
        await controlAiReview(app.id, "pause");
        return {
          state: "failed",
          message: `No progress for ${STALL_MS / 60000} minutes (stopped at ${Math.min(savedFiles(review), review.result?.total ?? Infinity)} of ${review.result?.total ?? "?"} files), so the check was paused. See the ai-review log in Supabase, then press Resume in the AI Check tab.`,
        };
      }
    }
  } while (outcome.state === "more");

  if (outcome.state === "skipped") return outcome;
  if (outcome.state === "paused" || outcome.state === "stopped") {
    return { state: outcome.state, message: outcome.state === "paused" ? "The check is paused. Resume it from the AI Check tab." : "The check was stopped." };
  }
  if (outcome.state !== "done") return { state: "failed", message: outcome.message };

  onProgress?.("reports");
  const { review } = await fetchLatestAiReview(app.id, outcome.reviewId);
  if (review?.status !== "done") return { state: "failed", message: "Could not load the completed AI check." };
  const [overall, forms] = await Promise.all([
    createAiDraftReport(app, review),
    createAiFormDrafts(app, review),
  ]);
  if (!overall.report || forms.failed) {
    return { state: "report_error", message: "The AI check finished. Use latest AI check in Report to save any missing drafts." };
  }
  return { state: "done" };
}
