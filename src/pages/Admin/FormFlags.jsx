// หน้าที่ของไฟล์นี้ แสดงสถานะหรือประเด็นที่บันทึกไว้สำหรับแต่ละฟอร์ม
import { createContext, useContext, useState } from "react";

// Flagging what is wrong inside a form. While a form is being reviewed, every answer and every document in it gets a small ⚑ button.
// Pressing it opens a box under that answer to say what is wrong; saving marks the form "Needs fix" and adds the answer to its list.
// FlagContext is provided by the form being reviewed; FlagScope names the part of the form an answer belongs to (for example
// "Halal Auditors 2"), so the same question asked for several people is flagged separately and reads clearly in the list.

export const FlagContext = createContext(null);
export const FlagScope = createContext({ key: "", label: "" });
export const useFlags = () => useContext(FlagContext);

// Ready-made reasons. A click puts the text in the box, where it can be changed.
export const QUICK_REASONS = [
  ["Missing or incomplete", "This answer is missing or incomplete. Please complete it."],
  ["Does not match", "This does not match the supporting document. Please correct the answer or upload the matching document."],
  ["Unreadable", "The file is blurred or cut off and cannot be read. Please upload a clear and complete copy."],
  ["Expired", "The document has expired. Please upload one that is still valid."],
  ["Wrong document", "This is not the document requested here. Please upload the correct document."],
  ["Not signed or stamped", "The document is not signed or stamped by the issuing authority. Please upload the signed and stamped version."],
  ["Translation needed", "The document is not in English or Thai. Please upload a certified translation with the original."],
];

// The box where the reason is written: used for a single answer and for the note about the whole form.
export function ReasonEditor({ initial = "", placeholder, onSave, onCancel, onRemove }) {
  const [text, setText] = useState(initial);
  return (
    <div className="flag-editor" onClick={event => event.stopPropagation()}>
      <div className="flag-chips">
        {QUICK_REASONS.map(([label, reason]) => (
          <button key={label} type="button" className="flag-chip" onClick={() => setText(reason)}>
            {label}
          </button>
        ))}
      </div>
      <textarea
        autoFocus
        rows={3}
        value={text}
        placeholder={placeholder}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape") onCancel();
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && text.trim()) onSave(text.trim());
        }}
      />
      <div className="flag-editor-actions">
        <span className="flag-editor-hint">The applicant sees this. Ctrl+Enter saves, Esc cancels.</span>
        {onRemove && (
          <button type="button" className="topbar-btn ghost flag-remove" onClick={onRemove}>
            Remove flag
          </button>
        )}
        <button type="button" className="topbar-btn ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="topbar-btn primary" disabled={!text.trim()} onClick={() => onSave(text.trim())}>
          Save
        </button>
      </div>
    </div>
  );
}

// The ⚑ button, the saved reason and the editor for one answer. `label` is the question as shown on screen.
export function useAnswerFlag(label) {
  const flags = useFlags();
  const scope = useContext(FlagScope);
  if (!flags) return null;
  const key = `${scope.key}${label}`;
  return {
    key,
    fullLabel: `${scope.label}${label}`,
    item: flags.items.find(item => item.key === key) ?? null,
    editing: flags.active === key,
    open: () => flags.setActive(key),
    close: () => flags.setActive(null),
    save: reason => flags.save(key, `${scope.label}${label}`, reason),
    remove: () => flags.remove(key),
  };
}

export function FlagButton({ flag }) {
  if (!flag) return null;
  return (
    <button
      type="button"
      className={`flag-btn${flag.item ? " on" : ""}`}
      title={flag.item ? "Flagged: edit the reason" : "Flag this answer as needing a fix"}
      aria-label={flag.item ? `Edit the flag on ${flag.fullLabel}` : `Flag ${flag.fullLabel} as needing a fix`}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
        if (flag.editing) flag.close();
        else flag.open();
      }}
    >
      ⚑
    </button>
  );
}

export function FlagDetail({ flag }) {
  if (!flag) return null;
  if (flag.editing) {
    return (
      <ReasonEditor
        initial={flag.item?.reason ?? ""}
        placeholder={`What is wrong with "${flag.fullLabel}"?`}
        onSave={flag.save}
        onCancel={flag.close}
        onRemove={flag.item ? flag.remove : undefined}
      />
    );
  }
  if (!flag.item) return null;
  return (
    <button type="button" className="flag-reason" onClick={flag.open} title="Edit the reason">
      ⚠ {flag.item.reason}
    </button>
  );
}
