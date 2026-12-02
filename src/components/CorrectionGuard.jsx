// หน้าที่ของไฟล์นี้ ตรวจว่าใบสมัครอยู่ในขั้นตอนแก้ไขก่อนเปิดหน้าที่ใช้ส่งข้อมูลแก้ไข
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { fetchCorrectionRequest } from "../lib/corrections";
import { draft } from "../lib/draft";
import { supabase } from "../lib/supabase";

// While an application is being corrected, only the forms the administrator asked about can be opened. Any other form sends the
// applicant back to the correction page, which lists what is left to do.
export default function CorrectionGuard({ step, children }) {
  const [state, setState] = useState({ loading: true, redirect: null });

  useEffect(() => {
    let cancelled = false;
    async function check() {
      const id = draft.id;
      if (!id) return { redirect: null };
      const { data } = await supabase.from("fhcb_applications").select("status").eq("id", id).maybeSingle();
      if (data?.status !== "needs_correction") return { redirect: null };
      const { forms, full } = await fetchCorrectionRequest(id);
      return { redirect: full || forms.includes(`form${step}`) ? null : `/correct/${id}` };
    }
    check()
      .catch(() => ({ redirect: null }))
      .then(result => !cancelled && setState({ loading: false, ...result }));
    return () => {
      cancelled = true;
    };
  }, [step]);

  if (state.loading) return null;
  if (state.redirect) return <Navigate to={state.redirect} replace />;
  return children;
}
