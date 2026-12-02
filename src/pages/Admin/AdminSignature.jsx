// หน้าที่ของไฟล์นี้ จัดการลายเซ็นที่แอดมินใช้กับเอกสาร
import { useCallback, useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import {
  DOC_TYPES,
  listSignatories,
  prepareSignature,
  removeSignatory,
  saveSignatory,
  setDefaultSignatory,
} from "../../lib/signatures";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

const when = value => (value ? new Date(value).toLocaleString("en-GB") : "");

const muted = { fontSize: "0.8rem", color: "var(--text-muted)" };

// One person who signs documents: picture, the name and the title printed under it.
function SignatoryCard({ person, onSaved, onRemoved, onCancel }) {
  const [image, setImage] = useState(person.image ?? "");
  const [prefix, setPrefix] = useState(person.prefix ?? "");
  const [name, setName] = useState(person.name ?? "");
  const [title, setTitle] = useState(person.title ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fileInput = useRef(null);
  const isNew = !person.id;

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage("");
    try {
      setImage(await prepareSignature(file));
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function save() {
    // the printed name and the picture must belong to the same person
    if (!isNew) {
      const imageChanged = image !== person.image;
      const nameChanged = name.trim() !== person.name.trim() || prefix.trim() !== (person.prefix ?? "").trim();
      if (imageChanged !== nameChanged) {
        const answer = await Swal.fire({
          icon: "question",
          title: imageChanged ? "New signature, same name?" : "New name, same signature?",
          html: imageChanged
            ? `You replaced the signature image but kept the name <b>${person.name}</b>. Is it still the same person signing?`
            : `You changed the name to <b>${name.trim()}</b> but kept the same signature image. Is this signature really theirs?`,
          showCancelButton: true,
          confirmButtonText: "Yes, save",
          confirmButtonColor: "#0b6b3a",
        });
        if (!answer.isConfirmed) return;
      }
    }
    setBusy(true);
    const id = await saveSignatory({ id: person.id, prefix, name, title, image });
    setBusy(false);
    if (!id) {
      setMessage("Could not save the signatory.");
      return;
    }
    setMessage("Saved. Documents issued from now on use these details; documents already issued keep theirs.");
    await onSaved();
  }

  async function remove() {
    const answer = await Swal.fire({
      icon: "warning",
      title: `Remove ${person.name}?`,
      text: "Documents already issued keep their signature. Any kind of document that used this person will have no signatory until you choose another.",
      showCancelButton: true,
      confirmButtonText: "Remove",
      confirmButtonColor: "#b91c1c",
    });
    if (!answer.isConfirmed) return;
    setBusy(true);
    const ok = await removeSignatory(person.id);
    setBusy(false);
    if (!ok) setMessage("Could not remove the signatory.");
    else await onRemoved();
  }

  const complete = Boolean(image && name.trim());
  const changed =
    isNew ||
    image !== person.image ||
    name !== person.name ||
    title !== person.title ||
    prefix.trim() !== (person.prefix ?? "");

  return (
    <div className="detail-entry" style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", gap: 28, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ width: 300 }}>
          <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Signature image</label>
          <div
            style={{
              height: 130,
              marginTop: 4,
              border: "1px dashed #9ca3af",
              borderRadius: 8,
              background: "#fff",
              display: "grid",
              placeItems: "center",
              padding: 8,
            }}
          >
            {image ? (
              <img src={image} alt="Signature" style={{ maxWidth: "100%", maxHeight: 112 }} />
            ) : (
              <span style={muted}>No signature uploaded</span>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={choose} />
          <button className="topbar-btn ghost" style={{ marginTop: 8 }} onClick={() => fileInput.current?.click()} disabled={busy}>
            ⬆️ {image ? "Choose another image" : "Upload signature"}
          </button>
          <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 6 }}>
            PNG with a transparent background works best, or a clear photo on white paper. Up to 3 MB, it is resized
            automatically.
          </p>
        </div>

        <div style={{ flex: 1, minWidth: 260, maxWidth: 380 }}>
          <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Prefix (optional)</label>
          <input
            className="notes-area"
            style={{ minHeight: 0, height: 38, marginBottom: 6 }}
            value={prefix}
            placeholder="For example Dr., Mr. or Pol.Maj.Gen."
            onChange={event => setPrefix(event.target.value)}
          />
          <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: "0 0 10px" }}>
            See both layouts in the previews below: on certificates the prefix is printed beside the signature; on other documents it goes in front of the name.
          </p>
          <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Name printed under the signature</label>
          <input
            className="notes-area"
            style={{ minHeight: 0, height: 38, marginBottom: 10 }}
            value={name}
            placeholder="Full name, without the prefix"
            onChange={event => setName(event.target.value)}
          />
          <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Position</label>
          <textarea
            className="notes-area"
            style={{ minHeight: 64, marginBottom: 14, resize: "vertical" }}
            rows={3}
            value={title}
            placeholder="For example Secretary-General (press Enter for a new line)"
            onChange={event => setTitle(event.target.value)}
          />

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div className="detail-entry" style={{ textAlign: "center", flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: 4 }}>On a certificate</div>
              <div style={{ minHeight: 56, display: "flex", justifyContent: "center", alignItems: "flex-end", gap: 10 }}>
                {prefix.trim() && <b style={{ fontSize: "0.8rem", marginBottom: 6 }}>{prefix.trim()}</b>}
                {image && <img src={image} alt="" style={{ maxHeight: 56, maxWidth: 160 }} />}
              </div>
              <div style={{ fontWeight: 600, marginTop: 4 }}>{name || "Name"}</div>
              <div style={{ fontSize: "0.8rem", whiteSpace: "pre-line" }}>{title || "Position"}</div>
            </div>
            <div className="detail-entry" style={{ textAlign: "center", flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: 4 }}>On reports, letters and receipts</div>
              <div style={{ minHeight: 56 }}>{image && <img src={image} alt="" style={{ maxHeight: 56, maxWidth: 160 }} />}</div>
              <div style={{ borderTop: "1px solid #111", width: 170, margin: "4px auto 0", paddingTop: 4, fontWeight: 600 }}>
                {[prefix.trim(), name].filter(Boolean).join(" ") || "Name"}
              </div>
              <div style={{ fontSize: "0.8rem", whiteSpace: "pre-line" }}>{title || "Position"}</div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
            <button className="topbar-btn primary" onClick={save} disabled={busy || !complete || !changed}>
              💾 {isNew ? "Add signatory" : "Save"}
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
          {image && !name.trim() && <p style={{ fontSize: "0.76rem", color: "#b45309", marginTop: 8 }}>Enter the full name so the printed name always matches the signature.</p>}
          {!isNew && <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 6 }}>Saved {when(person.updated_at)}</p>}
          {message && <p style={{ fontSize: "0.82rem", marginTop: 8 }}>{message}</p>}
        </div>
      </div>
    </div>
  );
}

export default function AdminSignature() {
  const [state, setState] = useState({ loading: true, unavailable: false, signatories: [], defaults: {} });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({});
  const [savingDefaults, setSavingDefaults] = useState(false);

  const load = useCallback(async () => {
    const result = await listSignatories();
    setState({ loading: false, ...result });
    setDraft(result.defaults);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // The choices are only kept on the screen until "Save" is pressed.
  const changedDefaults = DOC_TYPES.filter(type => (draft[type.key] ?? "") !== (state.defaults[type.key] ?? ""));

  async function saveDefaults() {
    const nameOf = id => state.signatories.find(person => person.id === id)?.name ?? "No signature (blank line)";
    const lines = changedDefaults
      .map(type => `<li><b>${type.label}</b>: ${escapeHtml(nameOf(state.defaults[type.key]))} &rarr; <b>${escapeHtml(nameOf(draft[type.key]))}</b></li>`)
      .join("");
    const answer = await Swal.fire({
      icon: "question",
      title: "Save who signs which document?",
      html: `<div style="text-align:left;font-size:0.9rem"><ul style="margin:0 0 8px 18px;padding:0">${lines}</ul>Documents issued from now on use these signatories. Documents already issued keep theirs.</div>`,
      showCancelButton: true,
      confirmButtonText: "Save",
      confirmButtonColor: "#0b6b3a",
    });
    if (!answer.isConfirmed) return;

    setSavingDefaults(true);
        const results = await Promise.all(changedDefaults.map(type => setDefaultSignatory(type.key, draft[type.key] || null)));
    const ok = results.every(Boolean);
    await load();
    setSavingDefaults(false);
    await Swal.fire({
      icon: ok ? "success" : "error",
      title: ok ? "Saved" : "Could not save",
      text: ok ? "The signatories are updated." : "Some changes could not be saved. Please try again.",
      confirmButtonColor: "#0b6b3a",
      timer: ok ? 2200 : undefined,
      timerProgressBar: ok,
    });
  }

  if (state.unavailable) {
    return <p style={{ fontSize: "0.88rem" }}>The signatories table is not set up yet. Run supabase-schema.sql first.</p>;
  }

  const { signatories } = state;

  return (
    <div className="view-panel active">
      <p style={{ ...muted, marginBottom: 14, maxWidth: 700 }}>
        Add the people who sign documents, then choose who signs each kind of document. Each document keeps the signature it
        was issued with, so changing a signatory later does not alter documents that were already issued. Only administrators
        can see this list; applicants only see the copy inside their own document.
      </p>

      <div className="modal-section-title">Who signs which document</div>
      <div className="detail-entry" style={{ marginBottom: 22 }}>
        {state.loading ? (
          <p style={{ fontSize: "0.85rem" }}>Loading…</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {DOC_TYPES.map(type => (
              <div key={type.key} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ width: 210 }}>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{type.label}</div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{type.hint}</div>
                </div>
                <select
                  className="notes-area"
                  style={{ minHeight: 0, height: 44, maxWidth: 320, paddingTop: 0, paddingBottom: 0 }}
                  value={draft[type.key] ?? ""}
                  onChange={event => setDraft(current => ({ ...current, [type.key]: event.target.value }))}
                  disabled={signatories.length === 0}
                >
                  <option value="">{signatories.length === 0 ? "Add a signatory first" : "No signature (blank line)"}</option>
                  {signatories.map(person => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
          <button className="topbar-btn primary" onClick={saveDefaults} disabled={savingDefaults || changedDefaults.length === 0}>
            💾 Save
          </button>
          {changedDefaults.length > 0 && <span style={{ fontSize: "0.8rem", color: "#b45309" }}>Not saved yet: press Save to apply.</span>}
        </div>
      </div>

      <div className="modal-section-title">Signatories</div>
      {signatories.map(person => (
        <SignatoryCard key={`${person.id}-${person.updated_at}`} person={person} onSaved={load} onRemoved={load} />
      ))}
      {adding ? (
        <SignatoryCard
          person={{}}
          onCancel={() => setAdding(false)}
          onSaved={async () => {
            setAdding(false);
            await load();
          }}
          onRemoved={load}
        />
      ) : (
        <button className="topbar-btn primary" onClick={() => setAdding(true)}>
          ➕ Add signatory
        </button>
      )}
    </div>
  );
}
