// หน้าที่ของไฟล์นี้ แสดงและเพิ่มหมายเหตุของแอดมินในใบสมัคร
import { useState } from "react";
import { addNote } from "../../lib/notes";

// The box for a note about the application (internal: only administrators see it). Notes, the reasons written while deciding and the
// steps of the application are shown together in one history by the History and files tab.
export default function AdminNotes({ app, onAdded }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    if (!draft.trim()) return;
    setBusy(true);
    const saved = await addNote(app.id, draft);
    if (saved) {
      setError("");
      setDraft("");
      await onAdded?.();
    } else {
      setError("Could not save the note.");
    }
    setBusy(false);
  }

  return (
    <>
      <div className="modal-section-title">Officer notes (internal)</div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 6 }}>
        Only administrators can see these notes. They appear in the history below with your name and the time, and the latest one is shown at the top of the application.
      </p>
      <textarea
        className="notes-area"
        style={{ minHeight: 70 }}
        placeholder="Write a note for the team: what you checked, what to look at next, why something was decided…"
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") add();
        }}
      />
      <button onClick={add} className="topbar-btn primary" style={{ marginTop: 8 }} disabled={busy || !draft.trim()}>
        ➕ Add note
      </button>
      {error && <p style={{ fontSize: "0.85rem", color: "#c0392b" }}>{error}</p>}
    </>
  );
}
