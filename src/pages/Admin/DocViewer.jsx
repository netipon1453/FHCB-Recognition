// หน้าที่ของไฟล์นี้ แสดงไฟล์แนบให้แอดมินเปิดตรวจจากหน้ารายละเอียด
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { openDoc, signedDocUrl } from "../../lib/adminApi";

// Opening each file in a new browser tab loses the place in the form, so the files open in a pop-up over the review screen
// instead; closing it goes back to the same spot. Every file link in the form pages asks this context to show
// its file; outside the review screen (no provider) a link still opens the file in a new tab.
export const DocPreviewContext = createContext(null);
export const useDocPreview = () => useContext(DocPreviewContext);

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

// The pop-up: the open file, the name and field it was uploaded for, previous / next among the files of the form being read, and
// a link to open it in its own tab.
export default function DocViewer({ docs, current, labelOf, onSelect, onClose }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const dialog = useRef(null);

  // a modal <dialog> keeps the keyboard inside it and dims the page behind
  useEffect(() => {
    const node = dialog.current;
    if (!node.open) node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    setFailed(false);
    signedDocUrl(current.path, 1800).then(signed => {
      if (cancelled) return;
      if (signed) setUrl(signed);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [current.path]);

  const index = docs.findIndex(doc => doc.path === current.path);
  const go = step => {
    if (index < 0 || docs.length < 2) return;
    onSelect(docs[(index + step + docs.length) % docs.length]);
  };

  useEffect(() => {
    const onKey = event => {
      if (event.target.closest?.("input, textarea, select")) return;
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <dialog
      ref={dialog}
      className="doc-viewer"
      aria-label="Document preview"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      // a click on the dimmed area around the pop-up lands on the dialog itself
      onClick={event => event.target === event.currentTarget && onClose()}
    >
      <div className="doc-viewer-head">
        <div className="doc-viewer-title">
          <strong title={current.name}>{current.name}</strong>
          <span>{labelOf(current.field)}</span>
        </div>
        <button type="button" className="doc-viewer-close" onClick={onClose} aria-label="Close the preview" title="Close (Esc)">
          ✕
        </button>
      </div>

      <div className="doc-viewer-body">
        {failed && <p className="doc-viewer-note">The file could not be opened. Try again, or open it in a new tab.</p>}
        {!url && !failed && <p className="doc-viewer-note">Loading…</p>}
        {url && IMAGE.test(current.name) && <img src={url} alt={current.name} />}
        {url && !IMAGE.test(current.name) && <iframe title={current.name} src={url} />}
      </div>

      <div className="doc-viewer-foot">
        <button type="button" className="topbar-btn ghost" onClick={() => go(-1)} disabled={docs.length < 2 || index < 0}>
          ‹ Previous
        </button>
        <span className="doc-viewer-count">{index >= 0 ? `${index + 1} of ${docs.length}` : ""}</span>
        <button type="button" className="topbar-btn ghost" onClick={() => go(1)} disabled={docs.length < 2 || index < 0}>
          Next ›
        </button>
        <button type="button" className="topbar-btn ghost" style={{ marginLeft: "auto" }} onClick={() => openDoc(current.path)}>
          Open in a new tab ↗
        </button>
      </div>
    </dialog>
  );
}
