// หน้าที่ของไฟล์นี้ รวมช่องกรอก กลุ่มคำถาม และส่วนอัปโหลดที่ใช้ซ้ำในแบบฟอร์ม
import { useEffect, useRef, useState } from "react";
import Page from "../Page";
import Copyright from "../Copyright";
import { notifyWarning } from "../../lib/notify";
import { unsaved } from "../../lib/unsaved";
import { draft } from "../../lib/draft";
import { supabase } from "../../lib/supabase";
import "./FormKit.css";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const sizeLabel = bytes =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function FormShell({ name, title, description, applicationCode, applicationDate, organisation, children, footer }) {
  // a saved application keeps the day it was started; only a brand new one shows today
  const [startedAt, setStartedAt] = useState(null);
  useEffect(() => {
    if (applicationDate || !draft.id) return;
    supabase.from("fhcb_applications").select("created_at").eq("id", draft.id).maybeSingle()
      .then(({ data }) => setStartedAt(data?.created_at ?? null));
  }, [applicationDate]);

  // Any edit inside the form marks it as unsaved; saving (or leaving the form) clears the mark.
  useEffect(() => {
    unsaved.clear();
    const mark = event => {
      if (event.target instanceof Element && event.target.closest(".fk-shell")) unsaved.mark();
    };
    document.addEventListener("input", mark);
    document.addEventListener("change", mark);
    return () => {
      document.removeEventListener("input", mark);
      document.removeEventListener("change", mark);
      unsaved.clear();
    };
  }, []);

  return (
    <Page name={name}>
      <div className="fk-shell">
        <div className="fk-container">
          <header className="fk-title">
            <h1>{title}</h1>
            {description && <p>{description}</p>}
          </header>

          <table className="fk-meta">
            <tbody>
              <tr>
                <th>Application Number</th>
                {organisation !== undefined && <th>Company/Organisation Name</th>}
                <th>Application Date</th>
              </tr>
              <tr>
                <td>{applicationCode || "New"}</td>
                {organisation !== undefined && <td>{organisation || "-"}</td>}
                <td>{new Date(applicationDate ?? startedAt ?? Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</td>
              </tr>
            </tbody>
          </table>

          {children}
          {footer}
        </div>

        <div className="fk-footer">
          <Copyright />
        </div>
      </div>
    </Page>
  );
}

export function Section({ title, description, children }) {
  return (
    <section className="fk-card">
      <div className="fk-card-head">
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className="fk-grid">{children}</div>
    </section>
  );
}

export function Field({ label, htmlFor, required, hint, error, full, children }) {
  return (
    <div className={`fk-field${full ? " fk-full" : ""}${error ? " fk-field-error" : ""}`}>
      <label htmlFor={htmlFor} className="fk-label">
        {label}
        {required && (
          <span className="fk-required" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && <small className="fk-hint">{hint}</small>}
      {error && (
        <small className="fk-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function TextField({ id, label, required, full, hint, error, adornment, ...input }) {
  const control = (
    <input
      id={id}
      name={id}
      className={`fk-input${adornment ? " fk-input-adorned" : ""}`}
      aria-invalid={error ? true : undefined}
      {...input}
    />
  );
  return (
    <Field label={label} htmlFor={id} required={required} full={full} hint={hint} error={error}>
      {adornment === undefined ? (
        control
      ) : (
        <div className="fk-input-wrap">
          {control}
          <span className="fk-adornment">{adornment}</span>
        </div>
      )}
    </Field>
  );
}

export function TextArea({ id, label, required, full = true, hint, error, rows = 4, ...input }) {
  return (
    <Field label={label} htmlFor={id} required={required} full={full} hint={hint} error={error}>
      <textarea
        id={id}
        name={id}
        rows={rows}
        className="fk-input fk-textarea"
        aria-invalid={error ? true : undefined}
        {...input}
      />
    </Field>
  );
}

export function SelectField({ id, label, required, full, hint, error, options, placeholder = "Select", ...input }) {
  return (
    <Field label={label} htmlFor={id} required={required} full={full} hint={hint} error={error}>
      <select id={id} name={id} className="fk-input" aria-invalid={error ? true : undefined} {...input}>
        <option value="">{placeholder}</option>
        {options.map(option => {
          const [value, text] = Array.isArray(option) ? option : [option, option];
          return (
            <option key={value} value={value}>
              {text}
            </option>
          );
        })}
      </select>
    </Field>
  );
}

export function RadioGroup({ id, label, required, full = true, hint, error, name, options, value, onChange }) {
  return (
    <Field label={label} htmlFor={`${id}-0`} required={required} full={full} hint={hint} error={error}>
      <div className="fk-radios" role="radiogroup" aria-label={label}>
        {options.map(([optionValue, text], index) => (
          <label key={optionValue} className={`fk-radio${value === optionValue ? " fk-radio-on" : ""}`}>
            <input
              type="radio"
              id={`${id}-${index}`}
              name={name ?? id}
              value={optionValue}
              checked={value === optionValue}
              onChange={() => onChange(optionValue)}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </Field>
  );
}

export function CheckGroup({ id, label, required, full = true, hint, error, options, selected, onChange }) {
  const toggle = value => onChange(selected.includes(value) ? selected.filter(v => v !== value) : [...selected, value]);
  return (
    <Field label={label} htmlFor={`${id}-0`} required={required} full={full} hint={hint} error={error}>
      <div className="fk-checks">
        {options.map(([value, text], index) => (
          <label key={value} className="fk-checkbox">
            <input
              type="checkbox"
              id={`${id}-${index}`}
              checked={selected.includes(value)}
              onChange={() => toggle(value)}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </Field>
  );
}

export function ItemCard({ title, onRemove, children }) {
  return (
    <div className="fk-item fk-full">
      <div className="fk-item-head">
        <strong>{title}</strong>
        <button type="button" className="fk-btn fk-btn-ghost fk-btn-small" onClick={onRemove}>
          Remove
        </button>
      </div>
      <div className="fk-grid">{children}</div>
    </div>
  );
}

export function AddButton({ id, onClick, children }) {
  return (
    <div className="fk-full">
      <button type="button" id={id} className="fk-btn fk-btn-outline" onClick={onClick}>
        + {children}
      </button>
    </div>
  );
}

function accepted(file, accept) {
  if (!accept) return true;
  return accept
    .split(",")
    .map(rule => rule.trim().toLowerCase())
    .some(rule => {
      if (rule.startsWith(".")) return file.name.toLowerCase().endsWith(rule);
      if (rule.endsWith("/*")) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
      return file.type.toLowerCase() === rule;
    });
}

export function UploadField({ id, accept, multiple = false, value, onChange, existing = [], hint, invalid = false }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (value.length === 0 && inputRef.current) inputRef.current.value = "";
  }, [value]);

  function take(fileList) {
    const files = Array.from(fileList ?? []);
    const usable = files.filter(file => {
      if (!accepted(file, accept)) {
        notifyWarning(`${file.name}: this file type is not allowed here.`);
        return false;
      }
      if (file.size > MAX_FILE_BYTES) {
        notifyWarning(`${file.name} is larger than ${sizeLabel(MAX_FILE_BYTES)}.`);
        return false;
      }
      return true;
    });
    if (!usable.length) return;
    onChange(multiple ? [...value, ...usable] : usable.slice(0, 1));
  }

  return (
    <div>
      <label
        htmlFor={id}
        className={`fk-upload${over ? " fk-over" : ""}${invalid ? " fk-upload-error" : ""}`}
        onDragOver={event => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={event => {
          event.preventDefault();
          setOver(false);
          take(event.dataTransfer.files);
        }}
      >
        <span className="fk-upload-btn">Choose {multiple ? "files" : "file"}</span>
        <span className="fk-upload-title">or drop {multiple ? "them" : "it"} here</span>
        {hint && <span className="fk-upload-hint">{hint}</span>}
        <input
          ref={inputRef}
          id={id}
          name={id}
          type="file"
          accept={accept}
          multiple={multiple}
          className="fk-upload-input"
          onChange={event => take(event.target.files)}
        />
      </label>

      {multiple && existing.length > 0 && value.length === 0 && (
        <small className="fk-hint fk-replace-note">Choosing new files replaces the saved ones.</small>
      )}
      {(value.length > 0 || existing.length > 0) && (
        <ul className="fk-files">
          {value.length === 0 &&
            existing.map(file => (
              <li key={file.name} className="fk-file fk-file-saved">
                <span className="fk-file-name">✓ {file.name}</span>
                <span className="fk-file-meta">Saved</span>
              </li>
            ))}
          {value.map((file, index) => (
            <li key={`${file.name}-${index}`} className="fk-file">
              <span className="fk-file-name">{file.name}</span>
              <span className="fk-file-meta">{sizeLabel(file.size)}</span>
              <button
                type="button"
                className="fk-file-remove"
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function UploadSlot({
  field,
  label,
  uploads,
  savedFor,
  error,
  multiple = false,
  required = false,
  accept = "application/pdf",
  description,
  hint = "PDF only, up to 10 MB",
}) {
  return (
    <Field label={label} htmlFor={field} required={required} full error={error} hint={description}>
      <UploadField
        id={field}
        accept={accept}
        multiple={multiple}
        value={uploads.files(field)}
        existing={savedFor(field)}
        onChange={uploads.setFiles(field)}
        hint={hint}
        invalid={Boolean(error)}
      />
    </Field>
  );
}

export function ActionBar({ formId, onPrevious, onSave, saving, savedAt, nextLabel = "Next" }) {
  return (
    <div className="fk-actions">
      <div className="fk-actions-inner">
        {onPrevious && (
          <button
            type="button"
            className="fk-btn fk-btn-ghost"
            onClick={() => {
              if (unsaved.dirty && !window.confirm("You have changes that are not saved. Leave without saving?")) return;
              onPrevious();
            }}
            disabled={saving}
          >
            Previous
          </button>
        )}
        {onSave && (
          <button type="button" className="fk-btn fk-btn-outline" onClick={onSave} disabled={saving}>
            Save
          </button>
        )}
        <button type="submit" form={formId} className="fk-btn fk-btn-primary" disabled={saving}>
          {saving ? "Saving..." : nextLabel}
        </button>
      </div>
      <p className="fk-saved" aria-live="polite">
        {!saving && savedAt ? `Saved at ${savedAt}` : ""}
      </p>
    </div>
  );
}
