// หน้าที่ของไฟล์นี้ เก็บเอกสารสนับสนุน เช่น แบบคำขอลูกค้า ตัวอย่างใบรับรอง และข้อมูลโครงสร้าง
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import FormShell, { ActionBar, RadioGroup, Section, UploadSlot } from "../../../components/FormKit/FormKit";
import useDraftForm, { revealFirstError, useUploads } from "../../../components/FormKit/useFormKit";
import "./Form5.css";

const YES_NO = [
  ["yes", "Yes"],
  ["no", "No"],
];
const LOGO_TYPES = "image/png,image/jpeg";

const F = {
  clientForms: "HalalApplicationFormClient",
  certificate: "officialCertificate",
  logo: "officialHalalLogo",
  declaration: "statutoryDeclaration",
  registration: "certificateRegistration",
  billing: "proofBilling",
  others: "otherDocuments",
};

export default function Form5() {
  const navigate = useNavigate();
  const [auditor, setAuditor] = useState("");
  const [errors, setErrors] = useState({});
  const clearError = key => setErrors(prev => (prev[key] ? { ...prev, [key]: "" } : prev));

  const { save, saving, savedAt, savedFor } = useDraftForm({
    formKey: "form5",
    step: 5,
    onLoad: saved => setAuditor(saved.auditor || ""),
  });
  const uploads = useUploads(savedFor, clearError);

  function validate() {
    const found = {};
    const order = [];
    const need = (key, id, ok, message) => {
      order.push([key, id]);
      if (!ok) found[key] = message;
    };
    need(
      F.clientForms,
      F.clientForms,
      uploads.hasFile(F.clientForms),
      "Please upload your halal certification application form for clients.",
    );
    need(
      F.certificate,
      F.certificate,
      uploads.hasFile(F.certificate),
      "Please upload your official halal certificate.",
    );
    need(F.others, F.others, uploads.hasFile(F.others), "Please upload your organisation chart or constitution.");
    need("auditor", "auditor-0", Boolean(auditor), "Please select Yes or No.");
    return { found, order };
  }

  function buildData() {
    return {
      pdfFiles: uploads.firstName(F.clientForms),
      officialCertificate: uploads.firstName(F.certificate),
      officialHalalLogo: uploads.firstName(F.logo),
      statutoryDeclaration: uploads.firstName(F.declaration),
      certificateRegistration: uploads.firstName(F.registration),
      proofBilling: uploads.firstName(F.billing),
      otherDocuments: uploads.names(F.others),
      auditor: auditor || null,
    };
  }

  const submit = next => save({ data: buildData(), files: uploads.pending(), next }).then(ok => ok && uploads.reset());

  function handleSubmit(event) {
    event.preventDefault();
    const { found, order } = validate();
    if (Object.keys(found).length) {
      setErrors(found);
      return revealFirstError(found, order);
    }
    submit("/apply/6");
  }

  const slot = (field, label, options = {}) => (
    <UploadSlot field={field} label={label} uploads={uploads} savedFor={savedFor} error={errors[field]} {...options} />
  );

  return (
    <FormShell
      name="form5"
      title="FHCB Recognition Application Form - Supporting Documents"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="form5"
          onPrevious={() => navigate("/apply/4")}
          onSave={() => submit(null)}
          saving={saving}
          savedAt={savedAt}
        />
      }
    >
      <form id="form5" onSubmit={handleSubmit} noValidate>
        <Section title="Halal Certification Documents">
          {slot(F.clientForms, "Halal certification application form for your clients", {
            multiple: true,
            required: true,
          })}
          {slot(F.certificate, "Official halal certificate", { multiple: true, required: true })}
          {slot(F.logo, "Official halal logo", {
            accept: LOGO_TYPES,
            hint: "PNG or JPEG, at least 300 × 300 pixels, up to 10 MB",
          })}
        </Section>

        <Section title="Organisation Documents">
          {slot(F.declaration, "Statutory declaration")}
          {slot(F.registration, "Certificate registration document")}
          {slot(F.billing, "Proof of billing")}
          {slot(F.others, "Other documents", {
            multiple: true,
            required: true,
            description:
              "Organisation chart, statute, constitution, memorandum or articles, or any other instrument defining its constitution",
          })}
        </Section>

        <Section title="Auditors">
          <RadioGroup
            id="auditor"
            label="Is there any auditor who has been appointed by a third-party company to conduct audits for your clients?"
            required
            options={YES_NO}
            value={auditor}
            onChange={value => {
              setAuditor(value);
              clearError("auditor");
            }}
            error={errors.auditor}
          />
        </Section>
      </form>
    </FormShell>
  );
}
