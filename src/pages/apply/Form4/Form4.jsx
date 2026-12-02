// หน้าที่ของไฟล์นี้ เก็บมาตรฐาน ขั้นตอน คู่มือ และหลักฐานของระบบรับรองฮาลาล
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import FormShell, {
  ActionBar,
  Field,
  RadioGroup,
  Section,
  TextArea,
  UploadField,
} from "../../../components/FormKit/FormKit";
import useDraftForm, { revealFirstError } from "../../../components/FormKit/useFormKit";
import "./Form4.css";

const AUDIT_FREQUENCIES = [
  { value: "monthly", label: "Monthly", key: "audit_frequency_high", saved: "Monthly" },
  { value: "3 months", label: "Every 3 months", key: "audit_frequency_3months", saved: "Every 3 months" },
  { value: "6 months", label: "Every 6 months", key: "audit_frequency_6months", saved: "Every 6 months" },
  { value: "Yearly", label: "Yearly", key: "audit_frequency_Yearly", saved: "Yearly" },
  { value: "Validity period", label: "Validity period", key: "audit_frequency_Validity", saved: "Validity period" },
  {
    value: "No",
    label: "No frequency or records provided on internal audit",
    key: "audit_frequency_No",
    saved: "No frequency or records provided on internal audit",
  },
];

const YES_NO = [
  ["yes", "Yes"],
  ["no", "No"],
];
const PDF = "application/pdf";
const HINT = "PDF only, up to 10 MB";

const F = {
  guidelines: "halal-regulation-file",
  management: "certification-process",
  processes: "fhcb-processes",
  terms: "fhcb-terms-conditions",
  sop: "sop-approval",
  logo: "logo-guidelines",
  surveillance: "surveillance",
  samples: "internal-audit-samples",
};

export default function Form4() {
  const navigate = useNavigate();
  const [hasRegulation, setHasRegulation] = useState("");
  const [schemes, setSchemes] = useState("");
  const [auditFrequency, setAuditFrequency] = useState("");

  const [chosen, setChosen] = useState({});
  const [errors, setErrors] = useState({});

  const { save, saving, savedAt, savedFor } = useDraftForm({
    formKey: "form4",
    step: 4,
    onLoad: saved => {
      setHasRegulation(saved.halal_regulation_yes ? "yes" : saved.halal_regulation_no ? "no" : "");
      setSchemes(saved.halal_schemes || "");
      setAuditFrequency(AUDIT_FREQUENCIES.find(option => saved[option.key])?.value ?? "");
    },
  });

  const files = field => chosen[field] ?? [];
  const setFiles = field => list => {
    setChosen(prev => ({ ...prev, [field]: list }));
    setErrors(prev => (prev[field] ? { ...prev, [field]: "" } : prev));
  };
  const hasFile = field => files(field).length > 0 || savedFor(field).length > 0;
  const names = field => (files(field).length ? files(field) : savedFor(field)).map(file => file.name);
  const firstName = field => names(field)[0] ?? null;

  const answerRegulation = value => {
    setHasRegulation(value);
    setErrors(prev => ({ ...prev, regulation: "" }));
    if (value === "no") setFiles(F.guidelines)([]);
  };

  function validate() {
    const found = {};
    const order = [];
    const need = (key, id, ok, message) => {
      order.push([key, id]);
      if (!ok) found[key] = message;
    };
    need("regulation", "halal-regulation-0", Boolean(hasRegulation), "Please select Yes or No.");
    if (hasRegulation === "yes")
      need(
        F.guidelines,
        F.guidelines,
        hasFile(F.guidelines),
        "Please upload at least one standard or guideline document.",
      );
    need(F.management, F.management, hasFile(F.management), "Please upload the certification process document.");
    need(F.processes, F.processes, hasFile(F.processes), "Please upload the FHCB halal processes document.");
    need(F.terms, F.terms, hasFile(F.terms), "Please upload your terms and conditions.");
    return { found, order };
  }

  function buildData() {
    return {
      halal_regulation_yes: hasRegulation === "yes" ? "Yes" : null,
      halal_regulation_no: hasRegulation === "no" ? "No" : null,
      addFileGuidelines: names(F.guidelines),
      addFileManagement: names(F.management),
      addFHCBDoc: names(F.processes),
      fhcbTermsConditions: names(F.terms),
      halal_schemes: schemes.trim(),
      proofBilling: firstName(F.sop),
      ...Object.fromEntries(
        AUDIT_FREQUENCIES.map(option => [option.key, auditFrequency === option.value ? option.saved : null]),
      ),
      proofBilling_guidelines: firstName(F.logo),
      proofBilling_surveillance: firstName(F.surveillance),
      proofBilling_samples: firstName(F.samples),
    };
  }

  function submit(next) {
    const used = new Set(Object.values(F).filter(field => field !== F.guidelines || hasRegulation === "yes"));
    return save({
      data: buildData(),
      files: Object.entries(chosen).flatMap(([field, list]) => list.map(file => ({ field, file }))),
      next,
      keep: upload => used.has(upload.field),
    }).then(ok => ok && setChosen({}));
  }

  function handleSubmit(event) {
    event.preventDefault();
    const { found, order } = validate();
    if (Object.keys(found).length) {
      setErrors(found);
      return revealFirstError(found, order);
    }
    submit("/apply/5");
  }

  const upload = (field, label, { multiple = false, required = false, description } = {}) => (
    <Field label={label} htmlFor={field} required={required} full error={errors[field]} hint={description}>
      <UploadField
        id={field}
        accept={PDF}
        multiple={multiple}
        value={files(field)}
        existing={savedFor(field)}
        onChange={setFiles(field)}
        hint={HINT}
        invalid={Boolean(errors[field])}
      />
    </Field>
  );

  return (
    <FormShell
      name="form4"
      title="FHCB Recognition Application Form - Halal Regulation/Standards/Guideline, Certification Process, and Management System"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="form4"
          onPrevious={() => navigate("/apply/3")}
          onSave={() => submit(null)}
          saving={saving}
          savedAt={savedAt}
        />
      }
    >
      <form id="form4" onSubmit={handleSubmit} noValidate>
        <Section title="Halal Regulation/Fatwa/Standards/Guidelines">
          <RadioGroup
            id="halal-regulation"
            label="Does your organisation have standards or guidelines on halal certification?"
            required
            options={YES_NO}
            value={hasRegulation}
            onChange={answerRegulation}
            error={errors.regulation}
          />
          {hasRegulation === "yes" &&
            upload(F.guidelines, "Standards / guidelines documents", {
              multiple: true,
              required: true,
              description: "You can attach several documents",
            })}
        </Section>

        <Section title="Halal Certification Process and Management System">
          {upload(F.management, "Halal certification process and management system document", {
            multiple: true,
            required: true,
          })}
          {upload(F.processes, "FHCB halal processes", { multiple: true, required: true })}
          {upload(F.terms, "FHCB terms & conditions / requirements", { multiple: true, required: true })}
          <TextArea
            id="halal-schemes"
            label="Types of halal certification schemes"
            rows={3}
            placeholder="Describe the types of halal certification schemes your organisation offers."
            value={schemes}
            onChange={event => setSchemes(event.target.value)}
          />
        </Section>

        <Section title="Halal Management System">
          {upload(F.sop, "Standard operating procedure for processing and approving halal certification applications")}
          <RadioGroup
            id="audit-frequency"
            label="Frequency of pre- and post-certification audits for high-risk establishments (meat, poultry, flavourings and their derivatives)"
            options={AUDIT_FREQUENCIES.map(option => [option.value, option.label])}
            value={auditFrequency}
            onChange={setAuditFrequency}
          />
          {upload(F.logo, "Guidelines on the use of the halal certificate and halal logo by companies")}
          {upload(F.surveillance, "Surveillance procedures / process")}
          {upload(F.samples, "Internal audit documents, management review minutes and corrective action reports")}
        </Section>
      </form>
    </FormShell>
  );
}
