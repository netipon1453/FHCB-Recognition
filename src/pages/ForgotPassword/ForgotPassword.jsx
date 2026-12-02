// หน้าที่ของไฟล์นี้ เริ่มขั้นตอนขออีเมลตั้งรหัสผ่านใหม่
import { useState } from "react";
import { Link } from "react-router-dom";
import Page from "../../components/Page";
import { supabase } from "../../lib/supabase";
import { validateEmail } from "../../lib/validation";

// Step 1 of resetting a password: the applicant gives their email and receives a link. The same message is shown whether or not
// the address has an account, so the page cannot be used to find out which emails are registered.
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return setError("Email is required");
    if (!validateEmail(trimmed)) return setError("Please enter a valid email");
    setError("");

    setLoading(true);
    const { error: failure } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);

    // Too many requests is worth telling; anything else looks the same as success.
    if (failure && /rate|too many|seconds/i.test(failure.message)) {
      setError("Too many requests. Please wait a minute and try again.");
      return;
    }
    if (failure) console.error(failure);
    setSent(true);
  }

  return (
    <Page name="register">
      <div className="register-container">
        <h2>Forgot password</h2>
        <div className="register-form">
          {sent ? (
            <div>
              <div className="error-message" style={{ borderLeft: "4px solid #0b6b3a", background: "#efe", color: "#063" }}>
                <strong>Check your email.</strong> If an account exists for {email.trim()}, we sent a link to choose a new
                password. The link works for a limited time.
              </div>
              <p style={{ textAlign: "center", marginTop: 20 }}>
                <Link to="/login">Back to login</Link>
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <p style={{ marginTop: 0 }}>Enter the email you registered with and we will send you a link to choose a new password.</p>
              <div className="type-channel">
                <label htmlFor="email">Email:</label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  placeholder="Your registered email"
                  className={error ? "input-error" : ""}
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                />
                <small className="error-text">{error}</small>
              </div>

              {loading ? (
                <div className="loading-spinner">
                  <span></span> Sending...
                </div>
              ) : (
                <button type="submit" className="register-btn">
                  Send reset link
                </button>
              )}

              <p style={{ textAlign: "center", marginTop: 20 }}>
                <Link to="/login">Back to login</Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </Page>
  );
}
