// หน้าที่ของไฟล์นี้ เก็บข้อมูลการตรวจ การรับรองจากหน่วยงานอื่น และหลักฐานที่ขึ้นกับคำตอบ
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import FormShell, {
  ActionBar,
  AddButton,
  CheckGroup,
  Field,
  ItemCard,
  RadioGroup,
  Section,
  SelectField,
  TextArea,
  TextField,
  UploadField,
} from "../../../components/FormKit/FormKit";
import useDraftForm, { revealFirstError, useFormValues } from "../../../components/FormKit/useFormKit";
import "./Form3.css";

const SCOPES = [
  "Food and Beverage products",
  "Abattoirs",
  "Pharmaceuticals",
  "Cosmetics",
  "Logistics and Warehousing",
  "Halal Kitchen",
  "Biochemical/Chemical products",
  "Micro-organism",
  "Processed-meat products",
  "Plant-based products",
  "Textile products",
  "Dairy products",
  "Others",
];

const ANIMALS = [
  ["Cattle", "Cattle (Cow/Buffalo)"],
  ["Sheep", "Sheep"],
  ["Goat", "Goat"],
  ["Chicken", "Chicken"],
  ["Duck", "Duck"],
  ["Camel", "Camel"],
];

const STUNNING_METHODS = [
  ["Pneumatic Gun Stunning", "Pneumatic Gun Stunning / Non-penetrating percussive stunning"],
  ["Penetrating percussive stunning", "Penetrating percussive stunning"],
  ["Gas Stunning", "Gas Stunning"],
  ["Electric Stunning", "Electric Stunning for Goat, Sheep, and Cattle"],
  ["Water-bath electrical stunning", "Water-bath electrical stunning for Poultry"],
  ["Others", "Others"],
];

const FREQUENCIES = ["Monthly", "Quarterly", "Bi-Annually", "Annually"];
const OWNERSHIP = [
  ["Private", "Organisation is muslim-owned"],
  ["Public", "Parent organisation is muslim-owned"],
  ["Non-Profit", "Neither organisation nor parent organisation is muslim-owned"],
  ["Government", "Organisation/Department/Section is under government"],
];
const YES_NO = [
  ["yes", "Yes"],
  ["no", "No"],
];

const PDF = "application/pdf";
const PROOF_TYPES = "image/png,image/jpeg,image/webp,application/pdf";
const AUDIT_FIELD = "audit-report";
const STANDARDS_FIELD = "international-standards";
const RECOGNITION_FIELD = "other-country-recognition";

const INITIAL = {
  auditFrequency: "",
  auditTeam: "",
  ownership: "",
  affiliations: "",
  affiliationDetails: "",
  outsideCountry: "",
  abattoirs: "",
  stunning: "",
  otherStunning: "",
  forThailand: "",
};

const newProofField = () => `proof-${Math.random().toString(36).slice(2, 10)}`;
let nextItemId = 0;
const newCompany = () => ({ id: ++nextItemId, name: "", scope: "", proof: [], proofField: newProofField() });
const newAbattoir = () => ({ id: ++nextItemId, name: "", weight: "", proof: [], proofField: newProofField() });

const lower = value => (value ? String(value).toLowerCase() : "");

export default function Form3() {
  const navigate = useNavigate();
  const { values, setValues, errors, setErrors, bind, setField } = useFormValues(INITIAL);
  const [auditReports, setAuditReports] = useState([]);
  const [standards, setStandards] = useState([]);
  const [recognitions, setRecognitions] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [abattoirs, setAbattoirs] = useState([]);
  const [animals, setAnimals] = useState([]);
  const [stunningMethods, setStunningMethods] = useState([]);

  const { save, saving, savedAt, savedFor } = useDraftForm({
    formKey: "form3",
    step: 3,
    onLoad: saved => {
      setValues({
        auditFrequency: saved.audit_frequency || "",
        auditTeam: saved.audit_team || "",
        ownership: saved.ownership_structure || "",
        affiliations: saved.affiliations || "",
        affiliationDetails: saved.affiliation_details || "",
        outsideCountry: saved.halal_certification_service_outside_country_yes
          ? "yes"
          : saved.halal_certification_service_outside_country_no
            ? "no"
            : "",
        abattoirs: lower(saved.abattoirs),
        stunning: lower(saved.stunning),
        otherStunning: saved.stunning_method_others || "",
        forThailand: lower(saved.abattoirs_for_Thailand),
      });
      setAnimals(saved.animal_types || []);
      setStunningMethods(saved.stunning_methods || []);
      setCompanies(
        (saved.company_name_certified_outside_country || []).map(company => ({
          id: ++nextItemId,
          name: company.company_name || "",
          scope: company.scope_of_certification || "",
          proof: [],
          proofField: company.proof_field || newProofField(),
        })),
      );
      setAbattoirs(
        (saved.company_details_exporting_to_Thailand || []).map(abattoir => ({
          id: ++nextItemId,
          name: abattoir.company_name || "",
          weight: abattoir.weight_exported || "",
          proof: [],
          proofField: abattoir.proof_field || newProofField(),
        })),
      );
    },
  });

  const othersChecked = stunningMethods.includes("Others");
  const clearError = name => setErrors(prev => (prev[name] ? { ...prev, [name]: "" } : prev));

  const answer = (name, onNo) => value => {
    setField(name, value);
    if (value === "no") onNo?.();
  };
  const answerOutside = answer("outsideCountry", () => setCompanies([]));
  const answerStunning = answer("stunning", () => {
    setStunningMethods([]);
    setField("otherStunning", "");
  });
  const answerThailand = answer("forThailand", () => setAbattoirs([]));
  // Not certifying abattoirs makes the abattoir questions below irrelevant, so they are hidden and emptied.
  const answerAbattoirs = answer("abattoirs", () => {
    setAnimals([]);
    setStunningMethods([]);
    setAbattoirs([]);
    setValues(prev => ({ ...prev, stunning: "", otherStunning: "", forThailand: "" }));
    setErrors(prev => ({ ...prev, stunning: "", forThailand: "" }));
  });

  const updateItem = (setItems, items) => (id, patch) =>
    setItems(items.map(item => (item.id === id ? { ...item, ...patch } : item)));

  function validate() {
    const found = {};
    const order = [];
    const need = (key, id, ok, message) => {
      order.push([key, id]);
      if (!ok) found[key] = message;
    };
    const filled = value => Boolean(String(value).trim());

    need(
      "auditFrequency",
      "audit-frequency",
      filled(values.auditFrequency),
      "Choose how often internal audits happen.",
    );
    need("auditTeam", "audit-team", filled(values.auditTeam), "Describe your internal audit team.");
    need(
      "auditReports",
      AUDIT_FIELD,
      auditReports.length > 0 || savedFor(AUDIT_FIELD).length > 0,
      "Please attach an example audit report (PDF).",
    );
    need("ownership", "ownership-structure", filled(values.ownership), "Choose the ownership structure.");
    need("affiliations", "affiliations", filled(values.affiliations), "Please answer this question.");
    if (values.affiliations === "Yes") {
      need(
        "affiliationDetails",
        "affiliation-details",
        filled(values.affiliationDetails),
        "Please describe the affiliations.",
      );
    }

    need("outsideCountry", "outside-country-0", Boolean(values.outsideCountry), "Please answer this question.");
    if (values.outsideCountry === "yes") {
      need("companies", "add-company", companies.length > 0, "Add at least one certified company.");
      companies.forEach((company, index) => {
        need(
          `company-${company.id}-name`,
          `company-name-${company.id}`,
          filled(company.name),
          "Enter the company name.",
        );
        need(
          `company-${company.id}-scope`,
          `company-scope-${company.id}`,
          filled(company.scope),
          "Choose the scope of certification.",
        );
        need(
          `company-${company.id}-proof`,
          `company-proof-${company.id}`,
          company.proof.length > 0 || savedFor(company.proofField).length > 0,
          "Attach the halal certificate proof.",
        );
      });
    }

    need("abattoirs", "abattoirs-0", Boolean(values.abattoirs), "Please answer this question.");
    if (values.abattoirs === "yes")
      need("animals", "animal-types-0", animals.length > 0, "Select at least one animal type.");

    // The two questions about certified abattoirs only apply when the organisation certifies abattoirs at all.
    const certifiesAbattoirs = values.abattoirs === "yes";
    need("stunning", "stunning-0", !certifiesAbattoirs || Boolean(values.stunning), "Please answer this question.");
    if (certifiesAbattoirs && values.stunning === "yes") {
      need("stunningMethods", "stunning-methods-0", stunningMethods.length > 0, "Select at least one stunning method.");
      if (othersChecked)
        need("otherStunning", "other-stunning", filled(values.otherStunning), "Please specify the other method.");
    }

    need("forThailand", "for-thailand-0", !certifiesAbattoirs || Boolean(values.forThailand), "Please answer this question.");
    if (certifiesAbattoirs && values.forThailand === "yes") {
      need("abattoirsList", "add-abattoir", abattoirs.length > 0, "Add at least one abattoir.");
      abattoirs.forEach(abattoir => {
        need(
          `abattoir-${abattoir.id}-name`,
          `abattoir-name-${abattoir.id}`,
          filled(abattoir.name),
          "Enter the company name.",
        );
        need(
          `abattoir-${abattoir.id}-weight`,
          `abattoir-weight-${abattoir.id}`,
          filled(abattoir.weight),
          "Enter the weight exported per year.",
        );
        need(
          `abattoir-${abattoir.id}-proof`,
          `abattoir-proof-${abattoir.id}`,
          abattoir.proof.length > 0 || savedFor(abattoir.proofField).length > 0,
          "Attach the halal certificate proof.",
        );
      });
    }
    return { found, order };
  }

  function buildData() {
    const firstName = (files, field) => files[0]?.name ?? savedFor(field)[0]?.name ?? null;
    const allNames = (files, field) => (files.length ? files.map(f => f.name) : savedFor(field).map(f => f.name));
    return {
      audit_frequency: values.auditFrequency,
      audit_team: values.auditTeam.trim(),
      audit_report: firstName(auditReports, AUDIT_FIELD),
      ownership_structure: values.ownership,
      affiliations: values.affiliations,
      affiliation_details: values.affiliationDetails.trim(),
      halal_certification_service_outside_country_yes: values.outsideCountry === "yes" ? "Yes" : null,
      halal_certification_service_outside_country_no: values.outsideCountry === "no" ? "No" : null,
      abattoirs: values.abattoirs || null,
      animal_types: animals,
      stunning: values.abattoirs === "yes" ? values.stunning || null : null,
      stunning_methods: values.abattoirs === "yes" ? stunningMethods : [],
      stunning_method_others: values.abattoirs === "yes" && othersChecked ? values.otherStunning.trim() : "",
      abattoirs_for_Thailand:
        values.abattoirs !== "yes" ? null : values.forThailand === "yes" ? "Yes" : values.forThailand === "no" ? "No" : null,
      company_name_certified_outside_country: companies.map(company => ({
        company_name: company.name.trim(),
        scope_of_certification: company.scope,
        halal_certificate_proof: firstName(company.proof, company.proofField),
        proof_field: company.proofField,
      })),
      company_details_exporting_to_Thailand: abattoirs.map(abattoir => ({
        company_name: abattoir.name.trim(),
        weight_exported: abattoir.weight.trim(),
        halal_certificate: firstName(abattoir.proof, abattoir.proofField),
        proof_field: abattoir.proofField,
      })),
      fileContainer: firstName(standards, STANDARDS_FIELD),
      fileContainer2: allNames(recognitions, RECOGNITION_FIELD),
    };
  }

  const pending = () => [
    ...auditReports.map(file => ({ field: AUDIT_FIELD, file })),
    ...companies.flatMap(company => company.proof.map(file => ({ field: company.proofField, file }))),
    ...abattoirs.flatMap(abattoir => abattoir.proof.map(file => ({ field: abattoir.proofField, file }))),
    ...standards.map(file => ({ field: STANDARDS_FIELD, file })),
    ...recognitions.map(file => ({ field: RECOGNITION_FIELD, file })),
  ];

  const inUse = () =>
    new Set([
      AUDIT_FIELD,
      STANDARDS_FIELD,
      RECOGNITION_FIELD,
      ...companies.map(c => c.proofField),
      ...abattoirs.map(a => a.proofField),
    ]);

  function afterSave(ok) {
    if (!ok) return;
    setAuditReports([]);
    setStandards([]);
    setRecognitions([]);
    setCompanies(items => items.map(item => ({ ...item, proof: [] })));
    setAbattoirs(items => items.map(item => ({ ...item, proof: [] })));
  }

  function submit(next) {
    const used = inUse();
    return save({ data: buildData(), files: pending(), next, keep: upload => used.has(upload.field) }).then(afterSave);
  }

  function handleSubmit(event) {
    event.preventDefault();
    const { found, order } = validate();
    if (Object.keys(found).length) {
      setErrors(found);
      return revealFirstError(found, order);
    }
    submit("/apply/4");
  }

  return (
    <FormShell
      name="form3"
      title="FHCB Recognition Application Form - Internal Audit Practices, Ownership, and Affiliations"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="form3"
          onPrevious={() => navigate("/apply/2")}
          onSave={() => submit(null)}
          saving={saving}
          savedAt={savedAt}
        />
      }
    >
      <form id="form3" onSubmit={handleSubmit} noValidate>
        <Section
          title="Internal Audit Procedures"
          description="Please provide details about your internal audit procedures for Halal certification."
        >
          <SelectField
            id="audit-frequency"
            label="Frequency of internal audits"
            required
            options={FREQUENCIES}
            placeholder="Select frequency"
            {...bind("auditFrequency")}
          />
          <TextField
            id="audit-team"
            label="Internal audit team"
            required
            placeholder="Describe the composition of your internal audit team"
            {...bind("auditTeam")}
          />
          <Field
            label="Internal audit reports"
            htmlFor={AUDIT_FIELD}
            required
            full
            error={errors.auditReports}
            hint="Attach an example audit report"
          >
            <UploadField
              id={AUDIT_FIELD}
              accept={PDF}
              multiple
              value={auditReports}
              existing={savedFor(AUDIT_FIELD)}
              onChange={files => {
                setAuditReports(files);
                clearError("auditReports");
              }}
              hint="PDF only, up to 10 MB each"
              invalid={Boolean(errors.auditReports)}
            />
          </Field>
        </Section>

        <Section
          title="Ownership and Affiliations"
          description="Please provide information about the ownership structure and any affiliations your organisation has."
        >
          <SelectField
            id="ownership-structure"
            label="Ownership structure"
            required
            full
            options={OWNERSHIP}
            placeholder="Select ownership"
            {...bind("ownership")}
          />
          <SelectField
            id="affiliations"
            label="Is your organisation affiliated with any non-muslim organisation or entity?"
            required
            full
            options={["Yes", "No"]}
            placeholder="Select"
            {...bind("affiliations")}
          />
          <TextArea
            id="affiliation-details"
            label="If yes, details of the affiliations"
            required={values.affiliations === "Yes"}
            placeholder="Please describe in detail"
            {...bind("affiliationDetails")}
          />
        </Section>

        <Section title="Halal Certification Activities">
          <RadioGroup
            id="outside-country"
            label="Does your organisation provide halal certification services outside your country of registration?"
            required
            options={YES_NO}
            value={values.outsideCountry}
            onChange={answerOutside}
            error={errors.outsideCountry}
          />

          {values.outsideCountry === "yes" && (
            <>
              <div className="fk-full">
                <p className="fk-subhead">Companies certified outside your country</p>
                <p className="fk-subhead-note">Add each company separately with its scope and halal certificate.</p>
                {errors.companies && (
                  <small className="fk-error" role="alert">
                    {errors.companies}
                  </small>
                )}
              </div>
              {companies.map((company, index) => {
                const update = patch => updateItem(setCompanies, companies)(company.id, patch);
                return (
                  <ItemCard
                    key={company.id}
                    title={`Company ${index + 1}`}
                    onRemove={() => setCompanies(companies.filter(c => c.id !== company.id))}
                  >
                    <TextField
                      id={`company-name-${company.id}`}
                      label="Company name"
                      required
                      placeholder="Enter company name"
                      value={company.name}
                      onChange={e => {
                        update({ name: e.target.value });
                        clearError(`company-${company.id}-name`);
                      }}
                      error={errors[`company-${company.id}-name`]}
                    />
                    <SelectField
                      id={`company-scope-${company.id}`}
                      label="Scope of certification"
                      required
                      options={SCOPES}
                      placeholder="Select type of scope"
                      value={company.scope}
                      onChange={e => {
                        update({ scope: e.target.value });
                        clearError(`company-${company.id}-scope`);
                      }}
                      error={errors[`company-${company.id}-scope`]}
                    />
                    <Field
                      label="Halal certificate proof"
                      htmlFor={`company-proof-${company.id}`}
                      required
                      full
                      error={errors[`company-${company.id}-proof`]}
                    >
                      <UploadField
                        id={`company-proof-${company.id}`}
                        accept={PROOF_TYPES}
                        value={company.proof}
                        existing={savedFor(company.proofField)}
                        onChange={proof => {
                          update({ proof });
                          clearError(`company-${company.id}-proof`);
                        }}
                        hint="PDF or image, up to 10 MB"
                        invalid={Boolean(errors[`company-${company.id}-proof`])}
                      />
                    </Field>
                  </ItemCard>
                );
              })}
              <AddButton id="add-company" onClick={() => setCompanies([...companies, newCompany()])}>
                Add certified company
              </AddButton>
            </>
          )}

          <RadioGroup
            id="abattoirs"
            label="Does your organisation certify abattoirs?"
            required
            options={YES_NO}
            value={values.abattoirs}
            onChange={answerAbattoirs}
            error={errors.abattoirs}
          />
          {values.abattoirs === "yes" && (
            <CheckGroup
              id="animal-types"
              label="Animal type(s)"
              required
              options={ANIMALS}
              selected={animals}
              onChange={list => {
                setAnimals(list);
                clearError("animals");
              }}
              error={errors.animals}
            />
          )}

          {values.abattoirs === "yes" && (
          <>
          <RadioGroup
            id="stunning"
            label="Is stunning applied in your certified abattoirs?"
            required
            options={YES_NO}
            value={values.stunning}
            onChange={answerStunning}
            error={errors.stunning}
          />
          {values.stunning === "yes" && (
            <>
              <CheckGroup
                id="stunning-methods"
                label="Stunning method(s)"
                required
                options={STUNNING_METHODS}
                selected={stunningMethods}
                onChange={list => {
                  setStunningMethods(list);
                  clearError("stunningMethods");
                }}
                error={errors.stunningMethods}
              />
              {othersChecked && (
                <TextField
                  id="other-stunning"
                  label="Other stunning method"
                  required
                  full
                  placeholder="Please specify the other stunning method"
                  {...bind("otherStunning")}
                />
              )}
            </>
          )}

          <RadioGroup
            id="for-thailand"
            label="Does your organisation certify abattoirs that export to Thailand?"
            required
            options={YES_NO}
            value={values.forThailand}
            onChange={answerThailand}
            error={errors.forThailand}
          />
          {values.forThailand === "yes" && (
            <>
              <div className="fk-full">
                <p className="fk-subhead">Abattoirs exporting to Thailand</p>
                <p className="fk-subhead-note">Add each abattoir separately.</p>
                {errors.abattoirsList && (
                  <small className="fk-error" role="alert">
                    {errors.abattoirsList}
                  </small>
                )}
              </div>
              {abattoirs.map((abattoir, index) => {
                const update = patch => updateItem(setAbattoirs, abattoirs)(abattoir.id, patch);
                return (
                  <ItemCard
                    key={abattoir.id}
                    title={`Abattoir ${index + 1}`}
                    onRemove={() => setAbattoirs(abattoirs.filter(a => a.id !== abattoir.id))}
                  >
                    <TextField
                      id={`abattoir-name-${abattoir.id}`}
                      label="Company name"
                      required
                      placeholder="Name shown on the halal certificate"
                      value={abattoir.name}
                      onChange={e => {
                        update({ name: e.target.value });
                        clearError(`abattoir-${abattoir.id}-name`);
                      }}
                      error={errors[`abattoir-${abattoir.id}-name`]}
                    />
                    <TextField
                      id={`abattoir-weight-${abattoir.id}`}
                      label="Weight exported to Thailand per year"
                      required
                      placeholder="Weight in kg/year"
                      value={abattoir.weight}
                      onChange={e => {
                        update({ weight: e.target.value });
                        clearError(`abattoir-${abattoir.id}-weight`);
                      }}
                      error={errors[`abattoir-${abattoir.id}-weight`]}
                    />
                    <Field
                      label="Halal certificate proof"
                      htmlFor={`abattoir-proof-${abattoir.id}`}
                      required
                      full
                      error={errors[`abattoir-${abattoir.id}-proof`]}
                    >
                      <UploadField
                        id={`abattoir-proof-${abattoir.id}`}
                        accept={PROOF_TYPES}
                        value={abattoir.proof}
                        existing={savedFor(abattoir.proofField)}
                        onChange={proof => {
                          update({ proof });
                          clearError(`abattoir-${abattoir.id}-proof`);
                        }}
                        hint="PDF or image, up to 10 MB"
                        invalid={Boolean(errors[`abattoir-${abattoir.id}-proof`])}
                      />
                    </Field>
                  </ItemCard>
                );
              })}
              <AddButton id="add-abattoir" onClick={() => setAbattoirs([...abattoirs, newAbattoir()])}>
                Add abattoir exporting to Thailand
              </AddButton>
            </>
          )}
          </>
          )}
        </Section>

        <Section title="Accreditations and Recognition">
          <Field label="International standards accreditation (e.g. ISO)" htmlFor={STANDARDS_FIELD} full>
            <UploadField
              id={STANDARDS_FIELD}
              accept={PDF}
              multiple
              value={standards}
              existing={savedFor(STANDARDS_FIELD)}
              onChange={setStandards}
              hint="PDF only, up to 10 MB each"
            />
          </Field>
          <Field
            label="Recognition from other countries (e.g. JAKIM, MUIS, BPJPH, EIAC, GAC, Saudi Halal Center)"
            htmlFor={RECOGNITION_FIELD}
            full
          >
            <UploadField
              id={RECOGNITION_FIELD}
              accept={PDF}
              multiple
              value={recognitions}
              existing={savedFor(RECOGNITION_FIELD)}
              onChange={setRecognitions}
              hint="PDF only, up to 10 MB each"
            />
          </Field>
        </Section>
      </form>
    </FormShell>
  );
}
