// หน้าที่ของไฟล์นี้ รับรหัสผ่านใหม่จากผู้ใช้ที่เข้ามาผ่านขั้นตอนกู้บัญชี
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Page from "../../components/Page";
import { signOut } from "../../lib/auth";
import { supabase } from "../../lib/supabase";

const MIN_PASSWORD = 8;

// Step 2 of resetting a password: the link in the email brings the person here with a short-lived recovery session, and they
// choose a new password. Afterwards they are signed out and log in with the new one.
export default function ResetPassword() {
  const navigate = useNavigate();
  const [state, setState] = useState("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Only a visit that came through the emailed link may set a new password here. Someone who is simply logged in and types the
    // address gets the "not valid" message instead (the link carries a recovery token in its address).
    const cameFromLink = /type=recovery|[?&#]code=|access_token=/.test(window.location.href);
    // The recovery session is read from the link by the Supabase client; give it a moment before calling the link invalid.
    const { data: listener } = supabase.auth.onAuthStateChange(event => {
      if (event === "PASSWORD_RECOVERY" && !cancelled) setState("ready");
    });
    const timer = setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      if (!cancelled) setState(current => (current === "checking" ? (cameFromLink && data.session ? "ready" : "invalid") : current));
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`);
    if (password !== confirm) return setError("Passwords do not match");
    setError("");

    setLoading(true);
    const { error: failure } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (failure) {
      console.error(failure);
      setError(failure.message);
      return;
    }
    setState("done");
    await signOut();
    setTimeout(() => navigate("/login"), 2500);
  }

  return (
    <Page name="register">
      <div className="register-container">
        <h2>Choose a new password</h2>
        <div className="register-form">
          {state === "checking" && <p>Checking your link…</p>}

          {state === "invalid" && (
            <div>
              <div className="error-message" style={{ borderLeft: "4px solid #c0392b", background: "#fee", color: "#900" }}>
                This link is not valid or has expired. Please request a new one.
              </div>
              <p style={{ textAlign: "center", marginTop: 20 }}>
                <Link to="/forgot-password">Request a new link</Link>
              </p>
            </div>
          )}

          {state === "done" && (
            <div className="error-message" style={{ borderLeft: "4px solid #0b6b3a", background: "#efe", color: "#063" }}>
              <strong>Password changed.</strong> Redirecting to login…
            </div>
          )}

          {state === "ready" && (
            <form onSubmit={handleSubmit} noValidate>
              <div className="type-channel">
                <label htmlFor="new-password">New password:</label>
                <input
                  type="password"
                  id="new-password"
                  name="new-password"
                  autoComplete="new-password"
                  placeholder={`At least ${MIN_PASSWORD} characters`}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  required
                />
              </div>
              <div className="type-channel">
                <label htmlFor="confirm-password">Confirm password:</label>
                <input
                  type="password"
                  id="confirm-password"
                  name="confirm-password"
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  value={confirm}
                  onChange={event => setConfirm(event.target.value)}
                  required
                />
                <small className="error-text">{error}</small>
              </div>

              {loading ? (
                <div className="loading-spinner">
                  <span></span> Saving...
                </div>
              ) : (
                <button type="submit" className="register-btn">
                  Change password
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </Page>
  );
}
