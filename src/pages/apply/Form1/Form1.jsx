// หน้าที่ของไฟล์นี้ เก็บข้อมูลหน่วยงาน ผู้ติดต่อ ประเทศ และโลโก้ เพื่อสร้างร่างใบสมัคร
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import FormShell, { ActionBar, CheckGroup, Field, Section, TextField, UploadField } from "../../../components/FormKit/FormKit";
import { saveFormStep } from "../../../lib/applications";
import { CONTINENTS, COUNTRIES_BY_CONTINENT } from "../../../lib/countries";
import { draft } from "../../../lib/draft";
import { notifyError, notifySuccess } from "../../../lib/notify";
import { europeScopeProblems, SCOPE_OPTIONS } from "../../../lib/scopes";
import { supabase } from "../../../lib/supabase";
import { unsaved } from "../../../lib/unsaved";
import { validateEmail } from "../../../lib/validation";
import "./Form1.css";

const ORGANISATION_TYPES = [
  "Government",
  "Non-Profit Organisation",
  "Company Limited",
  "Commercial",
  "Religious Organisation",
  "Independent organisation under Government",
];

const SCHOOLS = [
  ["Sunni - Hanafi", "Sunni - Hanafi"],
  ["Sunni - Maliki", "Sunni - Maliki"],
  ["Sunni - Shafi'i", "Sunni - Shafi'i"],
  ["Sunni - Hanifi", "Sunni - Hanifi"],
  ["Sunni - Thahiri", "Sunni - Thahiri"],
  ["Sunni - Zahiri", "Sunni - Zahiri"],
  ["Sunni - Salafi", "Sunni - Salafi"],
  ["Sunni - Wahhabi", "Sunni - Wahhabi"],
  ["Sunni - Other", "Sunni Other"],
  ["Sunni - Hanbali", "Sunni - Hanbali"],
  ["Shia - Zaidi", "Shia Zaidi"],
  ["Shia - Ja'fari", "Shia Ja'fari"],
  ["Shia - Ismaili", "Shia Ismaili"],
  ["Shia - Zaydi", "Shia Zaydi"],
  ["Shia - Other", "Shia Other"],
];

const INITIAL = {
  companyName: "",
  organisationType: "",
  organisationTypeOther: "",
  continent: "",
  country: "",
  countryOther: "",
  school: "",
  schoolOther: "",
  website: "",
  contactPerson: "",
  phone: "",
  email: "",
  europeWide: false,
  europeScopes: [],
  europeOtherScope: "",
};

const LOGO_FIELD = "application-logo";
const LOGO_ACCEPT = "image/png,image/jpeg,image/webp";
const ERROR_ORDER = [
  "logo",
  "companyName",
  "organisationType",
  "organisationTypeOther",
  "continent",
  "country",
  "countryOther",
  "school",
  "schoolOther",
  "website",
  "contactPerson",
  "phone",
  "email",
  "europeScopes",
];

const FIELD_ID = {
  logo: "application-logo",
  companyName: "company-name",
  organisationType: "organisation-type",
  organisationTypeOther: "organisation-type-specify",
  continent: "continent",
  country: "country",
  countryOther: "country-specify",
  school: "islamic-school",
  schoolOther: "school-specify",
  website: "enter-website",
  contactPerson: "contact-person",
  phone: "phone-number",
  email: "email",
  europeScopes: "europe-scope-0",
};

const resolve = (value, other) => (value === "others" ? other : value);

function fromSaved(saved) {
  const continent = saved.continent || "";
  const typeKnown = ORGANISATION_TYPES.includes(saved.organisation_type);
  const countryKnown = (COUNTRIES_BY_CONTINENT[continent] ?? []).includes(saved.country);
  const schoolKnown = SCHOOLS.some(([value]) => value === saved.islamic_school);
  return {
    companyName: saved.company_name || "",
    organisationType: saved.organisation_type ? (typeKnown ? saved.organisation_type : "others") : "",
    organisationTypeOther: saved.organisation_type && !typeKnown ? saved.organisation_type : "",
    continent,
    country: saved.country ? (countryKnown ? saved.country : "others") : "",
    countryOther: saved.country && !countryKnown ? saved.country : "",
    school: saved.islamic_school ? (schoolKnown ? saved.islamic_school : "others") : "",
    schoolOther: saved.islamic_school && !schoolKnown ? saved.islamic_school : "",
    website: saved.website || "",
    contactPerson: saved.contact_person || "",
    phone: saved.phone || "",
    email: saved.email || "",
    europeWide: Boolean(saved.europeWideRecognition),
    europeScopes: saved.europeScopes || [],
    europeOtherScope: saved.europeOtherScope || "",
  };
}

const clock = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export default function Form1() {
  const navigate = useNavigate();
  const [values, setValues] = useState(INITIAL);
  const [errors, setErrors] = useState({});
  const [logo, setLogo] = useState([]);
  const [logoPreview, setLogoPreview] = useState(null);

  const [savedUploads, setSavedUploads] = useState([]);
  const [savedLogoUrl, setSavedLogoUrl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState("");

  const loadFailed = useRef(false);
  // A returned application was already paid for, so there is no way on to payment from it.
  const [returned, setReturned] = useState(false);
  // A returned application that was paid through the Europe-wide shortcut has no Form 6, so Form 1 must keep naming its scopes.
  const [returnedWithoutForm6, setReturnedWithoutForm6] = useState(false);
  const savedLogo = savedUploads.find(upload => upload.field === LOGO_FIELD);

  useEffect(() => {
    let cancelled = false;
    async function loadDraft() {
      if (!draft.id) return;
      let result;
      try {
        result = await supabase.from("fhcb_applications").select("form1, form6, status").eq("id", draft.id).maybeSingle();
      } catch (failure) {
        result = { data: null, error: failure };
      }
      if (result.error) {
        // The form stays empty, so saving it would overwrite the answers that are already stored.
        loadFailed.current = true;
        if (!cancelled) notifyError("Your saved answers could not be loaded. Please reload the page before saving.");
        return;
      }
      const { data } = result;
      if (cancelled || !data?.form1) return;
      setValues(fromSaved(data.form1));
      setReturned(data.status === "needs_correction");
      setReturnedWithoutForm6(data.status === "needs_correction" && !data.form6?.scopeOfActivities?.length);
      const uploads = data.form1.uploads || [];
      setSavedUploads(uploads);
      const stored = uploads.find(upload => upload.field === LOGO_FIELD);
      if (stored) {
        const { data: signed } = await supabase.storage.from("documents").createSignedUrl(stored.path, 3600);
        if (!cancelled) setSavedLogoUrl(signed?.signedUrl ?? null);
      }
    }
    loadDraft();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!logo[0]) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logo[0]);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  const set = name => event => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setValues(prev => ({ ...prev, [name]: value }));

    setErrors(prev => (prev[name] ? { ...prev, [name]: "" } : prev));
  };

  function changeContinent(event) {
    const continent = event.target.value;
    setValues(prev => ({
      ...prev,
      continent,
      country: "",
      countryOther: "",

      europeWide: continent === "Europe" ? prev.europeWide : false,
    }));
    setErrors(prev => ({ ...prev, continent: "", country: "" }));
  }

  const countries = COUNTRIES_BY_CONTINENT[values.continent] ?? [];

  function validate() {
    const found = {};
    const required = (name, value, message) => {
      if (!String(value).trim()) found[name] = message;
    };

    if (!logo.length && !savedLogo) found.logo = "Please upload your organisation's logo.";
    required("companyName", values.companyName, "Enter the organisation's name.");
    required("organisationType", values.organisationType, "Choose the organisation type.");
    if (values.organisationType === "others")
      required("organisationTypeOther", values.organisationTypeOther, "Please specify the type.");
    required("continent", values.continent, "Choose the continent.");
    required("country", values.country, "Choose the country.");
    if (values.country === "others") required("countryOther", values.countryOther, "Please specify the country.");
    required("school", values.school, "Choose the school of thought.");
    if (values.school === "others")
      required("schoolOther", values.schoolOther, "Please specify the school of thought.");
    required("contactPerson", values.contactPerson, "Enter the contact person's name.");
    required("phone", values.phone, "Enter a phone number.");
    required("email", values.email, "Enter a contact email.");
    if (!found.email && !validateEmail(values.email.trim())) found.email = "Enter a valid email address.";
    if (values.website.trim() && !/^https?:\/\/\S+\.\S+/i.test(values.website.trim())) {
      found.website = "Start with https:// (for example https://www.example.com).";
    }
    return found;
  }

  function reject(found) {
    setErrors(found);
    const first = ERROR_ORDER.find(name => found[name]);
    const element = first && document.getElementById(FIELD_ID[first]);
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
    element?.focus({ preventScroll: true });
  }

  function buildForm1() {
    return {
      company_name: values.companyName.trim(),
      organisation_type: resolve(values.organisationType, values.organisationTypeOther),
      continent: values.continent,
      country: resolve(values.country, values.countryOther),
      europeWideRecognition: values.europeWide,
      ...(values.europeWide
        ? {
            europeScopes: values.europeScopes,
            europeOtherScope: values.europeScopes.includes("Others") ? values.europeOtherScope.trim() : "",
          }
        : {}),
      contact_person: values.contactPerson.trim(),
      phone: values.phone.trim(),
      email: values.email.trim(),
      website: values.website.trim(),
      islamic_school: resolve(values.school, values.schoolOther),
    };
  }

  async function save(next) {
    if (loadFailed.current) {
      notifyError("Your saved answers were not loaded, so saving is blocked to protect them. Please reload the page.");
      return false;
    }
    setSaving(true);
    const form1 = buildForm1();

    // A new logo replaces the stored one; otherwise the stored upload (with its storage path) is kept as it is.
    const { ok, uploads } = await saveFormStep({
      formKey: "form1",
      step: 1,
      data: form1,
      files: logo.map(file => ({ field: LOGO_FIELD, file })),
      keepUploads: logo.length ? [] : savedUploads,
      createIfMissing: true,
    });
    setSaving(false);
    if (!ok) return false;

    draft.writeJson("form1_data", form1);
    unsaved.clear();
    setSavedAt(clock());
    if (logo.length) {
      setSavedUploads(uploads);
      setSavedLogoUrl(logoPreview);
      setLogo([]);
    }
    if (next) navigate(next);
    return true;
  }

  // The shortcut skips Form 6, so the scopes of the certificate are chosen here.
  function checkEuropeScopes(found) {
    const problem = europeScopeProblems({ europeScopes: values.europeScopes, europeOtherScope: values.europeOtherScope })[0];
    if (problem) found.europeScopes = problem.replace(/^[^:]+: (.)/, (_, first) => first.toUpperCase());
    return found;
  }

  function handleSubmit(event) {
    event.preventDefault();
    const found = validate();
    if (returnedWithoutForm6 && values.continent === "Europe" && values.europeWide) checkEuropeScopes(found);
    if (Object.keys(found).length) return reject(found);
    save("/apply/2");
  }

  async function handleSaveDraft() {
    if (await save(null)) notifySuccess("Draft saved.");
  }

  async function goToEuropePayment() {
    const found = checkEuropeScopes(validate());
    if (Object.keys(found).length) return reject(found);

    draft.writeJson("paymentData", {
      selectedScopes: values.europeScopes,
      halalAuditorCount: 0,
      technicalAuditorCount: 0,
      shariahAuditorCount: 0,
    });

    await save("/payment");
  }

  const europeSelected = values.continent === "Europe";
  const invalid = name => (errors[name] ? { "aria-invalid": true } : {});
  const shownLogo = logoPreview || savedLogoUrl;

  return (
    <FormShell
      name="form1"
      title="FHCB Recognition Application Form"
      description="Please fill out the form below to apply for FHCB recognition."
      applicationCode={localStorage.getItem("application_code")}
      organisation={values.companyName}
      footer={<ActionBar formId="form1" onSave={handleSaveDraft} saving={saving} savedAt={savedAt} />}
    >
      <form id="form1" onSubmit={handleSubmit} noValidate>
        <Section title="Organisation">
          <Field label="Organisation logo" htmlFor={LOGO_FIELD} required full error={errors.logo}>
            <UploadField
              id={LOGO_FIELD}
              accept={LOGO_ACCEPT}
              value={logo}
              onChange={files => {
                setLogo(files);
                setErrors(prev => ({ ...prev, logo: "" }));
              }}
              existing={savedLogo ? [{ name: savedLogo.name }] : []}
              hint="PNG, JPEG or WebP, up to 10 MB"
              invalid={Boolean(errors.logo)}
            />
            {shownLogo && <img className="fk-logo-preview" src={shownLogo} alt="Logo preview" />}
          </Field>

          <Field
            label="Company / Organisation name"
            htmlFor="company-name"
            required
            full
            error={errors.companyName}
            hint="Given name will be illustrated in certificate and CICOT website"
          >
            <input
              id="company-name"
              name="company-name"
              className="fk-input"
              type="text"
              value={values.companyName}
              onChange={set("companyName")}
              {...invalid("companyName")}
            />
          </Field>

          <Field label="Organisation type" htmlFor="organisation-type" required error={errors.organisationType}>
            <select
              id="organisation-type"
              name="organisation-type"
              className="fk-input"
              value={values.organisationType}
              onChange={set("organisationType")}
              {...invalid("organisationType")}
            >
              <option value="">Select type</option>
              {ORGANISATION_TYPES.map(type => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
              <option value="others">Others</option>
            </select>
          </Field>

          {values.organisationType === "others" && (
            <Field
              label="Please specify"
              htmlFor="organisation-type-specify"
              required
              error={errors.organisationTypeOther}
            >
              <input
                id="organisation-type-specify"
                name="organisation-type-specify"
                className="fk-input"
                type="text"
                placeholder="Type of organisation"
                value={values.organisationTypeOther}
                onChange={set("organisationTypeOther")}
                {...invalid("organisationTypeOther")}
              />
            </Field>
          )}
        </Section>

        <Section title="Location">
          <Field label="Continent" htmlFor="continent" required error={errors.continent}>
            <select
              id="continent"
              name="continent"
              className="fk-input"
              value={values.continent}
              onChange={changeContinent}
              {...invalid("continent")}
            >
              <option value="">Select continent</option>
              {CONTINENTS.map(continent => (
                <option key={continent} value={continent}>
                  {continent}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Country" htmlFor="country" required error={errors.country}>
            <select
              id="country"
              name="country"
              className="fk-input"
              value={values.country}
              onChange={set("country")}
              {...invalid("country")}
            >
              <option value="">Select country</option>
              {countries.map(country => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
              <option value="others">Others</option>
            </select>
          </Field>

          {values.country === "others" && (
            <Field label="Please specify the country" htmlFor="country-specify" required error={errors.countryOther}>
              <input
                id="country-specify"
                name="country-specify"
                className="fk-input"
                type="text"
                placeholder="Country"
                value={values.countryOther}
                onChange={set("countryOther")}
                {...invalid("countryOther")}
              />
            </Field>
          )}

          <Field label="Islamic school of thought adopted" htmlFor="islamic-school" required error={errors.school}>
            <select
              id="islamic-school"
              name="islamic-school"
              className="fk-input"
              value={values.school}
              onChange={set("school")}
              {...invalid("school")}
            >
              <option value="">Select school of thought</option>
              {SCHOOLS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="others">Others</option>
            </select>
          </Field>

          {values.school === "others" && (
            <Field label="Please specify" htmlFor="school-specify" required error={errors.schoolOther}>
              <input
                id="school-specify"
                name="school-specify"
                className="fk-input"
                type="text"
                placeholder="School of thought"
                value={values.schoolOther}
                onChange={set("schoolOther")}
                {...invalid("schoolOther")}
              />
            </Field>
          )}

          {europeSelected && (
            <div className="fk-full fk-callout">
              <label className="fk-check">
                <input
                  type="checkbox"
                  id="europeWideRecognition"
                  name="europeWideRecognition"
                  checked={values.europeWide}
                  onChange={set("europeWide")}
                />
                <span>I want CICOT to recognize me across entire Europe</span>
              </label>
              <p>
                This covers European Union member states: Austria, Belgium, Bulgaria, Croatia, Cyprus, Czechia (Czech
                Republic), Denmark, Estonia, Finland, France, Germany, Greece, Hungary, Ireland, Italy, Latvia,
                Lithuania, Luxembourg, Malta, Netherlands, Poland, Portugal, Romania, Slovakia, Slovenia, Spain, and
                Sweden.{" "}
                <strong>
                  This will allow you to certify halal products and services throughout all European countries under one
                  certificate.
                </strong>
              </p>

              {values.europeWide && (
                <div className="fk-callout-selected">
                  <p>✓ Europe-wide Recognition Selected (US$ 3,000 additional fee)</p>
                  <CheckGroup
                    id="europe-scope"
                    label="Scope of halal certification activities"
                    hint={
                      returned
                        ? "They are printed on the certificate."
                        : "Needed to pay from here. US$ 1,500 for the first scope, US$ 200 for each further one. They are printed on the certificate."
                    }
                    options={SCOPE_OPTIONS}
                    selected={values.europeScopes}
                    onChange={list => {
                      setValues(prev => ({ ...prev, europeScopes: list }));
                      setErrors(prev => ({ ...prev, europeScopes: "" }));
                    }}
                    error={errors.europeScopes}
                  />
                  {values.europeScopes.includes("Others") && (
                    <TextField id="europe-other-scope" label="Other scope" full value={values.europeOtherScope} onChange={set("europeOtherScope")} />
                  )}
                  {!returned && (
                    <button
                      type="button"
                      className="fk-btn fk-btn-primary fk-btn-wide"
                      disabled={saving}
                      onClick={goToEuropePayment}
                    >
                      View Payment Summary &amp; Continue
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </Section>

        <Section title="Contact">
          <Field label="Contact person" htmlFor="contact-person" required error={errors.contactPerson}>
            <input
              id="contact-person"
              name="contact-person"
              className="fk-input"
              type="text"
              placeholder="Full name of the contact person"
              value={values.contactPerson}
              onChange={set("contactPerson")}
              {...invalid("contactPerson")}
            />
          </Field>

          <Field label="Phone number" htmlFor="phone-number" required error={errors.phone}>
            <input
              id="phone-number"
              name="phone-number"
              className="fk-input"
              type="tel"
              placeholder="e.g. +66 2 123 4567"
              value={values.phone}
              onChange={set("phone")}
              {...invalid("phone")}
            />
          </Field>

          <Field label="Email" htmlFor="email" required error={errors.email}>
            <input
              id="email"
              name="email"
              className="fk-input"
              type="email"
              placeholder="Official contact email"
              value={values.email}
              onChange={set("email")}
              {...invalid("email")}
            />
          </Field>

          <Field label="Website" htmlFor="enter-website" error={errors.website} hint="Optional">
            <input
              id="enter-website"
              name="enter-website"
              className="fk-input"
              type="url"
              placeholder="https://www.example.com"
              value={values.website}
              onChange={set("website")}
              {...invalid("website")}
            />
          </Field>
        </Section>
      </form>
    </FormShell>
  );
}
