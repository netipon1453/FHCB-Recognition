// หน้าที่ของไฟล์นี้ จัดการ session และสถานะผู้ใช้ที่หน้าเว็บใช้เลือกเส้นทางและเมนู
import { createContext, useContext, useEffect, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { supabase } from "./supabase";
import { draft } from "./draft";

const AuthContext = createContext(null);

async function syncDraft(session) {
  if (draft.owner !== session.user.id) {
    draft.clear();
    draft.setOwner(session.user.id);
  }

  if (draft.id) {
    const { data } = await supabase.from("fhcb_applications").select("id, status").eq("id", draft.id).maybeSingle();

    if (data?.status === "draft" || data?.status === "needs_correction") return;
    draft.clear();
  }

  const { data: latest } = await supabase
    .from("fhcb_applications")
    .select("id, application_code")
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latest) draft.set(latest);
}

async function isAdmin() {
  const { data } = await supabase.from("admins").select("user_id").maybeSingle();
  return Boolean(data);
}

// A deliberate log out goes to a plain login page, without the "come back to the page you were on" address.
let signedOutOnPurpose = false;

export async function signOut() {
  signedOutOnPurpose = true;
  await supabase.auth.signOut();
  draft.clearAll();
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [admin, setAdmin] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function adopt(next) {
      let nextAdmin = false;
      try {
        nextAdmin = next ? await isAdmin() : false;
        if (next && !nextAdmin) await syncDraft(next);
      } catch (error) {
        // A network hiccup must not leave the whole app on a blank screen: carry on as an applicant.
        console.error("Could not finish loading the account:", error);
      }
      if (cancelled) return;
      if (next) signedOutOnPurpose = false;
      setSession(next);
      setAdmin(nextAdmin);
      setReady(true);
    }

    supabase.auth
      .getSession()
      .then(({ data }) => adopt(data.session))
      .catch(error => {
        console.error("Could not read the session:", error);
        if (!cancelled) setReady(true);
      });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;

      setTimeout(() => adopt(next), 0);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, []);

  return <AuthContext.Provider value={{ session, admin, ready }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

function RequireUser({ children }) {
  const { session, ready } = useAuth();
  const location = useLocation();
  if (!ready) return null;
  if (!session) {
    return <Navigate to={signedOutOnPurpose ? "/login" : `/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return children;
}

export function RequireSignedIn({ children }) {
  return <RequireUser>{children}</RequireUser>;
}

export function RedirectIfSignedIn({ children }) {
  const { session, admin, ready } = useAuth();
  const [params] = useSearchParams();
  if (!ready) return null;
  if (!session) return children;

  const next = params.get("next");
  const target = next && /^\/(?!\/)[\w/-]*(\?[\w=&%.-]*)?$/.test(next) ? next : "/dashboard";
  return <Navigate to={admin ? "/admin" : target} replace />;
}

export function RequireApplicant({ children }) {
  const { admin } = useAuth();
  return <RequireUser>{admin ? <Navigate to="/admin" replace /> : children}</RequireUser>;
}

export function RedirectAdmin({ children }) {
  const { admin, ready } = useAuth();
  if (!ready) return null;
  return admin ? <Navigate to="/admin" replace /> : children;
}

export function RequireAdmin({ children }) {
  const { admin } = useAuth();
  return <RequireUser>{admin ? children : <Navigate to="/dashboard" replace />}</RequireUser>;
}
