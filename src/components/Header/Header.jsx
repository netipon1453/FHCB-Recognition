// หน้าที่ของไฟล์นี้ แสดงเมนูนำทางและทางเข้าสู่ระบบตามสถานะผู้ใช้
import { Link, useLocation, useNavigate } from "react-router-dom";
import { signOut, useAuth } from "../../lib/auth";
import cicotLogo from "../../assets/logo-cicot.png";
import halalLogo from "../../assets/halal-english.png";
import thaiFlag from "../../assets/thai-flag.png";

export default function Header({ ownStyles = false }) {
  const { session, admin, ready } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  async function handleSignOut(event) {
    event.preventDefault();
    await signOut();
    navigate("/login");
  }

  const inAdminArea = admin && pathname.startsWith("/admin");

  return (
    <div id="Header" className={ownStyles ? "own-styles" : undefined}>
      <header className="site-header">
        <div className="header-main">
          <div className="logo-group">
            <img src={cicotLogo} alt="CICOT Logo" className="logo logo-cicot" />
            <img src={halalLogo} alt="HALAL MARK" className="logo logo-halal" />
            <img src={thaiFlag} alt="Thailand Flag" className="logo logo-flag" />
          </div>

          <div className="header-title">
            <h1>The Central Islamic Council of Thailand (CICOT)</h1>
            <p>Foreign Halal Certification Body Recognition System</p>
          </div>
        </div>

        {!inAdminArea && (
          <nav className="navbar">
            {ready && admin && (
              <span className="header-brand">
                <span className="header-brand-logo">☪️</span>
                <span className="header-brand-text">
                  <span className="header-brand-title">Halal Certification Admin System</span>
                  <span className="header-brand-sub">FHCB Management Portal</span>
                </span>
              </span>
            )}
            <a href="https://halal.or.th/en/">CICOT Website</a>

            {ready && !admin && (
              <>
                <Link to="/">Home</Link>
                <Link to="/about">About Us</Link>
                <Link to="/contact">Contact Us</Link>
              </>
            )}

            {ready &&
              (session ? (
                <>
                  {!admin && <Link to="/dashboard">Dashboard</Link>}
                  {admin && <Link to="/admin">Admin Panel</Link>}
                  <a href="/login" onClick={handleSignOut}>
                    Log out
                  </a>
                  {admin && (
                    <span className="nav-user" title={session.user.email}>
                      <span className="nav-user-avatar">{session.user.email.slice(0, 2).toUpperCase()}</span>
                      <span className="nav-user-meta">
                        <span className="nav-user-name">{session.user.email}</span>
                        <span className="nav-user-role">Administrator</span>
                      </span>
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Link to="/login">Login to Apply</Link>
                  <Link to="/register">Register</Link>
                </>
              ))}
          </nav>
        )}
      </header>
    </div>
  );
}
