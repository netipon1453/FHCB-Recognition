// หน้าที่ของไฟล์นี้ แสดงการแจ้งเตือนกิจกรรมใบสมัครในส่วนหัวของแอดมิน
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deleteAlerts, fetchMarks, markRead, markUnread, restoreAlerts } from "../../lib/notifications";

const SHOW_DAYS = 14;
const WAITING_DAYS = 3;
const ICONS = { submitted: "📝", corrected: "🔁", paid: "💳", appointment: "📅", ai: "🤖", ai_failed: "⚠️" };

const dayLabel = time => {
  const day = new Date(time).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  if (day === today) return "Today";
  if (day === today - 86400000) return "Yesterday";
  return new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
};

const ago = time => {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
};

// The notification centre of the admin pages.
//  - Unread / All: what the applicants did (a new application, corrections sent back, a payment, a reply about the on-site visit)
//    and AI checks that ended (the report drafts are ready, or the check broke off).
//    Each one is read or unread for this administrator, and the mark follows them to any browser.
//  - Needs action: applications that have been waiting for a decision for a few days. It is not about being new, so it is not "read".
export default function AdminBell({ apps, onOpen }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("unread");
  const [read, setRead] = useState(() => new Set());
  const [deleted, setDeleted] = useState(() => new Set());
  const [undo, setUndo] = useState(null);
  const undoTimer = useRef(null);
  const [shared, setShared] = useState(true);
  const [place, setPlace] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const box = useRef(null);

  const loadMarks = useCallback(async () => {
    const { read: readIds, deleted: deletedIds, shared: sharedMarks } = await fetchMarks();
    setRead(readIds);
    setDeleted(deletedIds);
    setShared(sharedMarks);
  }, []);
  useEffect(() => {
    loadMarks();
  }, [loadMarks]);

  const alerts = useMemo(() => {
    const since = Date.now() - SHOW_DAYS * 86400000;
    return apps
      .flatMap(app => (app.alerts || []).map(alert => ({ ...alert, appId: app.id, ref: app.ref, org: app.org })))
      .filter(alert => alert.time >= since && !deleted.has(alert.id))
      .sort((a, b) => b.time - a.time)
      .slice(0, 60);
  }, [apps, deleted]);

  // Waiting for a decision: submitted or under review and untouched for a while. Longest first.
  const waiting = useMemo(
    () =>
      apps
        .filter(app => app.status === "pending" || app.status === "review")
        .map(app => ({ app, days: Math.floor((Date.now() - (app.submittedAt ?? Date.now())) / 86400000) }))
        .filter(item => item.days >= WAITING_DAYS)
        .sort((a, b) => b.days - a.days),
    [apps],
  );

  const unreadAlerts = alerts.filter(alert => !read.has(alert.id));
  const badge = unreadAlerts.length + waiting.length;
  const shown = tab === "unread" ? unreadAlerts : tab === "all" ? alerts : [];
  const readIds = alerts.filter(alert => read.has(alert.id)).map(alert => alert.id);

  useEffect(() => {
    if (!open) return undefined;
    const close = event => !box.current?.contains(event.target) && setOpen(false);
    const escape = event => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  // Every change can be taken back for a few seconds.
  const offer = (message, undoFn) => {
    clearTimeout(undoTimer.current);
    setUndo({ message, undoFn });
    undoTimer.current = setTimeout(() => setUndo(null), 8000);
  };
  const addTo = (setter, ids) => setter(current => new Set([...current, ...ids]));
  const removeFrom = (setter, ids) => setter(current => new Set([...current].filter(id => !ids.includes(id))));

  const read_ = ids => {
    addTo(setRead, ids);
    markRead(ids);
  };
  const unread_ = ids => {
    removeFrom(setRead, ids);
    markUnread(ids);
  };
  const markAll = () => {
    const ids = unreadAlerts.map(alert => alert.id);
    read_(ids);
    // The Unread list would be empty now and look as if everything was gone: show them where they still are.
    setTab("all");
    offer(`${ids.length} marked as read`, () => {
      unread_(ids);
      setTab("unread");
    });
  };
  const hide = (ids, message) => {
    addTo(setDeleted, ids);
    deleteAlerts(ids);
    offer(message, () => {
      removeFrom(setDeleted, ids);
      restoreAlerts(ids);
    });
  };

  const toggle = event => {
    // the panel is fixed to the screen so that a scrolling row around the bell cannot cut it off
    const rect = event.currentTarget.getBoundingClientRect();
    setPlace({ top: rect.bottom + 8, left: Math.max(12, Math.min(rect.left, window.innerWidth - 412)) });
    if (!open) loadMarks();
    setConfirming(false);
    setOpen(!open);
  };

  const go = (appId, alert) => {
    if (alert) read_([alert.id]);
    setOpen(false);
    onOpen(appId, alert);
  };

  return (
    <div className="admin-bell" ref={box}>
      <button
        type="button"
        className={`admin-bell-btn${badge ? " has-new" : ""}`}
        aria-expanded={open}
        aria-label={badge ? `Notifications, ${badge} need attention` : "Notifications"}
        title="Notifications"
        onClick={toggle}
      >
        <span aria-hidden="true">🔔</span>
        {badge > 0 && <span className="admin-bell-count">{badge > 99 ? "99+" : badge}</span>}
      </button>

      {open && (
        <div className="admin-bell-panel" role="dialog" aria-label="Notifications" style={place ?? undefined}>
          <div className="admin-bell-head">
            <b>Notifications</b>
            <button type="button" className="topbar-btn ghost" onClick={markAll} disabled={!unreadAlerts.length}>
              Mark all as read
            </button>
          </div>

          <div className="admin-bell-tabs" role="tablist">
            {[
              ["unread", "Unread", unreadAlerts.length],
              ["all", "All", 0],
              ["waiting", "Needs action", waiting.length],
            ].map(([key, label, count]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => { setTab(key); setConfirming(false); }}>
                {label}
                {count > 0 && <span className="admin-bell-tab-count">{count}</span>}
              </button>
            ))}
          </div>

          {tab === "waiting" ? (
            waiting.length ? (
              <ul>
                {waiting.map(({ app, days }) => (
                  <li key={app.id}>
                    <button type="button" className="admin-bell-item" onClick={() => go(app.id)}>
                      <span className="admin-bell-icon waiting" aria-hidden="true">⏳</span>
                      <span className="admin-bell-body">
                        <span className="admin-bell-what">
                          Waiting <b>{days} days</b> for a decision
                        </span>
                        <span className="admin-bell-org">{app.org}</span>
                        <small>
                          {app.ref} · {app.status === "review" ? "Under review" : "Not reviewed yet"}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="admin-bell-empty">Nothing has been waiting more than {WAITING_DAYS} days.</p>
            )
          ) : shown.length ? (
            <ul>
              {shown.map((alert, index) => {
                const day = dayLabel(alert.time);
                const heading = index === 0 || day !== dayLabel(shown[index - 1].time);
                const unread = !read.has(alert.id);
                return (
                  <li key={alert.id}>
                    {heading && <div className="admin-bell-day">{day}</div>}
                    <div className="admin-bell-row">
                    <button type="button" className={`admin-bell-item${unread ? " unread" : ""}`} onClick={() => go(alert.appId, alert)}>
                      <span className={`admin-bell-icon ${alert.kind}`} aria-hidden="true">{ICONS[alert.kind] ?? "•"}</span>
                      <span className="admin-bell-body">
                        <span className="admin-bell-what">
                          {alert.text}
                          {alert.detail && <b> · {alert.detail}</b>}
                        </span>
                        <span className="admin-bell-org">{alert.org}</span>
                        <small>
                          {alert.ref} · {ago(alert.time)}
                        </small>
                      </span>
                      {unread && <span className="admin-bell-dot" aria-label="Unread" />}
                    </button>
                    <span className="admin-bell-actions">
                      <button type="button" title={unread ? "Mark as read" : "Mark as unread"} aria-label={unread ? "Mark as read" : "Mark as unread"} onClick={() => (unread ? read_([alert.id]) : unread_([alert.id]))}>
                        {unread ? "✓" : "○"}
                      </button>
                      <button type="button" title="Delete" aria-label="Delete this notification" onClick={() => hide([alert.id], "Notification deleted")}>
                        🗑
                      </button>
                    </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="admin-bell-empty">{tab === "unread" ? "You are all caught up." : `Nothing in the last ${SHOW_DAYS} days.`}</p>
          )}

          {/* only where the read ones are listed, so nothing is deleted without being seen */}
          {tab === "all" && readIds.length > 0 && (
            <div className="admin-bell-foot">
              {confirming ? (
                <>
                  <span role="alert">Delete {readIds.length} read notification(s)?</span>
                  <button type="button" className="topbar-btn ghost" autoFocus onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="topbar-btn admin-bell-danger"
                    onClick={() => {
                      setConfirming(false);
                      hide(readIds, `${readIds.length} read notification(s) deleted`);
                    }}
                  >
                    Delete
                  </button>
                </>
              ) : (
                <button type="button" className="topbar-btn ghost" onClick={() => setConfirming(true)}>
                  Delete all read
                </button>
              )}
            </div>
          )}
          {undo && (
            <div className="admin-bell-undo" role="status">
              <span>{undo.message}</span>
              <button
                type="button"
                onClick={() => {
                  undo.undoFn();
                  setUndo(null);
                }}
              >
                Undo
              </button>
            </div>
          )}
          {!shared && <p className="admin-bell-note">Read marks are saved in this browser only.</p>}
        </div>
      )}
    </div>
  );
}
