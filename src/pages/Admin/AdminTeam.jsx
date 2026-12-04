// หน้าที่ของไฟล์นี้ จัดการรายชื่อแอดมิน: เพิ่มจากบัญชีที่สมัครแล้ว ถอนสิทธิ์ และดูประวัติการเปลี่ยนแปลง
import { useCallback, useEffect, useState } from "react";
import { addAdmin, listAdminChanges, listAdmins, removeAdmin, setAdminName } from "../../lib/admins";
import { confirmAction } from "../../lib/notify";
import { ADD_RESULT, NAME_LIMIT, NAME_RESULT, REMOVE_RESULT, removalWarning } from "../../lib/team";

const when = value => (value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

export default function AdminTeam({ team, myId, apps }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null); // { id, value } while a name is being changed
  // the database has names only after migration 20261204160000_fhcb_admin_names.sql
  const named = team.admins.some(admin => "display_name" in admin);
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
    let texts = ADD_RESULT;
    if (result === "added") {
      if (name.trim()) {
        const { admins } = await listAdmins();
        const added = admins.find(admin => admin.email.toLowerCase() === address.toLowerCase());
        if (!added || (await setAdminName(added.user_id, name)) !== "saved") {
          texts = { added: `${ADD_RESULT.added} The name could not be saved: use "Edit name".` };
        }
      }
      setEmail("");
      setName("");
    }
    await finish(result, texts, "added");
  }

  async function saveName(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await setAdminName(editing.id, editing.value);
    if (result === "saved") setEditing(null);
    await finish(result, NAME_RESULT, "saved");
  }

  async function remove(admin) {
    const theirs = apps.filter(app => app.ownerId === admin.user_id).length;
    const agreed = await confirmAction({
      title: "Remove administrator rights?",
      text: removalWarning(admin.email, theirs),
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
            {named && <input type="text" placeholder="Name (optional)" aria-label="Name of the new administrator" maxLength={NAME_LIMIT} value={name} onChange={event => setName(event.target.value)} />}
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
                <th>{named ? "Administrator" : "Email"}</th>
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
                    {editing?.id === admin.user_id ? (
                      <form className="team-name-form" onSubmit={saveName}>
                        <input type="text" autoFocus aria-label={`Name of ${admin.email}`} maxLength={NAME_LIMIT} value={editing.value} onChange={event => setEditing({ id: admin.user_id, value: event.target.value })} onKeyDown={event => event.key === "Escape" && setEditing(null)} />
                        <button type="submit" className="topbar-btn primary" disabled={busy}>
                          Save
                        </button>
                        <button type="button" className="topbar-btn ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className={admin.display_name ? "team-name" : undefined}>{admin.display_name || admin.email}</span>
                        {admin.user_id === myId && <span className="team-you">You</span>}
                      </>
                    )}
                    {(admin.display_name || editing?.id === admin.user_id) && <div className="queue-sub">{admin.email}</div>}
                  </td>
                  <td>
                    {when(admin.added_at)}
                    {admin.added_by_email && <div className="queue-sub">by {admin.added_by_email}</div>}
                  </td>
                  <td>{when(admin.last_sign_in_at)}</td>
                  <td>{apps.filter(app => app.ownerId === admin.user_id).length}</td>
                  <td>
                    <div className="team-actions">
                      {named && (
                        <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => setEditing({ id: admin.user_id, value: admin.display_name ?? "" })}>
                          Edit name
                        </button>
                      )}
                      {admin.user_id !== myId && (
                        <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => remove(admin)}>
                          Remove
                        </button>
                      )}
                      {!named && admin.user_id === myId && <span className="queue-sub">—</span>}
                    </div>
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
