// หน้าที่ของไฟล์นี้ เก็บข้อมูลจดทะเบียน ที่ตั้ง และไฟล์รับรองการจดทะเบียน
import { useNavigate } from "react-router-dom";
import FormShell, { ActionBar, Field, Section, TextField, UploadField } from "../../../components/FormKit/FormKit";
import useDraftForm, { revealFirstError, useFormValues } from "../../../components/FormKit/useFormKit";
import { useState } from "react";
import "./Form2.css";

const INITIAL = {
  registeredName: "",
  registeredAuthority: "",
  registrationNumber: "",
  countryOfRegistration: "",
  dateOfRegistration: "",
  yearsInvolved: "",
  houseNumber: "",
  villageNumber: "",
  street: "",
  city: "",
  state: "",
  postalCode: "",
  country: "",
};

const CERTIFICATE_FIELD = "registration-certificate";

const ORDER = [
  ["registeredName", "registered-name"],
  ["registeredAuthority", "registered-authority"],
  ["registrationNumber", "registration-number"],
  ["countryOfRegistration", "country-of-registration"],
  ["yearsInvolved", "year-of-involvement"],
  ["certificate", CERTIFICATE_FIELD],
  ["houseNumber", "house-number"],
  ["villageNumber", "village-number"],
  ["street", "street-road"],
  ["city", "city"],
  ["state", "state-province"],
  ["postalCode", "postal-code"],
  ["country", "country"],
];

const REQUIRED = {
  registeredName: "Enter the registered name.",
  registeredAuthority: "Enter the registering authority.",
  registrationNumber: "Enter the registration number.",
  countryOfRegistration: "Enter the country of registration.",
  yearsInvolved: "Enter the year you began halal certification.",
  houseNumber: "Enter the house number.",
  villageNumber: "Enter the village number.",
  street: "Enter the street or road.",
  city: "Enter the city.",
  state: "Enter the state or province.",
  postalCode: "Enter the postal code.",
  country: "Enter the country.",
};

const fromSaved = saved => ({
  registeredName: saved.registered_name || "",
  registeredAuthority: saved.registered_authority || "",
  registrationNumber: saved.registration_number || "",
  countryOfRegistration: saved.country_of_registration || "",
  dateOfRegistration: saved.date_of_registration || "",
  yearsInvolved: saved.year_of_involvement_in_halal_certification || "",
  houseNumber: saved.house_number || "",
  villageNumber: saved.village_number || "",
  street: saved.street_road || "",
  city: saved.city || "",
  state: saved.state_province || "",
  postalCode: saved.postal_code || "",
  country: saved.country || "",
});

export default function Form2() {
  const navigate = useNavigate();
  const { values, setValues, errors, setErrors, bind } = useFormValues(INITIAL);
  const [certificate, setCertificate] = useState([]);
  const { save, saving, savedAt, savedFor } = useDraftForm({
    formKey: "form2",
    step: 2,
    onLoad: saved => setValues(fromSaved(saved)),
  });

  const savedCertificate = savedFor(CERTIFICATE_FIELD);

  function buildData() {
    return {
      registered_name: values.registeredName.trim(),
      registered_authority: values.registeredAuthority.trim(),
      registration_number: values.registrationNumber.trim(),
      country_of_registration: values.countryOfRegistration.trim(),
      date_of_registration: values.dateOfRegistration,
      year_of_involvement_in_halal_certification: values.yearsInvolved,
      house_number: values.houseNumber.trim(),
      village_number: values.villageNumber.trim(),
      street_road: values.street.trim(),
      city: values.city.trim(),
      state_province: values.state.trim(),
      postal_code: values.postalCode.trim(),
      country: values.country.trim(),
    };
  }

  const files = () => certificate.map(file => ({ field: CERTIFICATE_FIELD, file }));

  function validate() {
    const found = {};
    Object.entries(REQUIRED).forEach(([name, message]) => {
      if (!String(values[name]).trim()) found[name] = message;
    });
    if (!found.yearsInvolved && Number(values.yearsInvolved) < 0) found.yearsInvolved = "Enter a valid year.";
    if (!certificate.length && !savedCertificate.length)
      found.certificate = "Please upload the registration certificate.";
    return found;
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = validate();
    if (Object.keys(found).length) {
      setErrors(found);
      return revealFirstError(found, ORDER);
    }
    save({ data: buildData(), files: files(), next: "/apply/3" }).then(ok => ok && setCertificate([]));
  }

  const saveDraft = () => save({ data: buildData(), files: files() }).then(ok => ok && setCertificate([]));

  return (
    <FormShell
      name="form2"
      title="FHCB Recognition Application Form - Registration Details"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="form2"
          onPrevious={() => navigate("/apply/1")}
          onSave={saveDraft}
          saving={saving}
          savedAt={savedAt}
        />
      }
    >
      <form id="form2" onSubmit={handleSubmit} noValidate>
        <Section title="Registered Name" description="The name that is registered in your local authority.">
          <TextField
            id="registered-name"
            label="Registered name"
            required
            full
            placeholder="Enter your registered name"
            {...bind("registeredName")}
          />
          <TextField
            id="registered-authority"
            label="Registered authority"
            required
            placeholder="Enter your registered authority"
            {...bind("registeredAuthority")}
          />
          <TextField
            id="registration-number"
            label="Registration number"
            required
            placeholder="Enter your registration number"
            {...bind("registrationNumber")}
          />
          <TextField
            id="country-of-registration"
            label="Country of registration"
            required
            placeholder="Enter country of registration"
            {...bind("countryOfRegistration")}
          />
          <TextField
            id="date-of-registration"
            label="Date of registration"
            type="date"
            {...bind("dateOfRegistration")}
          />
          <TextField
            id="year-of-involvement"
            label="Year of involvement in halal certification"
            required
            type="number"
            min="0"
            placeholder="e.g. 8"
            hint="How many years you have been involved in halal certification"
            {...bind("yearsInvolved")}
          />

          <Field
            label="Business registration certificate"
            htmlFor={CERTIFICATE_FIELD}
            required
            full
            error={errors.certificate}
            hint="The certificate of organisation registration / business registration certificate"
          >
            <UploadField
              id={CERTIFICATE_FIELD}
              accept=".pdf,application/pdf"
              value={certificate}
              onChange={files => {
                setCertificate(files);
                setErrors(prev => ({ ...prev, certificate: "" }));
              }}
              existing={savedCertificate}
              hint="PDF only, up to 10 MB"
              invalid={Boolean(errors.certificate)}
            />
          </Field>
        </Section>

        <Section title="Registration Address" description="The address that is registered in your local authority.">
          <TextField
            id="house-number"
            label="House number"
            required
            placeholder="Enter house number"
            {...bind("houseNumber")}
          />
          <TextField
            id="village-number"
            label="Village number"
            required
            placeholder="Enter village number"
            {...bind("villageNumber")}
          />
          <TextField
            id="street-road"
            label="Street / road"
            required
            full
            placeholder="Enter street / road"
            {...bind("street")}
          />
          <TextField id="city" label="City" required placeholder="Enter city" {...bind("city")} />
          <TextField
            id="state-province"
            label="State / province"
            required
            placeholder="Enter state / province"
            {...bind("state")}
          />
          <TextField
            id="postal-code"
            label="Postal code"
            required
            placeholder="Enter postal code"
            {...bind("postalCode")}
          />
          <TextField id="country" label="Country" required placeholder="Enter country" {...bind("country")} />
        </Section>
      </form>
    </FormShell>
  );
}
