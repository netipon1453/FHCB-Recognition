// หน้าที่ของไฟล์นี้ ให้แอดมินเลือกขอบเขตและยืนยันก่อนสั่งล้างข้อมูล
import { useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import { COUNT_LABELS, KINDS, clearData, fetchScopeCounts } from "../../lib/dataReset";

const DANGER = "#b91c1c";

// Admin > Clear documents: the administrator chooses what to delete (whole applications, or only one kind of record) and for which
// applications. It cannot be undone, so it asks for the administrator's own password, which the database checks again.
export default function AdminDataReset({ apps = [], onDone }) {
  const [scope, setScope] = useState("all");
  const [selected, setSelected] = useState(() => new Set());
  const [search, setSearch] = useState("");
  const [kinds, setKinds] = useState(() => new Set());
  const [counts, setCounts] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const ids = scope === "selected" ? [...selected] : null;
  const idsKey = ids ? ids.join(",") : "all";

  useEffect(() => {
    let cancelled = false;
    setCounts(null);
    fetchScopeCounts(ids).then(next => !cancelled && setCounts(next));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  const visible = useMemo(() => {
    const text = search.trim().toLowerCase();
    return apps.filter(app => !text || [app.ref, app.org, app.country].some(field => String(field || "").toLowerCase().includes(text)));
  }, [apps, search]);

  const toggle = (set, setter, key) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  };

  const wholeApplications = kinds.has("applications");
  const chosen = KINDS.filter(kind => (wholeApplications ? kind.key === "applications" : kinds.has(kind.key)));
  const nothingToDo = !chosen.length || (scope === "selected" && !selected.size);

  async function clear() {
    // an application takes all attached records with it, so those are listed too
    const rows = (wholeApplications ? Object.keys(COUNT_LABELS).filter(key => key !== "applications") : []).concat(chosen.map(kind => kind.key));
    const listed = [...new Set(wholeApplications ? ["applications", ...rows] : rows)];
    const html = listed.map(key => `<li>${COUNT_LABELS[key]}: <b>${counts?.[key] ?? "?"}</b></li>`).join("");
    const where = scope === "all" ? "for <b>every application</b>" : `for the <b>${selected.size} selected application(s)</b>`;

    const answer = await Swal.fire({
      icon: "warning",
      title: "Delete the selected data?",
      html: `<div style="text-align:left;font-size:.9rem">
        <p style="margin:0 0 8px">This permanently deletes the following ${where}${wholeApplications || chosen.some(kind => kind.key === "files") ? ", and the uploaded files" : ""}. <b>It cannot be undone.</b></p>
        <ul style="margin:0 0 10px;padding-left:18px">${html}</ul>
        <p style="margin:0 0 8px">Administrators, signatures and settings stay. The deletion is recorded in a log that is never deleted.</p>
        <p style="margin:0">Enter your administrator password to confirm.</p>
      </div>`,
      input: "password",
      inputPlaceholder: "Administrator password",
      inputAttributes: { autocomplete: "current-password" },
      inputValidator: value => (value ? undefined : "Enter your password."),
      showCancelButton: true,
      confirmButtonText: "Delete",
      confirmButtonColor: DANGER,
      showLoaderOnConfirm: true,
      // The password is checked by the database before anything is deleted. A wrong password keeps the dialog open.
      preConfirm: async password => {
        const outcome = await clearData({ password, categories: chosen.map(kind => kind.key), applicationIds: ids });
        if (outcome.error) {
          Swal.showValidationMessage(/password/i.test(outcome.error) ? "Wrong password." : outcome.error);
          return false;
        }
        return outcome;
      },
      allowOutsideClick: () => !Swal.isLoading(),
    });
    if (!answer.isConfirmed) return;

    setBusy(true);
    const { files } = answer.value;
    setResult(
      files
        ? `Done${wholeApplications ? ". The records were deleted" : ""}${
            files.failed
              ? `, but ${files.found - files.removed || "some"} uploaded file(s) could not be removed from storage${files.message ? ` (${files.message})` : ""}. Delete them in the Supabase Storage page.`
              : `, and ${files.removed} uploaded file(s) were removed.`
          }`
        : "Done. The selected records were deleted.",
    );
    setSelected(new Set());
    setKinds(new Set());
    setCounts(await fetchScopeCounts(scope === "selected" ? [] : null));
    await onDone?.();
    setBusy(false);
  }

  return (
    <div className="view-panel active">
      <div style={{ maxWidth: 720, padding: "18px 22px", border: "1.5px solid #fca5a5", borderRadius: 10, background: "#fff7f7" }}>
        <div className="modal-section-title" style={{ color: DANGER }}>
          Danger zone
        </div>
        <p style={{ fontSize: ".9rem", margin: "0 0 14px" }}>
          Choose what to delete, then confirm with your administrator password. Use it to remove test documents before the system goes
          live. Deleted data cannot be brought back.
        </p>

        <div style={{ fontWeight: 700, fontSize: ".88rem", marginBottom: 6 }}>1. Which applications</div>
        <label style={{ display: "block", fontSize: ".88rem", marginBottom: 4 }}>
          <input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /> All applications
        </label>
        <label style={{ display: "block", fontSize: ".88rem", marginBottom: 6 }}>
          <input type="radio" name="scope" checked={scope === "selected"} onChange={() => setScope("selected")} /> Only the applications I select
        </label>

        {scope === "selected" && (
          <div style={{ margin: "6px 0 14px", padding: 10, border: "1px solid #e5e7eb", borderRadius: 8, background: "#fff" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" }}>
              <input
                className="notes-area"
                style={{ minHeight: 0, height: 34, maxWidth: 260 }}
                placeholder="Search…"
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
              <button className="topbar-btn ghost" onClick={() => setSelected(new Set([...selected, ...visible.map(app => app.id)]))}>
                Select shown
              </button>
              <button className="topbar-btn ghost" onClick={() => setSelected(new Set())}>
                Clear selection
              </button>
              <span style={{ fontSize: ".8rem", color: "var(--text-muted)" }}>{selected.size} selected</span>
            </div>
            <div style={{ maxHeight: 220, overflow: "auto" }}>
              {visible.length === 0 && <p style={{ fontSize: ".85rem", margin: 4 }}>No applications.</p>}
              {visible.map(app => (
                <label key={app.id} style={{ display: "flex", gap: 8, padding: "4px 2px", fontSize: ".85rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={selected.has(app.id)} onChange={() => toggle(selected, setSelected, app.id)} />
                  <span>
                    <b>{app.ref}</b> · {app.org} <span style={{ color: "var(--text-muted)" }}>· {app.country}</span>
                  </span>
                </label>
              ))}
            </div>
            <p style={{ fontSize: ".75rem", color: "var(--text-muted)", margin: "6px 0 0" }}>
              Drafts that were never paid are not listed here. Choose "All applications" to include them.
            </p>
          </div>
        )}

        <div style={{ fontWeight: 700, fontSize: ".88rem", margin: "12px 0 6px" }}>2. What to delete</div>
        {KINDS.map(kind => {
          const locked = wholeApplications && kind.key !== "applications";
          return (
            <label key={kind.key} style={{ display: "flex", gap: 8, padding: "4px 0", fontSize: ".88rem", opacity: locked ? 0.55 : 1 }}>
              <input
                type="checkbox"
                checked={locked || kinds.has(kind.key)}
                disabled={locked}
                onChange={() => toggle(kinds, setKinds, kind.key)}
              />
              <span>
                <b>{kind.label}</b>
                {!kind.noCount && <span style={{ color: "var(--text-muted)" }}> · {counts ? (counts[kind.key] ?? "?") : "…"}</span>}
                <br />
                <span style={{ fontSize: ".78rem", color: "var(--text-muted)" }}>{kind.detail}</span>
              </span>
            </label>
          );
        })}
        {wholeApplications && counts && (
          <p style={{ fontSize: ".78rem", color: "var(--text-muted)", margin: "4px 0 0 24px" }}>
            Also deleted with the applications: every record below, including {counts.payments ?? "?"} payment(s), and the uploaded files.
          </p>
        )}

        <button
          className="topbar-btn"
          style={{ background: DANGER, color: "#fff", border: 0, marginTop: 16, opacity: nothingToDo ? 0.5 : 1 }}
          onClick={clear}
          disabled={busy || nothingToDo || !counts}
        >
          {busy ? "Deleting…" : "🗑️ Delete selected…"}
        </button>
        {result && <p style={{ marginTop: 12, fontSize: ".88rem", color: "#0b6b3a" }}>{result}</p>}
      </div>
    </div>
  );
}
