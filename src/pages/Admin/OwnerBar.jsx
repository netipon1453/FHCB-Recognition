// หน้าที่ของไฟล์นี้ แสดงและเปลี่ยนผู้รับผิดชอบใบสมัคร พร้อมเตือนเมื่อเป็นงานของคนอื่น
import { useState } from "react";
import { assignApplication } from "../../lib/admins";
import { adminLabel, isSomeoneElses } from "../../lib/team";

export default function OwnerBar({ app, team, myId }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const other = isSomeoneElses(app.ownerId, myId);

  async function assign(adminId) {
    setBusy(true);
    const ok = await assignApplication(app.id, adminId);
    setFailed(!ok);
    await team.reload();
    setBusy(false);
  }

  return (
    <div className={`owner-bar${other ? " other" : ""}`}>
      <label>
        <span aria-hidden="true">👤</span>
        <span className="owner-bar-text">Looked after by</span>
        <select aria-label="Looked after by" value={app.ownerId ?? ""} disabled={busy} onChange={event => assign(event.target.value || null)}>
          <option value="">Nobody yet</option>
          {team.admins.map(admin => (
            <option key={admin.user_id} value={admin.user_id}>
              {adminLabel(admin)}
              {admin.user_id === myId ? " (you)" : ""}
            </option>
          ))}
        </select>
      </label>
      {app.ownerId !== myId && (
        <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => assign(myId)}>
          Assign to me
        </button>
      )}
      {other && <span role="status">⚠ Another administrator looks after this application. Check with them before you change it.</span>}
      {failed && <span role="alert">The assignment could not be saved.</span>}
    </div>
  );
}
