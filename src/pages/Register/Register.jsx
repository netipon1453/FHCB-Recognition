// หน้าที่ของไฟล์นี้ รับข้อมูลสร้างบัญชีผู้สมัครและตรวจข้อมูลเบื้องต้น
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import Page from "../../components/Page";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { validateEmail } from "../../lib/validation";
import "./Register.css";

const MIN_PASSWORD = 8;

function passwordStrength(password) {
  let strength = 0;
  if (password.length >= 8) strength++;
  if (password.length >= 12) strength++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) strength++;
  if (/[0-9]/.test(password)) strength++;
  if (/[^a-zA-Z0-9]/.test(password)) strength++;
  return strength;
}

const STRENGTH = {
  1: { className: "strength-weak", text: "Weak", width: 25 },
  2: { className: "strength-fair", text: "Fair", width: 50 },
  3: { className: "strength-fair", text: "Good", width: 65 },
  4: { className: "strength-good", text: "Very Good", width: 85 },
  5: { className: "strength-strong", text: "Strong", width: 100 },
};

const RULES = {
  orgName: v => (!v ? "Organization name is required" : v.length < 3 ? "Name must be at least 3 characters" : ""),
  email: v => (!v ? "Email is required" : !validateEmail(v) ? "Please enter a valid email" : ""),
  password: v =>
    !v ? "Password is required" : v.length < MIN_PASSWORD ? `Password must be at least ${MIN_PASSWORD} characters` : "",
  confirmPassword: (v, all) => (!v ? "Please confirm password" : v !== all.password ? "Passwords do not match" : ""),
};

const fieldClass = (value, error) => (error ? "input-error" : value ? "input-success" : "");

export default function Register() {
  const navigate = useNavigate();
  const redirectTimer = useRef(null);
  const [values, setValues] = useState({ orgName: "", email: "", password: "", confirmPassword: "" });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [loading, setLoading] = useState(false);
  const { session, ready } = useAuth();

  const [registering, setRegistering] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const confirmDialog = useRef(null);

  useEffect(() => () => clearTimeout(redirectTimer.current), []);
  useEffect(() => {
    const dialog = confirmDialog.current;
    if (confirmEmail && dialog && !dialog.open) dialog.showModal();
  }, [confirmEmail]);

  const set = name => event => setValues(prev => ({ ...prev, [name]: event.target.value }));

  const validateOnBlur = name => event => {
    const value = event.target.value;
    if (!value) return;
    setErrors(prev => ({ ...prev, [name]: RULES[name](value.trim?.() ?? value, values) }));
  };

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = { ...values, orgName: values.orgName.trim(), email: values.email.trim() };
    const next = Object.fromEntries(Object.keys(RULES).map(name => [name, RULES[name](trimmed[name], trimmed)]));
    setErrors(next);
    setMessage(null);
    if (Object.values(next).some(Boolean)) return;

    setLoading(true);
    setRegistering(true);
    const { data, error } = await supabase.auth.signUp({
      email: trimmed.email,
      password: trimmed.password,
      // After confirming the email, the person lands on the login page of the site they registered on (it is in the Supabase
      // redirect allow list), instead of the project's default Site URL.
      options: { data: { org_name: trimmed.orgName }, emailRedirectTo: `${window.location.origin}/login` },
    });
    setLoading(false);

    if (error) {
      setRegistering(false);
      setMessage({ type: "error", text: error.message });
      return;
    }

    if (data.user?.identities?.length === 0) {
      setRegistering(false);
      setMessage({ type: "error", text: "This email is already registered. Please log in." });
      return;
    }

    const needsConfirmation = !data.session;
    if (needsConfirmation) {
      // a pop-up the person has to close: they must not miss that the e-mail has to be confirmed before logging in
      setConfirmEmail(trimmed.email);
      return;
    }

    setMessage({ type: "success", strong: "✓ Account created successfully!", text: " Redirecting to login..." });
    await supabase.auth.signOut();
    redirectTimer.current = setTimeout(() => navigate("/login"), 1500);
  }

  if (!ready) return null;
  if (session && !registering) return <Navigate to="/dashboard" replace />;

  const strength = STRENGTH[passwordStrength(values.password)];
  const messageStyle =
    message?.type === "success"
      ? { borderLeft: "4px solid #0b6b3a", background: "#efe", color: "#063" }
      : { borderLeft: "4px solid #c0392b", background: "#fee", color: "#900" };

  return (
    <Page name="register">
      <div className="register-container">
        <h2>Registration</h2>
        <div className="register-form">
          <form onSubmit={handleSubmit} noValidate>
            {message && (
              <div className="error-message" style={messageStyle}>
                {message.strong && <strong>{message.strong}</strong>}
                {message.text}
              </div>
            )}

            <div className="type-channel">
              <label htmlFor="orgName">Organization Name:</label>
              <input
                type="text"
                id="orgName"
                name="orgName"
                placeholder="Foreign Halal Certification Body Name"
                className={fieldClass(values.orgName, errors.orgName)}
                value={values.orgName}
                onChange={set("orgName")}
                onBlur={validateOnBlur("orgName")}
                required
              />
              <small className="error-text">{errors.orgName}</small>
            </div>

            <div className="type-channel">
              <label htmlFor="email">Email:</label>
              <input
                type="email"
                id="email"
                name="email"
                placeholder="Your official email"
                className={fieldClass(values.email, errors.email)}
                value={values.email}
                onChange={set("email")}
                onBlur={validateOnBlur("email")}
                required
              />
              <small className="error-text">{errors.email}</small>
            </div>

            <div className="type-channel">
              <label htmlFor="password">Password:</label>
              <input
                type="password"
                id="password"
                name="password"
                placeholder="At least 8 characters"
                className={fieldClass(values.password, errors.password)}
                value={values.password}
                onChange={set("password")}
                required
              />
              <small className="error-text">{errors.password}</small>
              <div className="password-strength">
                <div className="strength-bar">
                  {strength && (
                    <div
                      className={`strength-bar-fill ${strength.className}`}
                      style={{ width: `${strength.width}%` }}
                    />
                  )}
                </div>
                <small>{strength?.text}</small>
              </div>
            </div>

            <div className="type-channel">
              <label htmlFor="confirmPassword">Confirm Password:</label>
              <input
                type="password"
                id="confirmPassword"
                name="confirmPassword"
                placeholder="Re-enter password"
                className={fieldClass(values.confirmPassword, errors.confirmPassword)}
                value={values.confirmPassword}
                onChange={set("confirmPassword")}
                onBlur={validateOnBlur("confirmPassword")}
                required
              />
              <small className="error-text">{errors.confirmPassword}</small>
            </div>

            {loading ? (
              <div className="loading-spinner">
                <span></span> Creating account...
              </div>
            ) : (
              <button type="submit" className="register-btn">
                Register
              </button>
            )}

            <p style={{ textAlign: "center", marginTop: 20 }}>
              Already have an account? <Link to="/login">Login here</Link>
            </p>
          </form>
        </div>
      </div>

      {confirmEmail && (
        <dialog ref={confirmDialog} className="confirm-dialog" onCancel={event => event.preventDefault()}>
          <h3>✓ Account created</h3>
          <p>
            We sent a confirmation link to <strong>{confirmEmail}</strong>.
          </p>
          <p>Open that email and click the link to confirm your address. You can only log in after confirming.</p>
          <p className="confirm-hint">Can't find it? Check your spam folder.</p>
          <button type="button" className="register-btn" onClick={() => navigate("/login")}>
            Go to login
          </button>
        </dialog>
      )}
    </Page>
  );
}
