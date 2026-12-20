// หน้าที่ของไฟล์นี้ รับไฟล์สำรอง แสดงความคืบหน้าการกู้คืน และรายงานไฟล์ที่กู้คืนไม่ได้
import { useRef, useState } from "react";
import Swal from "sweetalert2";
import { TABLE_LABELS, fileName, makeBackup, readBackup, restoreBackup, saveBlob } from "../../lib/backup";

// Admin > Database management > Backup and restore.
const when = value => (value ? new Date(value).toLocaleString() : "unknown time");

function CountList({ counts }) {
  return (
    <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: "0.86rem" }}>
      {Object.keys(TABLE_LABELS).map(key => (
        <li key={key}>
          {TABLE_LABELS[key]}: <b>{counts?.[key] ?? 0}</b>
        </li>
      ))}
    </ul>
  );
}

export default function AdminBackup({ onDone }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState(null);
  const [chosen, setChosen] = useState(null);
  const input = useRef(null);

  async function backUp() {
    setBusy(true);
    setResult(null);
    try {
      const { blob, counts, files, failed } = await makeBackup(setStatus);
      saveBlob(blob, fileName());
      setResult({
        kind: failed.length ? "warn" : "ok",
        title: failed.length ? "The backup was saved, but some files are missing from it" : "The backup was saved",
        counts,
        text: `${files} uploaded file(s) are in it (${(blob.size / 1048576).toFixed(1)} MB).${failed.length ? ` ${failed.length} file(s) could not be read and are not in it: ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ", …" : ""}.` : ""}`,
      });
    } catch (error) {
      console.error(error);
      setResult({ kind: "error", title: "The backup could not be made", text: error.message });
    }
    setStatus("");
    setBusy(false);
  }

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setResult(null);
    setChosen(null);
    setBusy(true);
    setStatus("Checking the file…");
    try {
      const backup = await readBackup(file);
      setChosen({ name: file.name, backup });
    } catch (error) {
      setResult({ kind: "error", title: "This file cannot be restored", text: error.message });
    }
    setStatus("");
    setBusy(false);
  }

  async function restore() {
    const { backup } = chosen;
    const answer = await Swal.fire({
      icon: "warning",
      title: "Restore this backup?",
      html: `<div style="text-align:left;font-size:.9rem">
        <p style="margin:0 0 8px">Backup of <b>${when(backup.createdAt)}</b>: ${Object.values(backup.counts).reduce((sum, count) => sum + count, 0)} record(s) and ${backup.files} uploaded file(s).</p>
        <p style="margin:0 0 8px">Records and files that exist now with the same key are <b>replaced by the backup</b>. Nothing else is deleted.</p>
        <p style="margin:0">Enter your administrator password to confirm.</p>
      </div>`,
      input: "password",
      inputPlaceholder: "Administrator password",
      inputAttributes: { autocomplete: "current-password" },
      inputValidator: value => (value ? undefined : "Enter your password."),
      showCancelButton: true,
      confirmButtonText: "Restore",
      showLoaderOnConfirm: true,
      preConfirm: async password => {
        setBusy(true);
        const outcome = await restoreBackup(backup, password, setStatus);
        if (outcome.error) {
          Swal.showValidationMessage(/password/i.test(outcome.error) ? "Wrong password." : outcome.error);
          setBusy(false);
          return false;
        }
        return outcome;
      },
      allowOutsideClick: () => !Swal.isLoading(),
    });
    if (!answer.isConfirmed) {
      setBusy(false);
      setStatus("");
      return;
    }
    const { counts, uploaded, failed } = answer.value;
    setResult({
      kind: failed.length ? "warn" : "ok",
      title: failed.length ? "The data was restored, but some files could not be uploaded" : "The backup was restored",
      counts,
      text: `${uploaded} file(s) uploaded.${failed.length ? ` ${failed.length} could not be uploaded: ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ", …" : ""}.` : ""}`,
    });
    setChosen(null);
    setStatus("");
    await onDone?.();
    setBusy(false);
  }

  const box = { maxWidth: 720, padding: "18px 22px", border: "1.5px solid var(--border, #d6e0da)", borderRadius: 10, background: "#fff", marginBottom: 16 };
  const colour = { ok: "#166534", warn: "#92400e", error: "#991b1b" };

  return (
    <div className="view-panel active">
      <div style={box}>
        <div className="modal-section-title">Backup</div>
        <p style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>
          Saves <b>everything</b> in one .zip file: the applications, payments, status history, form review marks, AI checks, reports, certificates,
          on-site appointments, notes, signatories and assessors, and every uploaded document. Administrators and login accounts are not in it:
          they stay with the system.
        </p>
        <button className="topbar-btn primary" onClick={backUp} disabled={busy}>
          {busy && !chosen ? "Working…" : "⬇️ Download a backup"}
        </button>
      </div>

      <div style={box}>
        <div className="modal-section-title">Restore</div>
        <p style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>
          Puts a backup back into the system. Records and files with the same key are replaced by the backup; nothing else is deleted. It works on a
          system that still has the data and on one that was emptied. The people who own the applications must still have their accounts.
        </p>
        <input ref={input} type="file" accept=".zip,application/zip" style={{ display: "none" }} onChange={choose} />
        <button className="topbar-btn ghost" onClick={() => input.current?.click()} disabled={busy}>
          📂 Choose a backup file…
        </button>
        {chosen && (
          <div style={{ marginTop: 12, padding: "10px 14px", border: "1px solid var(--border, #d6e0da)", borderRadius: 8, background: "#f8fbf9" }}>
            <div style={{ fontSize: "0.88rem" }}>
              <b>{chosen.name}</b> · backup of {when(chosen.backup.createdAt)} · {chosen.backup.files} uploaded file(s)
            </div>
            <CountList counts={chosen.backup.counts} />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="topbar-btn primary" onClick={restore} disabled={busy}>
                ♻️ Restore this backup…
              </button>
              <button className="topbar-btn ghost" onClick={() => setChosen(null)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {status && <p role="status" style={{ fontSize: "0.88rem" }}>⏳ {status}</p>}
      {result && (
        <div style={{ ...box, borderColor: colour[result.kind], color: colour[result.kind] }}>
          <b>{result.kind === "ok" ? "✅ " : result.kind === "warn" ? "⚠️ " : "❌ "}{result.title}</b>
          <div style={{ fontSize: "0.86rem", color: "#222", marginTop: 4 }}>{result.text}</div>
          {result.counts && <CountList counts={result.counts} />}
        </div>
      )}
    </div>
  );
}
