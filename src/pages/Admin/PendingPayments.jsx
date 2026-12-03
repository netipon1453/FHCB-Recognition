// หน้าที่ของไฟล์นี้ แสดงการชำระเงินที่ยังไม่มีผล และให้ผู้ดูแลตรวจกับผู้ให้บริการชำระเงิน
// A pending payment locks the draft application, and drafts are not in the application lists, so they are shown here.
import { useCallback, useEffect, useState } from "react";
import { checkPayment, fetchPendingPayments, PAYMENT_CHECK_MESSAGE } from "../../lib/payments";

const when = value =>
  new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function PendingPayments() {
  const [rows, setRows] = useState([]);
  const [checking, setChecking] = useState(null);
  const [results, setResults] = useState({});

  const load = useCallback(() => fetchPendingPayments().then(data => data && setRows(data)), []);

  useEffect(() => {
    load();
  }, [load]);

  async function check(row) {
    setChecking(row.id);
    let message;
    try {
      const { state } = await checkPayment(row.application_id);
      message = PAYMENT_CHECK_MESSAGE[state] ?? state;
    } catch (error) {
      message = error.message;
    }
    setResults(current => ({ ...current, [row.id]: message }));
    setChecking(null);
    load();
  }

  const messages = Object.entries(results).filter(([id]) => !rows.some(row => row.id === id));
  if (!rows.length && !messages.length) return null;

  return (
    <div className="tbl-card dashboard-queue">
      <div className="tbl-card-header">
        <h3>💳 Payments without a result</h3>
      </div>
      {messages.map(([id, message]) => <p key={id} className="form-banner" role="status">{message}</p>)}
      {rows.length > 0 && (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Organisation</th>
                <th>Started</th>
                <th>Result</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td><div className="tbl-ref">{row.fhcb_applications?.application_code ?? "-"}</div></td>
                  <td><div className="tbl-org">{row.fhcb_applications?.form1?.company_name ?? "-"}</div></td>
                  <td>{when(row.created_at)}</td>
                  <td role="status">{results[row.id] ?? (row.charge_id ? "Waiting for the bank" : "Card charge not recorded")}</td>
                  <td>
                    <button type="button" className="topbar-btn ghost" disabled={checking !== null} onClick={() => check(row)}>
                      {checking === row.id ? "Checking…" : "Check with provider"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
