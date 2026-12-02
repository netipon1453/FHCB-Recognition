// หน้าที่ของไฟล์นี้ จัดการรายชื่อผู้ประเมินสำหรับการตรวจสถานที่
import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { listAssessors, removeAssessor, saveAssessor } from "../../lib/assessors";

const muted = { fontSize: "0.8rem", color: "var(--text-muted)" };

// One assessor: the name as it is printed, an optional role, and whether they can be chosen for new appointments.
function AssessorRow({ assessor, onSaved, onRemoved, onCancel }) {
  const [name, setName] = useState(assessor.name ?? "");
  const [role, setRole] = useState(assessor.role ?? "");
  const [active, setActive] = useState(assessor.active ?? true);
  const [busy, setBusy] = useState(false);
  const isNew = !assessor.id;
  const changed = isNew || name !== assessor.name || role !== assessor.role || active !== assessor.active;

  async function save() {
    setBusy(true);
    const id = await saveAssessor({ id: assessor.id, name, role, active });
    setBusy(false);
    if (!id) {
      await Swal.fire({ icon: "error", title: "Could not save the assessor" });
      return;
    }
    await Swal.fire({ icon: "success", title: isNew ? "Assessor added" : "Saved", timer: 1400, showConfirmButton: false });
    await onSaved();
  }

  async function remove() {
    const answer = await Swal.fire({
      icon: "warning",
      title: `Remove ${assessor.name}?`,
      text: "Appointment letters already issued keep the name. To stop choosing this person for new appointments without losing the record, untick Active instead.",
      showCancelButton: true,
      confirmButtonText: "Remove",
      confirmButtonColor: "#b91c1c",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await removeAssessor(assessor.id);
    setBusy(false);
    if (ok) await onRemoved();
    else await Swal.fire({ icon: "error", title: "Could not remove the assessor" });
  }

  return (
    <div className="detail-entry" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8, opacity: active ? 1 : 0.7 }}>
      <input
        className="notes-area"
        style={{ minHeight: 0, height: 38, flex: "2 1 220px" }}
        value={name}
        placeholder="Name as printed, e.g. Dr. Jane Doe"
        onChange={event => setName(event.target.value)}
      />
      <input
        className="notes-area"
        style={{ minHeight: 0, height: 38, flex: "1 1 160px" }}
        value={role}
        placeholder="Role (optional), e.g. Lead assessor"
        onChange={event => setRole(event.target.value)}
      />
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.82rem" }}>
        <input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /> Active
      </label>
      <button className="topbar-btn primary" onClick={save} disabled={busy || !name.trim() || !changed}>
        💾 {isNew ? "Add" : "Save"}
      </button>
      {isNew ? (
        <button className="topbar-btn ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      ) : (
        <button className="topbar-btn ghost" onClick={remove} disabled={busy}>
          🗑️ Remove
        </button>
      )}
    </div>
  );
}

export default function AdminAssessors() {
  const [state, setState] = useState({ loading: true, assessors: [], unavailable: false });
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const result = await listAssessors();
    setState({ loading: false, ...result });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The assessors table is not set up yet. Run supabase-schema.sql first.</p>;
  }

  return (
    <div className="view-panel active">
      <p style={{ ...muted, marginBottom: 14, maxWidth: 700 }}>
        The assessors who visit on-site. When you prepare an appointment you tick who will go, and their names are printed
        in the appointment letter. Letters already issued keep the names they were issued with. Untick <b>Active</b> for someone who
        should not be offered any more.
      </p>

      {state.loading ? (
        <p style={{ fontSize: "0.85rem" }}>Loading…</p>
      ) : state.assessors.length === 0 && !adding ? (
        <p style={{ fontSize: "0.88rem", marginBottom: 12 }}>No assessors yet.</p>
      ) : (
        state.assessors.map(assessor => (
          <AssessorRow key={`${assessor.id}-${assessor.name}-${assessor.role}-${assessor.active}`} assessor={assessor} onSaved={load} onRemoved={load} />
        ))
      )}

      {adding ? (
        <AssessorRow
          assessor={{}}
          onCancel={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            await load();
          }}
          onRemoved={load}
        />
      ) : (
        <button className="topbar-btn primary" onClick={() => setAdding(true)}>
          ➕ Add assessor
        </button>
      )}
    </div>
  );
}
