// หน้าที่ของไฟล์นี้ รับข้อมูลเข้าสู่ระบบและพาผู้ใช้ไปต่อยังหน้าที่เกี่ยวข้อง
import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { validateEmail } from "../../lib/validation";
import cicotLogo from "../../assets/logo-cicot.png";
import halalLogo from "../../assets/halal-english.png";
import thaiFlag from "../../assets/thai-flag.png";
import "./Login.css";

const MIN_PASSWORD = 6;

function checkEmail(email) {
  if (!email) return "Email is required";
  if (!validateEmail(email)) return "Please enter a valid email";
  return "";
}

function checkPassword(password) {
  if (!password) return "Password is required";
  if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
  return "";
}

const fieldClass = (value, error) => (error ? "input-error" : value ? "input-success" : "");

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState({ email: "", password: "" });
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resent, setResent] = useState("");

  const validateField = (name, value) =>
    setErrors(prev => ({
      ...prev,
      [name]: value ? (name === "email" ? checkEmail(value) : checkPassword(value)) : prev[name],
    }));

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = email.trim();
    const next = { email: checkEmail(trimmed), password: checkPassword(password) };
    setErrors(next);
    setFormError("");
    setUnconfirmed(false);
    setResent("");
    if (next.email || next.password) return;

    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: trimmed, password });
    setLoading(false);

    if (error) {
      const notConfirmed = /not confirmed/i.test(error.message);
      setUnconfirmed(notConfirmed);
      setFormError(
        error.message === "Invalid login credentials"
          ? "Incorrect email or password."
          : notConfirmed
            ? "Your email address has not been confirmed yet. Please open the link in the email we sent you."
            : error.message,
      );
      return;
    }
  }

  async function resendConfirmation() {
    setResent("");
    const { error } = await supabase.auth.resend({ type: "signup", email: email.trim() });
    setResent(error ? "Could not send the email. Please try again in a minute." : "We sent a new confirmation email. Please check your inbox.");
  }

  return (
    <div className="page page-login">
      <div className="grid-overlay"></div>

      <header>
        <div className="background-image">
          <div className="line">
            <img src={cicotLogo} alt="CICOT Logo" className="logo1" />
            <img src={halalLogo} alt="HALAL MARK" className="logo2" />
            <img src={thaiFlag} alt="Thailand Flag" className="logo3" />
          </div>
          <div className="h2-container">
            <h1>The Central Islamic Council of Thailand (CICOT)</h1>
          </div>
        </div>
        <nav className="navbar">
          <a href="https://halal.or.th/en/">CICOT Website</a>
          <Link to="/">Home</Link>
          <Link to="/about">About Us</Link>
          <Link to="/contact">Contact Us</Link>
          <Link to="/login">Login to apply</Link>
          <Link to="/register">Register</Link>
        </nav>
      </header>

      <h1 className="hero-title">Welcome to Foreign Halal Certification Body (FHCB) Recognition by CICOT</h1>

      <div className="Login-container">
        <div className="scan-line"></div>

        <h2>LOGIN</h2>
        <div className="Login">
          <form onSubmit={handleSubmit} noValidate>
            {formError && <div className="error-message">{formError}</div>}
            {unconfirmed && (
              <p style={{ margin: "0 0 10px" }}>
                <button type="button" className="link-button" onClick={resendConfirmation}>
                  Send the confirmation email again
                </button>
                {resent && <span style={{ display: "block", marginTop: 6 }}>{resent}</span>}
              </p>
            )}

            <div className="type-channel">
              <label htmlFor="email">Email:</label>
              <input
                type="email"
                id="email"
                name="email"
                placeholder="Please type your registered email"
                className={fieldClass(email, errors.email)}
                value={email}
                onChange={e => setEmail(e.target.value)}
                onBlur={e => validateField("email", e.target.value)}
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
                placeholder="Please type your registered password"
                className={fieldClass(password, errors.password)}
                value={password}
                onChange={e => setPassword(e.target.value)}
                onBlur={e => validateField("password", e.target.value)}
                required
              />
              <small className="error-text">{errors.password}</small>
              <small style={{ display: "block", marginTop: 6 }}>
                <Link to="/forgot-password">Forgot your password?</Link>
              </small>
            </div>

            {loading ? (
              <div className="loading-spinner">
                <span></span> Logging in...
              </div>
            ) : (
              <button type="submit" className="login-btn">
                LOGIN
              </button>
            )}
            <br />
            <br />
            <label>
              Don't have an account? <Link to="/register">Register here</Link>
            </label>
          </form>
        </div>
      </div>

      <h2 className="sub-note">Please click on Register button for a new application</h2>
      <h4 className="footer-note">&copy; 2026 The Central Islamic Council of Thailand (CICOT). All rights reserved.</h4>
      <footer></footer>
    </div>
  );
}
