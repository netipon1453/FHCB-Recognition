// หน้าที่ของไฟล์นี้ เก็บบุคลากร หลักฐานรายบุคคล ขอบข่าย และลายเซ็นก่อนเข้าสู่การชำระเงิน
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import FormShell, {
  ActionBar,
  AddButton,
  CheckGroup,
  ItemCard,
  Section,
  TextArea,
  TextField,
  UploadSlot,
} from "../../../components/FormKit/FormKit";
import useDraftForm, { revealFirstError, useUploads } from "../../../components/FormKit/useFormKit";
import { draft } from "../../../lib/draft";
import { notifyError, notifySuccess } from "../../../lib/notify";
import { supabase } from "../../../lib/supabase";
import "./Form6.css";

const SCOPES = [
  "Food",
  "Beverages",
  "Chemical Products",
  "Biological Products (including Microbiological Products)",
  "Cosmetics",
  "Pharmaceuticals",
  "Health Supplements",
  "Slaughterhouses",
  "Animal Products",
  "Others",
].map(scope => [scope, scope]);

const SECTIONS = {
  president: {
    key: "president",
    number: 1,
    title: "President / Chairman",
    add: "Add President / Chairman",
    missing: "President / Chairman",
    required: true,
  },
  overall: {
    key: "overallInCharge",
    number: 2,
    title: "Halal Certification Overall In-Charge",
    add: "Add Overall In-Charge",
    missing: "Halal Certification Overall In-Charge",
    required: true,
  },
  shariahBoard: {
    key: "shariahAdvisoryBoard",
    number: 3,
    title: "Shariah Advisory Board",
    add: "Add Shariah Advisory Board Member",
    missing: "Shariah Advisory Board member",
    required: true,
  },
  technical: {
    key: "technicalAuditors",
    number: 4,
    title: "Technical Auditor(s)",
    add: "Add Technical Auditor",
    missing: "Technical Auditor",
    required: true,
  },
  halal: {
    key: "halalAuditors",
    number: 5,
    title: "Halal Auditor(s)",
    add: "Add Halal Auditor",
    missing: "Halal Auditor",
    required: true,
  },
  shariahAuditor: {
    key: "shariahAuditors",
    number: 6,
    title: "Shariah Auditor(s)",
    add: "Add Shariah Auditor",
    missing: "Shariah Auditor",
    required: false,
  },
};
const SECTION_NAMES = Object.keys(SECTIONS);

const TEXT_FIELDS = ["fullName", "position", "educationQualification", "workExperience", "trainingHistory"];
const FILE_FIELDS = [
  "photo",
  "appointmentLetter",
  "jobDescription",
  "educationCertificates",
  "trainingCertificates",
  "tasCertificate",
];
const MULTIPLE = new Set(["educationCertificates", "trainingCertificates"]);
const PHOTO_TYPES = "image/png,image/jpeg,application/pdf";
const SIGNATURE_FIELD = "signature";

const TEXT_MESSAGES = {
  fullName: "Enter the full name.",
  position: "Enter the position in the organisation.",
  educationQualification: "Enter the educational qualification.",
  workExperience: "Enter the work experience.",
  trainingHistory: "Enter the international standards training history.",
};
const FILE_MESSAGES = {
  photo: "Upload a photo.",
  appointmentLetter: "Upload the appointment letter.",
  jobDescription: "Upload the job description.",
  educationCertificates: "Upload the educational certificate(s).",
  trainingCertificates: "Upload the training certificate(s).",
  tasCertificate: "Upload the TAS 8400-2025 certificate.",
};

let nextPersonId = 0;
const newUid = () => Math.random().toString(36).slice(2, 10);
const newPerson = (uid = newUid()) => ({
  id: ++nextPersonId,
  uid,
  ...Object.fromEntries(TEXT_FIELDS.map(f => [f, ""])),
});
const uploadField = (sectionName, person, field) => `${SECTIONS[sectionName].key}.${person.uid}.${field}`;
const textId = (sectionName, person, field) => `${SECTIONS[sectionName].key}-${person.uid}-${field}`;

const fromSaved = list =>
  (list || []).map((saved, index) => ({
    ...newPerson(saved.uid ?? String(index)),
    ...Object.fromEntries(TEXT_FIELDS.map(f => [f, saved[f] || ""])),
  }));

export default function Form6() {
  const navigate = useNavigate();
  const [people, setPeople] = useState(() => Object.fromEntries(SECTION_NAMES.map(name => [name, []])));
  const [scopes, setScopes] = useState([]);
  const [otherScope, setOtherScope] = useState("");
  const [errors, setErrors] = useState({});
  const clearError = key => setErrors(prev => (prev[key] ? { ...prev, [key]: "" } : prev));

  const { save, saving, savedAt, savedFor } = useDraftForm({
    formKey: "form6",
    step: 6,
    onLoad: saved => {
      setPeople(Object.fromEntries(SECTION_NAMES.map(name => [name, fromSaved(saved[SECTIONS[name].key])])));
      setScopes(saved.scopeOfActivities || []);
      setOtherScope(saved.otherScope || "");
    },
  });
  const uploads = useUploads(savedFor, clearError);

  const setSection = name => list => setPeople(prev => ({ ...prev, [name]: list }));
  const updatePerson = (name, uid, patch) =>
    setPeople(prev => ({
      ...prev,
      [name]: prev[name].map(person => (person.uid === uid ? { ...person, ...patch } : person)),
    }));

  const complete = (name, person) =>
    TEXT_FIELDS.every(f => person[f].trim() !== "") &&
    FILE_FIELDS.every(f => uploads.hasFile(uploadField(name, person, f)));
  const othersChecked = scopes.includes("Others");

  function validate() {
    const found = {};
    const order = [];
    const need = (key, id, ok, message) => {
      order.push([key, id]);
      if (!ok) found[key] = message;
    };

    SECTION_NAMES.filter(name => SECTIONS[name].required).forEach(name => {
      const { number, missing } = SECTIONS[name];
      need(
        `section-${name}`,
        `add-${name}`,
        people[name].length > 0,
        `Section ${number}: please add at least one ${missing}.`,
      );
    });
    SECTION_NAMES.forEach(name => {
      people[name].forEach(person => {
        TEXT_FIELDS.forEach(f =>
          need(`${name}.${person.uid}.${f}`, textId(name, person, f), person[f].trim() !== "", TEXT_MESSAGES[f]),
        );
        FILE_FIELDS.forEach(f => {
          const field = uploadField(name, person, f);
          need(field, field, uploads.hasFile(field), FILE_MESSAGES[f]);
        });
      });
    });

    need("scopes", "scope-0", scopes.length > 0, "Section 6: please select at least one scope.");
    if (othersChecked) need("otherScope", "other-scope", otherScope.trim() !== "", "Please specify the other scope.");
    need(SIGNATURE_FIELD, SIGNATURE_FIELD, uploads.hasFile(SIGNATURE_FIELD), "Please upload the signature image.");
    return { found, order };
  }

  function serialize(name, person) {
    const field = f => uploadField(name, person, f);
    return {
      uid: person.uid,
      photo: uploads.firstName(field("photo")),
      fullName: person.fullName.trim(),
      position: person.position.trim(),
      appointmentLetter: uploads.firstName(field("appointmentLetter")),
      jobDescription: uploads.firstName(field("jobDescription")),
      educationQualification: person.educationQualification.trim(),
      educationCertificates: uploads.names(field("educationCertificates")),
      workExperience: person.workExperience.trim(),
      trainingHistory: person.trainingHistory.trim(),
      trainingCertificates: uploads.names(field("trainingCertificates")),
      tasCertificate: uploads.firstName(field("tasCertificate")),
    };
  }

  function buildData() {
    return {
      ...Object.fromEntries(
        SECTION_NAMES.map(name => [SECTIONS[name].key, people[name].map(person => serialize(name, person))]),
      ),
      scopeOfActivities: scopes,
      otherScope: othersChecked ? otherScope.trim() : "",
      signature: uploads.firstName(SIGNATURE_FIELD),
    };
  }

  function submit(next) {
    const used = new Set([SIGNATURE_FIELD]);
    SECTION_NAMES.forEach(name =>
      people[name].forEach(person => FILE_FIELDS.forEach(f => used.add(uploadField(name, person, f)))),
    );
    return save({ data: buildData(), files: uploads.pending(), next, keep: upload => used.has(upload.field) }).then(
      ok => ok && uploads.reset(),
    );
  }

  function handleSubmit(event) {
    event.preventDefault();
    const { found, order } = validate();
    if (Object.keys(found).length) {
      setErrors(found);
      return revealFirstError(found, order);
    }

    const count = name => people[name].filter(person => complete(name, person)).length;
    draft.writeJson("paymentData", {
      selectedScopes: scopes,
      presidentCount: count("president"),
      overallCount: count("overall"),
      shariahBoardCount: count("shariahBoard"),
      technicalAuditorCount: count("technical"),
      halalAuditorCount: count("halal"),
      shariahAuditorCount: count("shariahAuditor"),
    });

    finish();
  }

  async function finish() {
    const { data: current } = await supabase.from("fhcb_applications").select("status").eq("id", draft.id).maybeSingle();
    if (current?.status !== "needs_correction") {
      submit("/payment");
      return;
    }

    const used = new Set([SIGNATURE_FIELD]);
    SECTION_NAMES.forEach(name =>
      people[name].forEach(person => FILE_FIELDS.forEach(f => used.add(uploadField(name, person, f)))),
    );
    const saved = await save({
      data: buildData(),
      files: uploads.pending(),
      keep: upload => used.has(upload.field),
      silent: true,
    });
    if (!saved) return;
    uploads.reset();
    navigate(`/correct/${draft.id}`);
  }

  function peopleSection(name, description) {
    const { number, title, add, required } = SECTIONS[name];
    return (
      <Section key={name} title={`${number}. ${title}${required ? " *" : ""}`} description={description}>
        {errors[`section-${name}`] && (
          <div className="fk-full">
            <small className="fk-error" role="alert">
              {errors[`section-${name}`]}
            </small>
          </div>
        )}
        {people[name].map((person, index) => (
          <ItemCard
            key={person.id}
            title={`${SECTIONS[name].missing} ${index + 1}`}
            onRemove={() => setSection(name)(people[name].filter(p => p.uid !== person.uid))}
          >
            <PersonFields
              name={name}
              person={person}
              errors={errors}
              uploads={uploads}
              savedFor={savedFor}
              onText={(field, value) => {
                updatePerson(name, person.uid, { [field]: value });
                clearError(`${name}.${person.uid}.${field}`);
              }}
            />
          </ItemCard>
        ))}
        <AddButton
          id={`add-${name}`}
          onClick={() => {
            setSection(name)([...people[name], newPerson()]);
            clearError(`section-${name}`);
          }}
        >
          {add}
        </AddButton>
      </Section>
    );
  }

  return (
    <FormShell
      name="form6"
      title="FHCB Recognition Application Form - Declaration of FHCB's Personnel"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="form6"
          onPrevious={() => navigate("/apply/5")}
          onSave={() => submit(null)}
          saving={saving}
          savedAt={savedAt}
        />
      }
    >
      <form id="form6" onSubmit={handleSubmit} noValidate>
        {peopleSection("president")}
        {peopleSection("overall")}
        {peopleSection("shariahBoard")}
        {peopleSection("technical")}
        {peopleSection("halal")}
        {peopleSection("shariahAuditor")}

        <Section
          title="6. Scope of halal certification activities *"
          description="Which scope of halal certification activities does the FHCB intend to apply for recognition?"
        >
          <CheckGroup
            id="scope"
            label="Scope"
            required
            options={SCOPES}
            selected={scopes}
            onChange={list => {
              setScopes(list);
              clearError("scopes");
            }}
            error={errors.scopes}
          />
          {othersChecked && (
            <TextField
              id="other-scope"
              label="Other scope"
              required
              full
              placeholder="Specify other scope"
              value={otherScope}
              onChange={event => {
                setOtherScope(event.target.value);
                clearError("otherScope");
              }}
              error={errors.otherScope}
            />
          )}
        </Section>

        <Section
          title="7. Authorised signature *"
          description="Please provide the signature of the authorized representative/person who will sign on your halal certificate for each branch."
        >
          <UploadSlot
            field={SIGNATURE_FIELD}
            label="Signature (image file)"
            required
            uploads={uploads}
            savedFor={savedFor}
            error={errors[SIGNATURE_FIELD]}
            accept="image/png,image/jpeg,image/webp"
            hint="PNG, JPEG or WebP, clear and legible, up to 10 MB"
          />
        </Section>
      </form>
    </FormShell>
  );
}

function PersonFields({ name, person, errors, uploads, savedFor, onText }) {
  const text = field => ({
    id: textId(name, person, field),
    value: person[field],
    onChange: event => onText(field, event.target.value),
    error: errors[`${name}.${person.uid}.${field}`],
    required: true,
  });
  const file = (field, label, extra = {}) => {
    const key = uploadField(name, person, field);
    return (
      <UploadSlot
        field={key}
        label={label}
        required
        uploads={uploads}
        savedFor={savedFor}
        error={errors[key]}
        multiple={MULTIPLE.has(field)}
        {...extra}
      />
    );
  };

  return (
    <>
      {file("photo", "Photo", { accept: PHOTO_TYPES, hint: "Image or PDF, up to 10 MB" })}
      <TextField label="Full name" placeholder="Enter full name" {...text("fullName")} />
      <TextField label="Position in organisation" placeholder="Enter position" {...text("position")} />
      {file("appointmentLetter", "Appointment letter")}
      {file("jobDescription", "Job description")}
      <TextArea
        label="Educational qualification"
        placeholder="Enter educational qualification"
        {...text("educationQualification")}
      />
      {file("educationCertificates", "Educational certificate(s)")}
      <TextArea label="Work experience" placeholder="Enter work experience" {...text("workExperience")} />
      <TextArea
        label="International standards training history"
        placeholder="Example: OIC/SMIIC, UAE.S, GSO"
        {...text("trainingHistory")}
      />
      {file("trainingCertificates", "Training certificate(s)")}
      {file("tasCertificate", "TAS 8400-2025 certificate")}
    </>
  );
}
