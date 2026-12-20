// หน้าที่ของไฟล์นี้ ให้แอดมินดู เพิ่ม แก้ และลบแถวในตารางฐานข้อมูลโดยตรง ผ่านฟอร์มที่ใช้ง่าย (สิทธิ์จริงคุมด้วย RLS ของแต่ละตาราง)
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { TABLE_LABELS } from "../../lib/backup";
import { confirmAction, notifySuccess, notifyWarning } from "../../lib/notify";

const PAGE = 50;
const KEY = { signature_defaults: "doc_type" };
const keyOf = table => KEY[table] ?? "id";
// fields the database fills in by itself: shown, never typed
const automatic = (field, table) => field === keyOf(table) && field === "id" || /_at$/.test(field);

// "application_code" -> "Application code"
const labelOf = field => field.charAt(0).toUpperCase() + field.slice(1).replace(/_/g, " ");
const isDate = value => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value);

function shown(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "✅ Yes" : "❌ No";
  if (isDate(value)) return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  if (Array.isArray(value)) return `${value.length} item(s)`;
  if (typeof value === "object") return `${Object.keys(value).length} field(s)`;
  return String(value);
}

// The kind of a column, guessed from the values in the rows shown.
function kindOf(rows, field) {
  const value = rows.map(row => row[field]).find(item => item !== null && item !== undefined);
  if (typeof value === "boolean") return "yesno";
  if (typeof value === "number") return "number";
  if (value && typeof value === "object") return "data";
  if (typeof value === "string" && value.length > 80) return "long";
  return "text";
}

const toInput = (value, kind) =>
  kind === "yesno" ? Boolean(value) : value === null || value === undefined ? "" : kind === "data" ? JSON.stringify(value, null, 2) : String(value);

function fromInput(input, kind, field) {
  if (kind === "yesno") return input;
  if (input === "") return null;
  if (kind === "number") {
    const number = Number(input);
    if (Number.isNaN(number)) throw new Error(`"${labelOf(field)}" must be a number.`);
    return number;
  }
  if (kind === "data") {
    try {
      return JSON.parse(input);
    } catch {
      throw new Error(`"${labelOf(field)}" is not written correctly. Check the brackets and quotes.`);
    }
  }
  return input;
}

export default function AdminDatabase() {
  const [table, setTable] = useState("fhcb_applications");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [state, setState] = useState({ rows: [], count: 0, error: "", loading: true });
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);

  async function load() {
    setState(current => ({ ...current, loading: true }));
    const { data, count, error } = await supabase.from(table).select("*", { count: "exact" }).range(page * PAGE, page * PAGE + PAGE - 1);
    setState({ rows: data ?? [], count: count ?? 0, error: error?.message ?? "", loading: false });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, page]);

  const key = keyOf(table);
  const columns = state.rows.length ? Object.keys(state.rows[0]) : [];
  const kinds = Object.fromEntries(columns.map(field => [field, kindOf(state.rows, field)]));
  const editable = columns.filter(field => !automatic(field, table));
  const pages = Math.max(1, Math.ceil(state.count / PAGE));
  const needle = search.trim().toLowerCase();
  const visible = needle ? state.rows.filter(row => JSON.stringify(row).toLowerCase().includes(needle)) : state.rows;
  // the first few plain columns fit on screen; the rest are seen when a row is opened
  // (internal ids are left out: they mean nothing to a reader)
  const readable = columns.filter(field => kinds[field] !== "data" && kinds[field] !== "long" && !/(^|_)id$/.test(field));
  const listed = (readable.length ? readable : columns).slice(0, 6);

  function chooseTable(name) {
    setTable(name);
    setPage(0);
    setSearch("");
    setEditing(null);
  }

  function open(row) {
    setEditing(row);
    setValues(Object.fromEntries(editable.map(field => [field, toInput(row[field], kinds[field])])));
  }

  function create() {
    setEditing({ isNew: true });
    setValues(Object.fromEntries(editable.map(field => [field, toInput(null, kinds[field])])));
  }

  async function remove(row) {
    const agreed = await confirmAction({
      title: "Delete this record?",
      text: `${TABLE_LABELS[table]}: ${shown(row.application_code ?? row.name ?? row[key])}\nIt is deleted for good and can only be brought back from a backup. Records that belong to it may be deleted too.`,
      confirmText: "Yes, delete it",
      danger: true,
    });
    if (!agreed) return;
    setBusy(true);
    const { data, error } = await supabase.from(table).delete().eq(key, row[key]).select();
    setBusy(false);
    if (error || !data?.length) {
      notifyWarning(error?.message ?? "Nothing was deleted. You may not be allowed to delete from this table.");
      return;
    }
    notifySuccess("Deleted.");
    if (editing?.[key] === row[key]) setEditing(null);
    load();
  }

  async function save(event) {
    event.preventDefault();
    let next;
    try {
      next = Object.fromEntries(editable.map(field => [field, fromInput(values[field], kinds[field], field)]));
    } catch (failure) {
      notifyWarning(failure.message);
      return;
    }
    const changes = editing.isNew
      ? Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null))
      : Object.fromEntries(Object.entries(next).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(editing[field] ?? null)));
    if (!Object.keys(changes).length) {
      if (editing.isNew) notifyWarning("Fill in at least one field.");
      else setEditing(null);
      return;
    }
    const agreed = await confirmAction({
      title: editing.isNew ? "Add this record?" : "Save these changes?",
      text: `${TABLE_LABELS[table]}\nChanged: ${Object.keys(changes).map(labelOf).join(", ")}\nIt is saved straight away, without the emails and history the other pages make.`,
      confirmText: editing.isNew ? "Yes, add it" : "Yes, save",
    });
    if (!agreed) return;
    setBusy(true);
    const { data, error } = editing.isNew
      ? await supabase.from(table).insert(changes).select()
      : await supabase.from(table).update(changes).eq(key, editing[key]).select();
    setBusy(false);
    if (error || !data?.length) {
      notifyWarning(error?.message ?? "Nothing was saved. You may not be allowed to change this table.");
      return;
    }
    notifySuccess(editing.isNew ? "Added." : "Saved.");
    setEditing(null);
    load();
  }

  return (
    <div className="view-panel active">
      <div className="form-banner issue">
        ⚠️ Changes here are saved straight to the database, without emails or history. Use the other pages when they can do the job.
      </div>

      <div className="queue-chips">
        <label>
          <strong>Table</strong>{" "}
          <select value={table} onChange={event => chooseTable(event.target.value)} style={{ padding: 6 }}>
            {Object.entries(TABLE_LABELS).map(([name, label]) => (
              <option key={name} value={name}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      {editing ? (
        <form onSubmit={save} className="db-form">
          <h3>{editing.isNew ? `➕ New record in ${TABLE_LABELS[table]}` : `✏️ Edit record in ${TABLE_LABELS[table]}`}</h3>
          {!editing.isNew && (
            <p className="queue-sub">
              {columns.filter(field => automatic(field, table)).map(field => `${labelOf(field)}: ${shown(editing[field])}`).join(" · ")}
            </p>
          )}
          {editable.map(field => (
            <label key={field} style={{ display: "block", margin: "10px 0" }}>
              <strong>{labelOf(field)}</strong>
              {kinds[field] === "yesno" ? (
                <input type="checkbox" style={{ marginLeft: 8 }} checked={values[field]} onChange={event => setValues({ ...values, [field]: event.target.checked })} />
              ) : kinds[field] === "data" || kinds[field] === "long" ? (
                <>
                  {kinds[field] === "data" && <small className="queue-sub"> (structured data, edit with care)</small>}
                  <textarea className="notes-area" rows={kinds[field] === "data" ? 8 : 4} style={{ width: "100%", fontFamily: kinds[field] === "data" ? "monospace" : undefined }} value={values[field]} onChange={event => setValues({ ...values, [field]: event.target.value })} />
                </>
              ) : (
                <input type={kinds[field] === "number" ? "number" : "text"} style={{ display: "block", width: "100%", padding: 6 }} value={values[field]} onChange={event => setValues({ ...values, [field]: event.target.value })} />
              )}
            </label>
          ))}
          <button type="submit" className="topbar-btn primary" disabled={busy}>{editing.isNew ? "Add record" : "Save changes"}</button>{" "}
          <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
        </form>
      ) : (
        <>
          <div className="queue-chips">
            <input type="search" placeholder="🔍 Search this page…" aria-label="Search" value={search} onChange={event => setSearch(event.target.value)} style={{ padding: 6, minWidth: 240 }} />
            <button type="button" className="topbar-btn primary" onClick={create} disabled={!columns.length}>➕ Add record</button>
            <button type="button" className="topbar-btn ghost" onClick={load}>🔄 Reload</button>
            <span className="queue-sub">{state.count} record(s) · page {page + 1} of {pages}</span>
            <button type="button" className="topbar-btn ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>← Previous</button>
            <button type="button" className="topbar-btn ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next →</button>
          </div>

          {state.error && <div role="alert" className="form-banner issue">{state.error}</div>}
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  {listed.map(field => <th key={field}>{labelOf(field)}</th>)}
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.loading && <tr><td className="tbl-no-data" colSpan={listed.length + 1}>Loading…</td></tr>}
                {!state.loading && !visible.length && (
                  <tr><td className="tbl-no-data" colSpan={listed.length + 1}>{needle ? "Nothing on this page matches the search." : "No records yet."}</td></tr>
                )}
                {!state.loading && visible.map(row => (
                  <tr key={String(row[key])}>
                    {listed.map(field => (
                      <td key={field} title={shown(row[field])}>{shown(row[field]).slice(0, 40)}</td>
                    ))}
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="topbar-btn ghost" onClick={() => open(row)}>✏️ Edit</button>{" "}
                      <button type="button" className="topbar-btn ghost" disabled={busy} onClick={() => remove(row)}>🗑️ Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
