// หน้าที่ของไฟล์นี้ หน้า Activity log ของแอดมิน: อ่านบันทึกจากฐานข้อมูล (อ่านอย่างเดียว) แล้วแสดงเป็นรายการเดียว
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { ACTIVITY_TYPES, buildActivity, filterActivity } from "../../lib/activityLog";

const PER_SOURCE = 200;
const PAGE = 100;

// [name used by buildActivity, table, columns, newest first by]. Long contents (e-mail bodies, AI results) are not read.
const SOURCES = [
  ["events", "application_events", "id, application_id, from_status, to_status, note, actor_email, created_at", "created_at"],
  ["formReviews", "application_form_reviews", "application_id, form_no, status, reviewed_by_email, reviewed_at", "reviewed_at"],
  ["aiReviews", "ai_reviews", "id, application_id, status, model, error, created_at, finished_at, paused_at", "created_at"],
  ["payments", "payments", "id, application_id, status, amount_satang, currency, method, created_at, updated_at", "created_at"],
  ["emails", "email_outbox", "id, application_id, to_email, subject, error, created_at, sent_at", "created_at"],
  ["reports", "application_reports", "id, application_id, source, title, created_at, sent_at", "created_at"],
  ["certificates", "application_certificates", "id, application_id, kind, number, issued_at", "issued_at"],
  ["appointments", "onsite_appointments", "id, application_id, round, status, result, result_note, applicant_note, created_at, responded_at, completed_at", "created_at"],
  ["notes", "application_note_entries", "id, application_id, author_email, body, created_at", "created_at"],
  ["resets", "data_reset_log", "id, admin_email, categories, reset_at", "reset_at"],
];

async function readActivity() {
  const rows = {};
  const missing = [];
  await Promise.all(
    SOURCES.map(async ([name, table, columns, order]) => {
      const { data, error } = await supabase.from(table).select(columns).order(order, { ascending: false }).limit(PER_SOURCE);
      if (error) {
        console.warn(`Activity log: ${table}`, error.message);
        missing.push(table);
      }
      rows[name] = data ?? [];
    }),
  );
  return { list: buildActivity(rows), missing };
}

const when = time => new Date(time).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function AdminActivity({ apps, onOpen }) {
  const [data, setData] = useState(null);
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(() => {
    readActivity()
      .then(setData)
      .catch(error => {
        console.error(error);
        setData({ list: [], missing: ["the database"] });
      });
  }, []);
  useEffect(load, [load]);

  const items = filterActivity(data?.list ?? [], apps, { type, search });
  const choose = next => {
    setType(next);
    setShown(PAGE);
  };

  return (
    <div className="view-panel active">
      <div className="queue-chips" role="group" aria-label="Kind of activity">
        {[{ key: "", label: "All" }, ...ACTIVITY_TYPES].map(option => (
          <button key={option.key} type="button" className={`queue-chip${type === option.key ? " active" : ""}`} aria-pressed={type === option.key} onClick={() => choose(option.key)}>
            {option.label}
          </button>
        ))}
      </div>

      <div className="tbl-card">
        <div className="tbl-card-header">
          <h3>{data ? `${items.length} record(s)` : "Loading…"}</h3>
          <div className="tbl-filters">
            <input
              type="text"
              placeholder="🔍 Name, reference, officer, text…"
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setShown(PAGE);
              }}
            />
            <button type="button" className="topbar-btn ghost" onClick={load}>
              Refresh
            </button>
          </div>
        </div>

        {data?.missing.length > 0 && (
          <p className="form-banner issue" role="alert">
            Could not read: {data.missing.join(", ")}. The list is not complete.
          </p>
        )}

        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Activity</th>
                <th>Application</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {data && items.length === 0 && (
                <tr>
                  <td colSpan="4">
                    <div className="tbl-no-data">No activity matches this filter.</div>
                  </td>
                </tr>
              )}
              {items.slice(0, shown).map(item => (
                <tr key={item.id}>
                  <td className="activity-when">{when(item.time)}</td>
                  <td>
                    <div className={`activity-title${item.tone === "bad" ? " bad" : ""}`}>
                      <span aria-hidden="true">{ACTIVITY_TYPES.find(option => option.key === item.type)?.icon}</span> {item.title}
                    </div>
                    {item.detail && <div className="queue-sub">{item.detail}</div>}
                  </td>
                  <td>
                    {item.app ? (
                      <button type="button" className="activity-app" onClick={() => onOpen(item.app.id)}>
                        {item.app.org}
                        <small>{item.app.ref}</small>
                      </button>
                    ) : (
                      <span className="queue-sub">—</span>
                    )}
                  </td>
                  <td className="queue-sub">{item.actor || "System"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {items.length > shown && (
          <p className="activity-more">
            <button type="button" className="topbar-btn ghost" onClick={() => setShown(shown + PAGE)}>
              Show more ({items.length - shown} left)
            </button>
          </p>
        )}
      </div>
      <p className="queue-sub activity-foot">
        Newest {PER_SOURCE} records of each kind. Form review shows the current mark of each form, not earlier changes. Sign-ins and page views are not recorded.
      </p>
    </div>
  );
}
