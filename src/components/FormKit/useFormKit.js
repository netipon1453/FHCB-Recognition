// หน้าที่ของไฟล์นี้ จัดการสถานะและไฟล์ของฟอร์มเพื่อให้หน้าต่าง ๆ ใช้พฤติกรรมเดียวกัน
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { saveFormStep } from "../../lib/applications";
import { draft } from "../../lib/draft";
import { notifyError, notifySuccess } from "../../lib/notify";
import { supabase } from "../../lib/supabase";
import { unsaved } from "../../lib/unsaved";

const clock = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function useFormValues(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});

  const clear = useCallback(name => setErrors(prev => (prev[name] ? { ...prev, [name]: "" } : prev)), []);

  const set = name => event => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setValues(prev => ({ ...prev, [name]: value }));
    clear(name);
  };

  const setField = (name, value) => {
    setValues(prev => ({ ...prev, [name]: value }));
    clear(name);
  };

  const bind = name => ({ value: values[name], onChange: set(name), error: errors[name] });

  return { values, setValues, errors, setErrors, set, setField, bind, clear };
}

export function revealFirstError(found, order) {
  const first = order.find(([key]) => found[key]);
  const element = first && document.getElementById(first[1]);
  element?.scrollIntoView({ behavior: "smooth", block: "center" });
  element?.focus({ preventScroll: true });
}

export default function useDraftForm({ formKey, step, createIfMissing = false, onLoad }) {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [savedUploads, setSavedUploads] = useState([]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const loadFailed = useRef(false);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (draft.id) {
        let result;
        try {
          result = await supabase.from("fhcb_applications").select(`${formKey}, status`).eq("id", draft.id).maybeSingle();
        } catch (failure) {
          result = { data: null, error: failure };
        }
        const { data, error } = result;
        if (error) {
          // The form stays empty, so saving it would overwrite the answers that are already stored.
          loadFailed.current = true;
          if (!cancelled) notifyError("Your saved answers could not be loaded. Please reload the page before saving.");
        }
        const editable = data?.status === "draft" || data?.status === "needs_correction";
        if (!error && !editable) draft.clear();
        const saved = editable ? data[formKey] : null;
        if (!cancelled && saved) {
          setSavedUploads(saved.uploads || []);
          onLoadRef.current?.(saved);
        }
      }
      if (!cancelled) setReady(true);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [formKey]);

  async function save({ data, files = [], next = null, keep, silent = false }) {
    if (loadFailed.current) {
      notifyError("Your saved answers were not loaded, so saving is blocked to protect them. Please reload the page.");
      return false;
    }
    setSaving(true);

    const keepUploads = keep ? savedUploads.filter(keep) : savedUploads;
    const result = await saveFormStep({ formKey, step, data, files, keepUploads, createIfMissing });
    setSaving(false);
    if (result.missingDraft) {
      navigate("/apply/1");
      return false;
    }
    if (!result.ok) return false;
    unsaved.clear();
    setSavedUploads(result.uploads);
    setSavedAt(clock());
    if (next) navigate(next);
    else if (!silent) notifySuccess("Draft saved.");
    return true;
  }

  const savedFor = field => savedUploads.filter(upload => upload.field === field);

  return { ready, save, saving, savedAt, savedFor, savedUploads };
}

export function useUploads(savedFor, onTouch, initial) {
  const [chosen, setChosen] = useState(() => initial ?? {});
  const files = field => chosen[field] ?? [];
  const setFiles = field => list => {
    setChosen(prev => ({ ...prev, [field]: list }));
    onTouch?.(field);
  };
  const hasFile = field => files(field).length > 0 || savedFor(field).length > 0;
  const names = field => (files(field).length ? files(field) : savedFor(field)).map(file => file.name);
  const pending = () => Object.entries(chosen).flatMap(([field, list]) => list.map(file => ({ field, file })));
  return {
    chosen,
    files,
    setFiles,
    hasFile,
    names,
    firstName: field => names(field)[0] ?? null,
    pending,
    reset: () => setChosen({}),
  };
}
