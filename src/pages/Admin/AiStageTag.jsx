// หน้าที่ของไฟล์นี้ บอกในรายการใบสมัครว่า AI กำลังตรวจใบไหน อยู่ที่ฟอร์มใด และเหลืออีกกี่ไฟล์
import { useEffect, useState } from "react";
import { aiStage, timeLeftText } from "../../lib/aiProgress";
import { FORM_TITLES } from "../../lib/reports";
import { supabase } from "../../lib/supabase";

const EVERY_MS = 5000;
const STATE = { checking: "AI checking", paused: "AI check paused at", waiting: "AI check waiting to continue at" };

// The unfinished checks of the listed applications, read from the database: it shows checks started in any page or by anyone.
export function useAiReviews(applicationIds) {
  const [reviews, setReviews] = useState({});
  const key = applicationIds.join(",");
  useEffect(() => {
    if (!key) return;
    let alive = true;
    async function load() {
      const { data, error } = await supabase
        .from("ai_reviews")
        .select("application_id, status, started_at, paused_at, lease_until, result")
        .in("application_id", key.split(","))
        .in("status", ["queued", "running"]);
      if (alive && !error) setReviews(Object.fromEntries(data.map(review => [review.application_id, review])));
    }
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key]);
  return reviews;
}

export default function AiStageTag({ app, review }) {
  const stage = aiStage(review, [1, 2, 3, 4, 5, 6].map(no => app.data?.[`f${no}`]?.uploads?.length ?? 0));
  if (!stage) return null;
  const title = stage.form ? (FORM_TITLES[stage.form - 1] ?? `Form ${stage.form}`) : "the final summary";
  const where = stage.readingForms && stage.form ? `${title} (answers with files)` : title;
  return (
    <div className={`ai-stage ${stage.state}`} role="status">
      <strong>
        🤖 {STATE[stage.state]} {where}
      </strong>
      <span>
        {stage.checked} of {stage.total} files · {stage.readingForms ? `form answers ${stage.formsRead} of 6 read` : `${stage.remaining} remaining`}
        {stage.state === "checking" && stage.remaining > 0 ? ` · ${timeLeftText(stage.msLeft)}` : ""}
      </span>
    </div>
  );
}
