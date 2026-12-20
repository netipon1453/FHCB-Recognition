// หน้าที่ของไฟล์นี้ แสดงและเปลี่ยนผู้รับผิดชอบใบสมัคร พร้อมเตือนเมื่อเป็นงานของคนอื่น
import { useState } from "react";
import { assignApplication } from "../../lib/admins";
import { adminLabel, isSomeoneElses } from "../../lib/team";

const HELP = "Shows who looks after this application. Others are warned before they make a decision; nobody is locked out.";
const dayOf = at => (at ? new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

export default function OwnerBar({ app, team, myId }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const owner = team.admins.find(admin => admin.user_id === app.ownerId);
  const other = isSomeoneElses(app.ownerId, myId);
  const since = dayOf(team.since?.[app.id]);

  async function assign(adminId) {
    setBusy(true);
    const ok = await assignApplication(app.id, adminId);
    setFailed(!ok);
    await team.reload();
    setBusy(false);
  }

  const status = !app.ownerId
    ? "Not assigned yet"
    : `${other ? `${adminLabel(owner) || "Another administrator"} looks` : "You look"} after this application${since ? ` · since ${since}` : ""}`;

  return (
    <div className={`owner-bar${other ? " other" : ""}${app.ownerId ? "" : " none"}`}>
      <span className="owner-bar-status" title={HELP}>
        <span aria-hidden="true">{other ? "⚠" : "👤"}</span> {status}
      </span>
      {!app.ownerId ? (
        <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => assign(myId)}>
          Take this application
        </button>
      ) : (
        // a menu of actions: it always shows "Change" and goes back to it after each choice
        <select className="owner-bar-change" aria-label="Change who looks after this application" value="" disabled={busy} onChange={event => assign(event.target.value === "none" ? null : event.target.value)}>
          <option value="" disabled hidden>
            Change
          </option>
          {app.ownerId !== myId && <option value={myId}>Assign to me</option>}
          {team.admins
            .filter(admin => admin.user_id !== myId && admin.user_id !== app.ownerId)
            .map(admin => (
              <option key={admin.user_id} value={admin.user_id}>
                Assign to {adminLabel(admin)}
              </option>
            ))}
          <option value="none">Remove assignment</option>
        </select>
      )}
      {failed && <span role="alert">The assignment could not be saved.</span>}
    </div>
  );
}
