// หน้าที่ของไฟล์นี้ จัดการรายชื่อผู้ประเมินสำหรับการตรวจสถานที่ (ตาราง ค้นหา กรองตามสถานะ เพิ่มหลายคน ส่งออก CSV)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import { ASSESSOR_COLUMNS, assessorsCsv, countViews, filterAssessors, VIEWS } from "../../lib/assessorList";
import { XLSX_TYPE, buildWorkbook, exportStamp, saveFile } from "../../lib/xlsx";
import { listAssessors, removeAssessor, saveAssessor } from "../../lib/assessors";

const muted = { fontSize: "0.8rem", color: "var(--text-muted)" };
const field = { minHeight: 0, height: 36, width: "100%" };

const fail = title => Swal.fire({ icon: "error", title });

// A row of the table. Shows the person; "Edit" turns the name and role into boxes. The Active switch saves at once.
function AssessorTableRow({ assessor, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(assessor.name);
  const [role, setRole] = useState(assessor.role);
  const [busy, setBusy] = useState(false);

  async function save(next) {
    setBusy(true);
    const id = await saveAssessor({ id: assessor.id, name, role, active: assessor.active, ...next });
    setBusy(false);
    if (!id) return fail("Could not save the assessor");
    setEditing(false);
    await onChanged();
  }

  async function remove() {
    const answer = await Swal.fire({
      icon: "warning",
      title: `Remove ${assessor.name}?`,
      text: "Appointment letters already issued keep the name. To stop offering this person for new appointments without losing the record, switch Active off instead.",
      showCancelButton: true,
      confirmButtonText: "Remove",
      confirmButtonColor: "#b91c1c",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await removeAssessor(assessor.id);
    setBusy(false);
    if (ok) await onChanged();
    else await fail("Could not remove the assessor");
  }

  return (
    <tr style={{ opacity: assessor.active ? 1 : 0.65 }}>
      <td>
        {editing ? (
          <input className="notes-area" style={field} value={name} onChange={event => setName(event.target.value)} aria-label="Name" />
        ) : (
          <b>{assessor.name}</b>
        )}
      </td>
      <td>
        {editing ? (
          <input className="notes-area" style={field} value={role} placeholder="Role (optional)" onChange={event => setRole(event.target.value)} aria-label="Role" />
        ) : (
          assessor.role || <span style={muted}>—</span>
        )}
      </td>
      <td>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: "0.82rem" }}>
          <input type="checkbox" checked={assessor.active} disabled={busy || editing} onChange={event => save({ active: event.target.checked, name: assessor.name, role: assessor.role })} />
          {assessor.active ? "Active" : "Inactive"}
        </label>
      </td>
      <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
        {editing ? (
          <>
            <button className="topbar-btn primary" onClick={() => save({})} disabled={busy || !name.trim()}>
              💾 Save
            </button>{" "}
            <button
              className="topbar-btn ghost"
              onClick={() => {
                setName(assessor.name);
                setRole(assessor.role);
                setEditing(false);
              }}
              disabled={busy}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="topbar-btn ghost" onClick={() => setEditing(true)} disabled={busy}>
              ✏️ Edit
            </button>{" "}
            <button className="topbar-btn ghost" onClick={remove} disabled={busy}>
              🗑️
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

// The box above the table for adding people. It stays open after each add, so many people can be added one after another:
// type the name, press Enter (or +), and the boxes are empty again for the next one.
function AddBox({ assessors, onAdded, onClose }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const nameBox = useRef(null);
  const duplicate = assessors.some(assessor => assessor.name.trim().toLowerCase() === name.trim().toLowerCase());
  const canAdd = !busy && name.trim() && !duplicate;

  async function add(event) {
    event.preventDefault();
    if (!canAdd) return;
    setBusy(true);
    const id = await saveAssessor({ name, role, active: true });
    setBusy(false);
    if (!id) return fail("Could not save the assessor");
    setName("");
    setRole("");
    await onAdded();
    nameBox.current?.focus();
  }

  return (
    <form className="detail-entry" style={{ marginBottom: 14 }} onSubmit={add}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input ref={nameBox} autoFocus className="notes-area" style={{ ...field, flex: "2 1 220px", width: "auto" }} value={name} placeholder="Name as printed, e.g. Dr. Jane Doe" onChange={event => setName(event.target.value)} />
        <input className="notes-area" style={{ ...field, flex: "1 1 160px", width: "auto" }} value={role} placeholder="Role (optional)" onChange={event => setRole(event.target.value)} />
        <div style={{ display: "flex", gap: 8, flex: "0 0 auto" }}>
          <button type="submit" className="topbar-btn primary" disabled={!canAdd} title="Add and keep adding" aria-label="Add this assessor">
            ➕
          </button>
          <button type="button" className="topbar-btn ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
      {duplicate && <p style={{ ...muted, color: "#b45309", marginTop: 6 }}>This name is already in the list.</p>}
    </form>
  );
}

export default function AdminAssessors() {
  const [state, setState] = useState({ loading: true, assessors: [], unavailable: false });
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const result = await listAssessors();
    setState({ loading: false, ...result });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => countViews(state.assessors), [state.assessors]);
  const rows = useMemo(() => filterAssessors(state.assessors, { view, query }), [state.assessors, view, query]);

  function exportCsv() {
    saveFile(["\uFEFF" + assessorsCsv(state.assessors)], "text/csv;charset=utf-8", "assessors.csv");
  }

  function exportExcel() {
    const workbook = buildWorkbook({
      sheetName: "Assessors",
      title: "CICOT · On-site assessors",
      subtitle: `${counts.all} assessors  ·  ${counts.active} active  ·  ${exportStamp()}`,
      columns: ASSESSOR_COLUMNS,
      rows: state.assessors,
    });
    saveFile([workbook], XLSX_TYPE, "assessors.xlsx");
  }

  if (state.unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The assessors table is not set up yet. Run supabase-schema.sql first.</p>;
  }

  return (
    <div className="view-panel active">
      <p style={{ ...muted, marginBottom: 14, maxWidth: 700 }}>
        The assessors who visit on-site. When you prepare an appointment you tick who will go, and their names are printed in the appointment
        letter. Letters already issued keep the names they were issued with. Switch <b>Active</b> off for someone who should not be offered any more.
      </p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <div className="queue-chips" style={{ margin: 0 }}>
          {VIEWS.map(([key, label]) => (
            <button key={key} className={`queue-chip${view === key ? " active" : ""}`} onClick={() => setView(key)}>
              {label} <span>{counts[key]}</span>
            </button>
          ))}
        </div>
        <input className="notes-area" style={{ ...field, flex: "1 1 200px", width: "auto", maxWidth: 320 }} value={query} placeholder="Search name or role" onChange={event => setQuery(event.target.value)} />
        <button className="topbar-btn ghost" onClick={exportExcel} disabled={!state.assessors.length}>
          ⬇️ Export Excel
        </button>
        <button className="topbar-btn ghost" onClick={exportCsv} disabled={!state.assessors.length} title="Plain text, for importing into other systems">
          CSV
        </button>
        {!adding && (
          <button className="topbar-btn primary" onClick={() => setAdding(true)}>
            ➕ Add assessor
          </button>
        )}
      </div>

      {adding && (
        <AddBox
          assessors={state.assessors}
          onAdded={load}
          onClose={() => setAdding(false)}
        />
      )}

      {state.loading ? (
        <p style={{ fontSize: "0.85rem" }}>Loading…</p>
      ) : state.assessors.length === 0 ? (
        <p style={{ fontSize: "0.88rem" }}>No assessors yet. Press ➕ Add assessor, then keep adding.</p>
      ) : rows.length === 0 ? (
        <p style={{ fontSize: "0.88rem" }}>Nobody matches this search.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map(assessor => (
                <AssessorTableRow key={`${assessor.id}-${assessor.name}-${assessor.role}-${assessor.active}`} assessor={assessor} onChanged={load} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
