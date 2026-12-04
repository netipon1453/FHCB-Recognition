// หน้าที่ของไฟล์นี้ จัดการรายชื่อแอดมิน: เพิ่มจากบัญชีที่สมัครแล้ว ถอนสิทธิ์ และดูประวัติการเปลี่ยนแปลง
import { useCallback, useEffect, useState } from "react";
import { addAdmin, listAdminChanges, removeAdmin } from "../../lib/admins";
import { confirmAction } from "../../lib/notify";
import { ADD_RESULT, REMOVE_RESULT } from "../../lib/team";

const when = value => (value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

export default function AdminTeam({ team, myId, apps }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [changes, setChanges] = useState([]);

  const loadChanges = useCallback(async () => setChanges(await listAdminChanges()), []);
  useEffect(() => {
    if (!team.unavailable) loadChanges();
  }, [loadChanges, team.unavailable]);

  async function finish(result, texts, good) {
    setMessage({ ok: result === good, text: texts[result] ?? "It could not be saved. Try again." });
    await Promise.all([team.reload(), loadChanges()]);
    setBusy(false);
  }

  async function add(event) {
    event.preventDefault();
    const address = email.trim();
    if (!address || busy) return;
    const agreed = await confirmAction({
      title: "Add an administrator?",
      text: `${address} will see every application and be able to decide on them, manage other administrators and delete data.`,
      confirmText: "Add administrator",
    });
    if (!agreed) return;
    setBusy(true);
    const result = await addAdmin(address);
    if (result === "added") setEmail("");
    await finish(result, ADD_RESULT, "added");
  }

  async function remove(admin) {
    const theirs = apps.filter(app => app.ownerId === admin.user_id).length;
    const agreed = await confirmAction({
      title: "Remove administrator rights?",
      text: `${admin.email} can no longer use the admin pages.${theirs ? ` ${theirs} application(s) assigned to them become unassigned.` : ""} The account itself is not deleted.`,
      confirmText: "Remove",
      danger: true,
    });
    if (!agreed) return;
    setBusy(true);
    await finish(await removeAdmin(admin.user_id), REMOVE_RESULT, "removed");
  }

  if (team.loading) return <div className="view-panel active"><p>Loading…</p></div>;
  if (team.unavailable) {
    return (
      <div className="view-panel active">
        <p className="form-banner issue" role="alert">
          The list of administrators is not available. The database update for several administrators
          (20261204120000_fhcb_multi_admin.sql) has not been applied yet, or the database cannot be reached.
        </p>
      </div>
    );
  }

  return (
    <div className="view-panel active">
      <div className="tbl-card">
        <div className="tbl-card-header">
          <h3>Administrators ({team.admins.length})</h3>
          <form className="tbl-filters" onSubmit={add}>
            <input type="email" required placeholder="Email of a registered account" aria-label="Email of the new administrator" value={email} onChange={event => setEmail(event.target.value)} />
            <button type="submit" className="topbar-btn primary" disabled={busy || !email.trim()}>
              Add administrator
            </button>
          </form>
        </div>
        <p className="team-help">
          The new person registers on the website first and confirms the email address. All administrators have the same rights.
        </p>
        {message && (
          <p className={`form-banner ${message.ok ? "ok" : "issue"} team-message`} role="status">
            {message.text}
          </p>
        )}
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Added</th>
                <th>Last sign-in</th>
                <th>Applications</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {team.admins.map(admin => (
                <tr key={admin.user_id}>
                  <td>
                    {admin.email}
                    {admin.user_id === myId && <span className="team-you">You</span>}
                  </td>
                  <td>
                    {when(admin.added_at)}
                    {admin.added_by_email && <div className="queue-sub">by {admin.added_by_email}</div>}
                  </td>
                  <td>{when(admin.last_sign_in_at)}</td>
                  <td>{apps.filter(app => app.ownerId === admin.user_id).length}</td>
                  <td>
                    {admin.user_id === myId ? (
                      <span className="queue-sub">—</span>
                    ) : (
                      <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => remove(admin)}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="tbl-card">
        <div className="tbl-card-header">
          <h3>Changes</h3>
        </div>
        {changes.length ? (
          <ul className="team-changes">
            {changes.map(change => (
              <li key={change.id}>
                <b>{change.target_email}</b> {change.action} by {change.by_email ?? "—"} <span className="queue-sub">{when(change.at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="team-help">No administrator has been added or removed from this page yet.</p>
        )}
      </div>
    </div>
  );
}
