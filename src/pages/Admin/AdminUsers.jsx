// หน้าที่ของไฟล์นี้ แสดงรายชื่อผู้ใช้ทั้งหมด (บัญชีผู้สมัครดูอย่างเดียว) เพิ่มและถอนสิทธิ์แอดมิน และรวมแท็บจัดการแอดมินไว้ในหน้าเดียว
import { useCallback, useEffect, useState } from "react";
import { addAdmin, listUsers, removeAdmin } from "../../lib/admins";
import { confirmAction } from "../../lib/notify";
import { ADD_RESULT, REMOVE_RESULT, removalWarning } from "../../lib/team";
import { USER_FILTERS, adminBlocker, countUsers, filterUsers } from "../../lib/users";
import AdminTeam from "./AdminTeam";

// The database returns at most this many rows in one request.
const PAGE_LIMIT = 1000;

const day = value => (value ? new Date(value).toLocaleDateString("en-GB") : "—");
const moment = value => (value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never");

function UserList({ team, myId, apps }) {
  const [state, setState] = useState({ users: [], loading: true, unavailable: false });
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    const { users, unavailable } = await listUsers();
    setState({ users, unavailable, loading: false });
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function finish(result, texts, good) {
    setMessage({ ok: result === good, text: texts[result] ?? "It could not be saved. Try again." });
    await Promise.all([load(), team.reload()]);
    setBusy(false);
  }

  async function makeAdmin(user) {
    const agreed = await confirmAction({
      title: "Make this account an administrator?",
      text: `${user.email} will see every application and be able to decide on them, manage other administrators and delete data.`,
      confirmText: "Make administrator",
    });
    if (!agreed) return;
    setBusy(true);
    await finish(await addAdmin(user.email), ADD_RESULT, "added");
  }

  async function dropAdmin(user) {
    const agreed = await confirmAction({
      title: "Remove administrator rights?",
      text: removalWarning(user.email, apps.filter(app => app.ownerId === user.user_id).length),
      confirmText: "Remove",
      danger: true,
    });
    if (!agreed) return;
    setBusy(true);
    await finish(await removeAdmin(user.user_id), REMOVE_RESULT, "removed");
  }

  if (state.loading) return <p>Loading…</p>;
  if (state.unavailable) {
    return (
      <p className="form-banner issue" role="alert">
        The list of users is not available. The database update for it (20261204140000_fhcb_user_list.sql) has not been applied yet, or the
        database cannot be reached.
      </p>
    );
  }

  const counts = countUsers(state.users);
  const names = new Map(team.admins.map(admin => [admin.user_id, admin.display_name]));
  const visible = filterUsers(state.users.map(user => ({ ...user, display_name: names.get(user.user_id) })), filter, search);

  return (
    <>
      <div className="queue-chips" role="group" aria-label="Which users to show">
        {USER_FILTERS.map(([key, label]) => (
          <button key={key} type="button" className={`queue-chip${filter === key ? " active" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {label} <span>{counts[key]}</span>
          </button>
        ))}
      </div>

      {message && (
        <p className={`form-banner ${message.ok ? "ok" : "issue"}`} role="status">
          {message.text}
        </p>
      )}
      {state.users.length >= PAGE_LIMIT && <p className="form-banner issue">Only the {PAGE_LIMIT} newest accounts are listed.</p>}

      <div className="tbl-card">
        <div className="tbl-card-header">
          <h3>Users ({visible.length})</h3>
          <div className="tbl-filters">
            <input type="text" placeholder="🔍 Name, email, organisation, reference…" aria-label="Search users" value={search} onChange={event => setSearch(event.target.value)} />
          </div>
        </div>
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Registered</th>
                <th>Last sign-in</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan="4">
                    <div className="tbl-no-data">No user matches.</div>
                  </td>
                </tr>
              ) : (
                visible.map(user => {
                  const blocker = adminBlocker(user);
                  return (
                    <tr key={user.user_id}>
                      <td>
                        {user.display_name && <div className="team-name">{user.display_name}</div>}
                        <div className="user-email">{user.email}</div>
                        {user.org_name && <div className="queue-sub">{user.org_name}</div>}
                        {!user.email_confirmed_at && <span className="user-flag">Email not confirmed</span>}
                      </td>
                      <td>{day(user.created_at)}</td>
                      <td>{moment(user.last_sign_in_at)}</td>
                      <td>
                        {user.is_admin ? (
                          <div className="user-role">
                            <span className="team-you">Administrator</span>
                            {user.user_id === myId ? (
                              <span className="queue-sub">You</span>
                            ) : (
                              <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => dropAdmin(user)}>
                                Remove administrator
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div>Applicant</div>
                            {blocker ? (
                              <div className="queue-sub">Cannot be an administrator: {blocker.toLowerCase()}</div>
                            ) : (
                              <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => makeAdmin(user)}>
                                Make administrator
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default function AdminUsers({ team, myId, apps }) {
  const [tab, setTab] = useState("users");
  return (
    <>
      <div className="user-tabs" role="tablist">
        {[
          ["users", "All users"],
          ["admins", "Administrators"],
        ].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "users" ? (
        <div className="view-panel active">
          <UserList team={team} myId={myId} apps={apps} />
        </div>
      ) : (
        <AdminTeam team={team} myId={myId} apps={apps} />
      )}
    </>
  );
}
