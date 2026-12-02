// หน้าที่ของไฟล์นี้ แสดงใบรับรองของใบสมัครให้ผู้สมัครเปิดดู
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { certificateHtml, downloadCertificate, logoUrls } from "../../lib/certificateDocument";
import { fetchCertificate, isCertificateExpired, isCertificateValid } from "../../lib/certificates";
import "./Certificate.css";

// A4 at 96 dpi.
const PAGE_W = 794;
const PAGE_H = 1123;

export default function CertificateView() {
  const { certificateId } = useParams();
  const { admin } = useAuth();
  const [state, setState] = useState({ loading: true, certificate: null });
  const frame = useRef(null);
  const box = useRef(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const fit = () => setScale(Math.min(1, element.clientWidth / PAGE_W));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [state.certificate, admin]);

  useEffect(() => {
    let cancelled = false;
    fetchCertificate(certificateId).then(certificate => {
      if (!cancelled) setState({ loading: false, certificate });
    });
    return () => {
      cancelled = true;
    };
  }, [certificateId]);

  const { loading, certificate } = state;
  const html = useMemo(() => (certificate ? certificateHtml(certificate, { logos: logoUrls }) : ""), [certificate]);
  // A certificate is only valid while the application is in the state it was issued for (see lib/certificates.js).
  const valid = certificate ? isCertificateValid(certificate.kind, certificate.fhcb_applications?.status, certificate.expires_at) : false;

  return (
    <div className="page page-certificate">
      <div className="page-scroll">
        <main className="cert-wrap">
          <div className="cert-actions">
            <Link to={admin ? "/admin" : "/dashboard"}>&larr; Back</Link>
            {certificate && (valid || admin) && (
              <span>
                <button type="button" className="secondary" onClick={() => downloadCertificate(certificate)}>
                  Download PDF
                </button>
                <button type="button" onClick={() => frame.current?.contentWindow?.print()}>
                  Print
                </button>
              </span>
            )}
          </div>

          {loading ? (
            <p>Loading...</p>
          ) : !certificate ? (
            <p>This certificate was not found.</p>
          ) : !valid && !admin ? (
            <p>
              This certificate is not valid at the moment, because the application is no longer in the state it was issued for, or the certificate has expired.
              Please contact the CICOT secretariat if you have a question.
            </p>
          ) : (
            <>
              {!valid && (
                <p className="cert-invalid">
                  Not valid at the moment: the application is {certificate.fhcb_applications?.status}{isCertificateExpired(certificate.expires_at) ? " and the certificate has expired" : ""}. Applicants cannot open this certificate.
                </p>
              )}
              {/* The page is always a true A4 sheet (794 x 1123 px); it is scaled down to fit narrow screens. */}
              <div ref={box} className="cert-page" style={{ height: PAGE_H * scale }}>
                <iframe
                  ref={frame}
                  title={certificate.number}
                  className="cert-frame"
                  srcDoc={html}
                  scrolling="no"
                  style={{ transform: `scale(${scale})` }}
                />
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
