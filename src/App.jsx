// หน้าที่ของไฟล์นี้ กำหนดเส้นทางของผู้สมัครและผู้ดูแล รวมถึงขอบเขตการกู้คืนเมื่อหน้าเกิดข้อผิดพลาด
import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { RedirectAdmin, RedirectIfSignedIn, RequireAdmin, RequireApplicant, RequireSignedIn } from "./lib/auth";
import Home from "./pages/Home/Home";
import About from "./pages/About/About";
import Contact from "./pages/Contact/Contact";
import Login from "./pages/Login/Login";
import Register from "./pages/Register/Register";
import ForgotPassword from "./pages/ForgotPassword/ForgotPassword";
import ResetPassword from "./pages/ResetPassword/ResetPassword";
import Dashboard from "./pages/Dashboard/Dashboard";
import Admin from "./pages/Admin/Admin";
import Payment from "./pages/Payment/Payment";
import Receipt from "./pages/Receipt/Receipt";
import ReportView from "./pages/Report/ReportView";
import CertificateView from "./pages/Certificate/CertificateView";
import OnsiteView from "./pages/Onsite/OnsiteView";
import Correct from "./pages/Correct/Correct";
import CorrectionGuard from "./components/CorrectionGuard";
import Form1 from "./pages/apply/Form1/Form1";
import Form2 from "./pages/apply/Form2/Form2";
import Form3 from "./pages/apply/Form3/Form3";
import Form4 from "./pages/apply/Form4/Form4";
import Form5 from "./pages/apply/Form5/Form5";
import Form6 from "./pages/apply/Form6/Form6";

const APPLICATION_STEPS = [Form1, Form2, Form3, Form4, Form5, Form6];

const TITLES = {
  "/": "Home | CICOT FHCB Recognition System",
  "/about": "About Us",
  "/contact": "Contact Us",
  "/login": "Login",
  "/register": "Registration",
  "/forgot-password": "Forgot password",
  "/reset-password": "Choose a new password",
  "/dashboard": "FHCB Recognition Dashboard",
  "/payment": "Payment Form 7",
  "/admin": "Admin Dashboard — Halal Certification System",
};

function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const step = pathname.match(/^\/apply\/(\d)$/);
    const title = pathname.startsWith("/admin")
      ? TITLES["/admin"]
      : pathname.startsWith("/receipt/")
        ? "Payment Receipt"
        : pathname.startsWith("/correct/")
          ? "Correct your application"
          : pathname.startsWith("/onsite/")
          ? "On-site assessment"
          : pathname.startsWith("/report/")
          ? "Verification report"
          : pathname.startsWith("/certificate/")
          ? "Certificate"
          : TITLES[pathname];
    document.title = step ? `Application Form ${step[1]}` : (title ?? "CICOT FHCB Recognition System");
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <PageTitle />
      <Routes>
        <Route path="/" element={<RedirectAdmin><Home /></RedirectAdmin>} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/login" element={<RedirectIfSignedIn><Login /></RedirectIfSignedIn>} />

        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        <Route path="/dashboard" element={<RequireApplicant><Dashboard /></RequireApplicant>} />
        {APPLICATION_STEPS.map((Step, index) => (
          <Route key={index} path={`/apply/${index + 1}`} element={<RequireApplicant><CorrectionGuard step={index + 1}><Step /></CorrectionGuard></RequireApplicant>} />
        ))}
        <Route path="/payment" element={<RequireApplicant><Payment /></RequireApplicant>} />
        <Route path="/receipt/:applicationId" element={<RequireSignedIn><Receipt /></RequireSignedIn>} />
        <Route path="/report/:reportId" element={<RequireApplicant><ReportView /></RequireApplicant>} />
        <Route path="/correct/:applicationId" element={<RequireApplicant><Correct /></RequireApplicant>} />
        <Route path="/onsite/:applicationId" element={<RequireApplicant><OnsiteView /></RequireApplicant>} />
        <Route path="/certificate/:certificateId" element={<RequireSignedIn><CertificateView /></RequireSignedIn>} />
        <Route path="/admin/*" element={<RequireAdmin><Admin /></RequireAdmin>} />

        <Route path="/Dashboard.html" element={<Navigate to="/dashboard?payment=return" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
