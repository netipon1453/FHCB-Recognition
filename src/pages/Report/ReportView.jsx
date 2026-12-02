// หน้าที่ของไฟล์นี้ แสดงรายงานที่ผู้สมัครเข้าถึงได้
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { downloadReport, reportHtml } from "../../lib/reportDocument";
import { fetchReport } from "../../lib/reports";
import "./Report.css";

export default function ReportView() {
  const { reportId } = useParams();
  const [state, setState] = useState({ loading: true, report: null });
  const frame = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetchReport(reportId).then(report => {
      if (!cancelled) setState({ loading: false, report });
    });
    return () => {
      cancelled = true;
    };
  }, [reportId]);

  const { loading, report } = state;
  const html = useMemo(() => (report ? reportHtml(report) : ""), [report]);

  return (
    <div className="page page-report">
      <div className="page-scroll">
        <main className="report-wrap">
          <div className="report-actions">
            <Link to="/dashboard">&larr; Back to dashboard</Link>
            {report && <button onClick={() => downloadReport(report)}>Download PDF</button>}
          </div>

          {loading ? (
            <p>Loading...</p>
          ) : !report ? (
            <p>This report was not found.</p>
          ) : (
            <iframe ref={frame} title={report.title} className="report-frame" srcDoc={html} />
          )}
        </main>
      </div>
    </div>
  );
}
