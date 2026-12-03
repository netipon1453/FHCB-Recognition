// หน้าที่ของไฟล์นี้ แสดงคำตอบและไฟล์ของแต่ละฟอร์มให้แอดมินตรวจเทียบ
import { useEffect, useRef, useState } from "react";
import { openDoc, signedDocUrl } from "../../lib/adminApi";
import Swal from "sweetalert2";
import { isCertificateExpired, isCertificateInStage, isCertificateValid, reissueCertificate } from "../../lib/certificates";
import { useDocPreview } from "./DocViewer";
import { FlagButton, FlagDetail, FlagScope, useAnswerFlag } from "./FormFlags";
import { applicationScopes } from "../../lib/scopes";

const PERSON_SECTIONS = [
  ["President / Chairman", "president"],
  ["Halal Certification Overall In-Charge", "overallInCharge"],
  ["Shariah Advisory Board", "shariahAdvisoryBoard"],
  ["Technical Auditors", "technicalAuditors"],
  ["Halal Auditors", "halalAuditors"],
  ["Shariah Auditors", "shariahAuditors"],
];

const SECTION_TITLES = Object.fromEntries(PERSON_SECTIONS.map(([title, key]) => [key, title]));

const PERSON_FILE_LABELS = {
  photo: "Photo",
  appointmentLetter: "Appointment letter",
  jobDescription: "Job description",
  educationCertificates: "Educational certificate",
  trainingCertificates: "Training certificate",
  tasCertificate: "TAS 8400-2025 certificate",
};

const FIELD_LABELS = {
  "application-logo": "Organisation logo",
  "registration-certificate": "Business registration certificate",
  "audit-report": "Internal audit report",
  "international-standards": "International standards accreditation",
  "other-country-recognition": "Recognition from other countries",
  "Attach-Halal-certificate-proof": "Halal certificate proof (certified company)",
  "abattoir-halal-certificate": "Halal certificate proof (abattoir)",
  "halal-regulation-file": "Standards / guidelines document",
  "certification-process": "Certification process and management system",
  "fhcb-processes": "FHCB halal processes",
  "fhcb-terms-conditions": "Terms & conditions",
  "sop-approval": "Approval procedure (SOP)",
  "logo-guidelines": "Halal certificate and logo guidelines",
  surveillance: "Surveillance procedure",
  "internal-audit-samples": "Internal audit documents",
  HalalApplicationFormClient: "Client application form",
  officialCertificate: "Official halal certificate",
  officialHalalLogo: "Official halal logo",
  statutoryDeclaration: "Statutory declaration",
  certificateRegistration: "Certificate registration",
  proofBilling: "Proof of billing",
  otherDocuments: "Other document",
  signature: "Authorised signature",
};

const OWNERSHIP = {
  Private: "Organisation is muslim-owned",
  Public: "Parent organisation is muslim-owned",
  "Non-Profit": "Neither organisation nor parent organisation is muslim-owned",
  Government: "Organisation/Department/Section is under government",
};

const AUDIT_FREQUENCY_KEYS = [
  "audit_frequency_high",
  "audit_frequency_3months",
  "audit_frequency_6months",
  "audit_frequency_Yearly",
  "audit_frequency_Validity",
  "audit_frequency_No",
];

export function fieldLabel(field) {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  if (field.startsWith("proof-")) return "Halal certificate proof";
  const [section, , file] = field.split(".");
  if (file) return `${SECTION_TITLES[section] ?? section} — ${PERSON_FILE_LABELS[file] ?? file}`;
  return field;
}

const safeUrl = value =>
  /^https?:\/\//i.test(value) ? value : "https://" + String(value || "").replace(/^[a-z]+:\/*/i, "");

const joined = value => (Array.isArray(value) ? value.filter(Boolean).join(", ") : value);
const yesNo = value => (value ? (String(value).toLowerCase() === "yes" ? "Yes" : "No") : "");

function Heading({ children }) {
  return <div className="modal-section-title">{children}</div>;
}

function Grid({ children }) {
  return <div className="info-grid">{children}</div>;
}

function Info({ label, value, full = false }) {
  const flag = useAnswerFlag(label);
  return (
    <div className={`info-item${full ? " full" : ""}${flag?.item ? " is-flagged" : ""}${flag?.editing ? " is-editing" : ""}`} data-flag-key={flag?.key}>
      <div className="info-label">
        {label}
        <FlagButton flag={flag} />
      </div>
      <div className={`info-val${value ? "" : " is-empty"}`}>{value || "—"}</div>
      <FlagDetail flag={flag} />
    </div>
  );
}

function Empty({ children }) {
  return <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{children}</p>;
}

const IMAGE_FILE = /\.(png|jpe?g|webp|gif)$/i;

// A picture is shown as a small thumbnail; clicking it opens it large in the preview panel beside the form.
function DocImage({ doc, label }) {
  const [url, setUrl] = useState(null);
  const preview = useDocPreview();

  useEffect(() => {
    let cancelled = false;
    signedDocUrl(doc.path).then(signed => !cancelled && setUrl(signed));
    return () => {
      cancelled = true;
    };
  }, [doc.path]);

  const show = () => (preview ? preview.show(doc) : openDoc(doc.path));

  return (
    <div className="doc-image">
      {url ? (
        <img className="doc-thumb" src={url} alt={doc.name} title="Click to enlarge" onClick={show} />
      ) : (
        <div className="doc-image-loading">Loading image…</div>
      )}
      <div className="doc-image-name">
        {doc.name}
        {label && <span> · {label}</span>}
      </div>
    </div>
  );
}

function DocLink({ doc, label, preview = true }) {
  const viewer = useDocPreview();
  if (preview && IMAGE_FILE.test(doc.name)) return <DocImage doc={doc} label={label} />;

  const active = viewer?.current?.path === doc.path;
  return (
    <div className={`doc-item${active ? " is-open" : ""}`}>
      <span className="doc-icon">📄</span>
      <span className="doc-name">
        <a
          href="#"
          onClick={event => {
            event.preventDefault();
            if (viewer) viewer.show(doc);
            else openDoc(doc.path);
          }}
        >
          {doc.name}
        </a>
      </span>
      {label && (
        <span className="doc-size" style={{ marginLeft: "auto" }}>
          {label}
        </span>
      )}
    </div>
  );
}

function Files({ app, field, label }) {
  const docs = app.docs.filter(doc => doc.field === field);
  return <Info label={label} full value={docs.length ? docs.map(doc => <DocLink key={doc.path} doc={doc} />) : ""} />;
}

function Entries({ title, items, children }) {
  return items.map((item, index) => (
    <div className="detail-entry" key={index}>
      <div className="detail-entry-title">
        {title} {index + 1}
      </div>
      <FlagScope.Provider value={{ key: `${title} ${index + 1}|`, label: `${title} ${index + 1} — ` }}>
        <Grid>{children(item)}</Grid>
      </FlagScope.Provider>
    </div>
  ));
}

export function Form1Tab({ app }) {
  const { f1 } = app.data;

  return (
    <>
      <Heading>Organisation</Heading>
      <Grid>
        <Info label="Application ID" value={app.ref} />
        <Files app={app} field="application-logo" label="Organisation Logo" />
        <Info label="Company / Organisation Name" value={app.org} />
        <Info label="Organisation Type" value={f1.organisation_type} />
      </Grid>

      <Heading>Location</Heading>
      <Grid>
        <Info label="Continent" value={f1.continent} />
        <Info label="Country" value={f1.country} />
        <Info label="Islamic School of Thought" value={f1.islamic_school} />
        <Info
          label="Europe-wide Recognition"
          value={f1.europeWideRecognition ? "Yes (US$ 3,000 additional fee)" : "No"}
        />
      </Grid>

      <Heading>Contact</Heading>
      <Grid>
        <Info label="Contact Person" value={app.contact} />
        <Info label="Phone Number" value={app.phone} />
        <Info
          label="Email"
          value={
            app.email && (
              <a href={`mailto:${app.email}`} style={{ color: "var(--green-mid)" }}>
                {app.email}
              </a>
            )
          }
        />
        <Info
          label="Website"
          value={
            app.website && (
              <a
                href={safeUrl(app.website)}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "var(--green-mid)" }}
              >
                {app.website}
              </a>
            )
          }
        />
      </Grid>
    </>
  );
}

// The certificates of the application, with the one that is valid now first. They open the same page the applicant sees.
const REISSUE_MESSAGE = {
  wrong_status: "The application is not in the stage this certificate belongs to.",
  not_allowed: "Only an administrator can issue certificates.",
  not_found: "The application could not be found.",
};

// The certificate that should exist for the stage the application is in, if there is one.
const expectedKind = status => (status === "approved" ? "full" : status === "onsite" || status === "onsite_pending" ? "provisional" : null);

function CertificatesSummary({ app, onChanged }) {
  const certificates = [...(app.certificates || [])].sort(
    (a, b) => Number(isCertificateValid(b.kind, app.status, b.expires_at)) - Number(isCertificateValid(a.kind, app.status, a.expires_at)),
  );
  const missingKind = expectedKind(app.status) && !certificates.some(certificate => certificate.kind === expectedKind(app.status)) ? expectedKind(app.status) : null;

  async function reissue(kind, existing) {
    const label = kind === "full" ? "full" : "provisional";
    const answer = await Swal.fire({
      icon: "question",
      title: existing ? `Re-issue the ${label} certificate?` : `Issue the ${label} certificate?`,
      html: existing
        ? `<div style="text-align:left;font-size:0.9rem">Certificate <b>${existing.number}</b> keeps its number. It gets <b>today's date</b> and the <b>current certificate signatory</b> (Signatories page). The version issued before is replaced.</div>`
        : `<div style="text-align:left;font-size:0.9rem">No ${label} certificate exists for this application. A new one is issued with the current certificate signatory.</div>`,
      showCancelButton: true,
      confirmButtonText: existing ? "Re-issue" : "Issue",
      confirmButtonColor: "#0b6b3a",
    });
    if (!answer.isConfirmed) return;
    const result = await reissueCertificate(app.id, kind);
    if (result === "ok") {
      await Swal.fire({ icon: "success", title: existing ? "Certificate re-issued" : "Certificate issued", timer: 1800, timerProgressBar: true, showConfirmButton: false });
      await onChanged?.();
    } else {
      await Swal.fire({ icon: "error", title: "Could not issue the certificate", text: REISSUE_MESSAGE[result] ?? "Something went wrong. Please try again." });
    }
  }

  if (!certificates.length && !missingKind) {
    return <Empty>No certificate has been issued yet. It is issued when the documents pass (provisional) or the application is approved (full).</Empty>;
  }

  const missing = missingKind ? (
    <div key="missing" className="detail-entry" style={{ borderLeft: "4px solid #d97706" }}>
      <div className="detail-entry-title">No {missingKind === "full" ? "full" : "provisional"} certificate was issued</div>
      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>The automatic issue did not happen for this stage. </span>
      <button className="topbar-btn primary" style={{ marginLeft: 6 }} onClick={() => reissue(missingKind, null)}>
        Issue certificate
      </button>
    </div>
  ) : null;

  return [missing, ...certificates.map(certificate => {
    const valid = isCertificateValid(certificate.kind, app.status, certificate.expires_at);
    const expired = isCertificateExpired(certificate.expires_at);
    return (
      <div key={certificate.id} className="detail-entry" style={{ opacity: valid ? 1 : 0.7 }}>
        <div className="detail-entry-title">
          {certificate.kind === "full" ? "📜 Full certificate" : "📄 Provisional certificate"} · {certificate.number}
          <span className={`stage-pill ${valid ? "stage-ok" : "stage-wait"}`} style={{ marginLeft: 8 }}>
            {valid ? "Valid now" : expired ? "Expired · hidden from the applicant" : "Not valid now · hidden from the applicant"}
          </span>
        </div>
        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
          Issued {new Date(certificate.issued_at).toLocaleDateString("en-GB", { timeZone: "Asia/Bangkok" })}
          {certificate.expires_at ? ` · ${expired ? "Expired" : "Valid until"} ${new Date(certificate.expires_at).toLocaleDateString("en-GB", { timeZone: "Asia/Bangkok" })}` : ""}
          {certificate.remark ? ` · ${certificate.remark}` : ""} ·{" "}
          <a href={`/certificate/${certificate.id}`} target="_blank" rel="noreferrer">
            View / print
          </a>
        </span>
        {isCertificateInStage(certificate.kind, app.status) && (
          <button className="topbar-btn ghost" style={{ marginLeft: 10 }} onClick={() => reissue(certificate.kind, certificate)}>
            🔁 {expired ? "Renew" : "Re-issue"}
          </button>
        )}
      </div>
    );
  })];
}

export function OverviewTab({ app, onChanged }) {
  return (
    <>
      <Heading>Certificate</Heading>
      <CertificatesSummary app={app} onChanged={onChanged} />

      <Heading>Payment</Heading>
      <Grid>
        <Info label="Status" value={app.payment.label} />
        <Info label="Amount" value={app.payment.amount} />
        <Info label="Paid on" value={app.payment.paidAt} />
      </Grid>
    </>
  );
}

export function RegistrationTab({ app }) {
  const { f2 } = app.data;

  return (
    <>
      <Heading>Registered Information</Heading>
      <Grid>
        <Info label="Registered Name" full value={f2.registered_name} />
        <Info label="Registered Authority" value={f2.registered_authority} />
        <Info label="Registration Number" value={f2.registration_number} />
        <Info label="Country of Registration" value={f2.country_of_registration} />
        <Info label="Date of Registration" value={f2.date_of_registration} />
        <Info
          label="Year of Involvement in Halal Certification"
          value={f2.year_of_involvement_in_halal_certification}
        />
        <Files app={app} field="registration-certificate" label="Business Registration Certificate" />
      </Grid>

      <Heading>Registration Address</Heading>
      <Grid>
        <Info label="House Number" value={f2.house_number} />
        <Info label="Village Number" value={f2.village_number} />
        <Info label="Street / Road" full value={f2.street_road} />
        <Info label="City" value={f2.city} />
        <Info label="State / Province" value={f2.state_province} />
        <Info label="Postal Code" value={f2.postal_code} />
        <Info label="Country" value={f2.country} />
      </Grid>
    </>
  );
}

export function AuditTab({ app }) {
  const { f3 } = app.data;
  const outsideCountry = f3.halal_certification_service_outside_country_yes
    ? "Yes"
    : f3.halal_certification_service_outside_country_no
      ? "No"
      : "";
  const companies = f3.company_name_certified_outside_country || [];
  const thailandAbattoirs = f3.company_details_exporting_to_Thailand || [];
  const stunningMethods = [
    ...(f3.stunning_methods || []).filter(method => method !== "Others"),
    f3.stunning_method_others,
  ];

  return (
    <>
      <Heading>Internal Audit Procedures</Heading>
      <Grid>
        <Info label="Frequency of Internal Audits" value={f3.audit_frequency} />
        <Info label="Internal Audit Team" value={f3.audit_team} />
        <Files app={app} field="audit-report" label="Internal Audit Reports" />
      </Grid>

      <Heading>Ownership and Affiliations</Heading>
      <Grid>
        <Info label="Ownership" full value={OWNERSHIP[f3.ownership_structure] ?? f3.ownership_structure} />
        <Info label="Affiliated with a non-Muslim organisation?" value={f3.affiliations} />
        {String(f3.affiliations).toLowerCase() === "yes" && (
          <Info label="Details of the affiliation" full value={f3.affiliation_details} />
        )}
      </Grid>

      <Heading>Halal Certification Activities</Heading>
      <Grid>
        <Info label="Certifies outside the country of registration?" full value={outsideCountry} />
      </Grid>
      <Entries title="Certified company" items={companies}>
        {company => (
          <>
            <Info label="Company Name" value={company.company_name} />
            <Info label="Scope of Certification" value={company.scope_of_certification} />
            {company.proof_field && <Files app={app} field={company.proof_field} label="Halal Certificate Proof" />}
          </>
        )}
      </Entries>

      <Grid>
        <Info label="Certifies abattoirs?" value={yesNo(f3.abattoirs)} />
        {/* The questions below only apply to an organisation that certifies abattoirs, so they are not shown (or counted as empty) otherwise. */}
        {String(f3.abattoirs).toLowerCase() === "yes" && (
          <>
            <Info label="Animal types" value={joined(f3.animal_types)} />
            <Info label="Stunning applied?" value={yesNo(f3.stunning)} />
            {String(f3.stunning).toLowerCase() === "yes" && <Info label="Stunning methods" value={joined(stunningMethods)} />}
            <Info label="Certifies abattoirs that export to Thailand?" full value={f3.abattoirs_for_Thailand} />
          </>
        )}
      </Grid>
      <Entries title="Abattoir exporting to Thailand" items={thailandAbattoirs}>
        {abattoir => (
          <>
            <Info label="Company Name" value={abattoir.company_name} />
            <Info label="Weight exported to Thailand per year" value={abattoir.weight_exported} />
            {abattoir.proof_field && <Files app={app} field={abattoir.proof_field} label="Halal Certificate Proof" />}
          </>
        )}
      </Entries>

      <Heading>Accreditations and Recognition</Heading>
      <Grid>
        <Files app={app} field="international-standards" label="International Standards Accreditation" />
        <Files app={app} field="other-country-recognition" label="Recognition from Other Countries" />
      </Grid>
    </>
  );
}

export function StandardsTab({ app }) {
  const { f4 } = app.data;
  const frequencyKey = AUDIT_FREQUENCY_KEYS.find(key => f4[key]);

  return (
    <>
      <Heading>Halal Regulation/Fatwa/Standards/Guidelines</Heading>
      <Grid>
        <Info
          label="Has standards or guidelines on halal certification?"
          full
          value={f4.halal_regulation_yes ? "Yes" : f4.halal_regulation_no ? "No" : ""}
        />
        <Files app={app} field="halal-regulation-file" label="Standards / Guidelines Documents" />
      </Grid>

      <Heading>Halal Certification Process and Management System</Heading>
      <Grid>
        <Files app={app} field="certification-process" label="Certification Process and Management System" />
        <Files app={app} field="fhcb-processes" label="FHCB Halal Processes" />
        <Files app={app} field="fhcb-terms-conditions" label="FHCB Terms & Conditions / Requirements" />
        <Info label="Types of halal certification schemes" full value={f4.halal_schemes} />
      </Grid>

      <Heading>Halal Management System</Heading>
      <Grid>
        <Files app={app} field="sop-approval" label="Standard Operating Procedure for Approval of Applications" />
        <Info
          label="Frequency of pre- and post-certification audits (high-risk establishments)"
          full
          value={frequencyKey && f4[frequencyKey]}
        />
        <Files app={app} field="logo-guidelines" label="Halal Certificate and Logo Guidelines" />
        <Files app={app} field="surveillance" label="Surveillance Procedures / Process" />
        <Files
          app={app}
          field="internal-audit-samples"
          label="Internal Audit Documents, Management Review Minutes and Corrective Action Reports"
        />
      </Grid>
    </>
  );
}

export function SupportingTab({ app }) {
  const { f5 } = app.data;

  return (
    <>
      <Heading>Supporting Documents</Heading>
      <Grid>
        <Files app={app} field="HalalApplicationFormClient" label="Halal Certification Application Form for Clients" />
        <Files app={app} field="officialCertificate" label="Official Halal Certificate" />
        <Files app={app} field="officialHalalLogo" label="Official Halal Logo" />
        <Files app={app} field="statutoryDeclaration" label="Statutory Declaration" />
        <Files app={app} field="certificateRegistration" label="Certificate Registration" />
        <Files app={app} field="proofBilling" label="Proof of Billing" />
        <Files app={app} field="otherDocuments" label="Organisation Chart, Statute or Constitution" />
        <Info label="Auditor appointed by a third-party company?" full value={yesNo(f5.auditor)} />
      </Grid>

      {/* Every file of this form is already listed above with its question; this is the same list in one place, folded away. */}
      <details className="fold">
        <summary>All files of this form ({app.docs.filter(doc => formOf(doc) === 5).length})</summary>
        {app.docs.filter(doc => formOf(doc) === 5).length ? (
          app.docs.filter(doc => formOf(doc) === 5).map(doc => <DocLink key={doc.path} doc={doc} label={fieldLabel(doc.field)} preview={false} />)
        ) : (
          <Empty>No documents uploaded.</Empty>
        )}
      </details>
    </>
  );
}

// The form a stored file belongs to: its storage path is "<user>/<application>/form5/<field>/…".
export const formOf = doc => Number(/\/form(\d)\//.exec(doc.path)?.[1]) || 0;

function Person({ app, sectionKey, person, index, startOpen }) {
  const field = name => `${sectionKey}.${person.uid ?? index}.${name}`;

  const files = app.docs.filter(doc => doc.field.startsWith(`${sectionKey}.${person.uid ?? index}.`)).length;

  return (
    // only the first person starts open; the others are folded (their name, position and file count stay visible) so the form is not a wall of fields
    <details className="detail-entry person-fold" open={startOpen}>
      <summary>
        <span className="detail-entry-title">
          Person {index + 1}
          {person.fullName ? ` · ${person.fullName}` : ""}
        </span>
        <span className="person-meta">
          {person.position ? `${person.position} · ` : ""}
          {files} file{files === 1 ? "" : "s"}
        </span>
      </summary>
      <FlagScope.Provider value={{ key: `${sectionKey}.${person.uid ?? index}|`, label: `${SECTION_TITLES[sectionKey] ?? sectionKey} ${index + 1} — ` }}>
        <Grid>
          <Files app={app} field={field("photo")} label="Photo" />
          <Info label="Full Name" value={person.fullName} />
          <Info label="Position in Organisation" value={person.position} />
          <Files app={app} field={field("appointmentLetter")} label="Appointment Letter" />
          <Files app={app} field={field("jobDescription")} label="Job Description" />
          <Info label="Educational Qualification" full value={person.educationQualification} />
          <Files app={app} field={field("educationCertificates")} label="Educational Certificates" />
          <Info label="Work Experience" full value={person.workExperience} />
          <Info label="International Standards Training History" full value={person.trainingHistory} />
          <Files app={app} field={field("trainingCertificates")} label="Training Certificates" />
          <Files app={app} field={field("tasCertificate")} label="TAS 8400-2025 Certificate" />
        </Grid>
      </FlagScope.Provider>
    </details>
  );
}

export function PersonnelTab({ app }) {
  const root = useRef(null);
  const firstFilled = PERSON_SECTIONS.find(([, key]) => (app.data.f6[key] || []).length)?.[1];
  const foldAll = open => root.current?.querySelectorAll("details.person-fold").forEach(item => (item.open = open));

  return (
    <div ref={root}>
      <div className="fold-tools">
        <button type="button" className="topbar-btn ghost" onClick={() => foldAll(true)}>
          Open all people
        </button>
        <button type="button" className="topbar-btn ghost" onClick={() => foldAll(false)}>
          Fold all
        </button>
      </div>
      {PERSON_SECTIONS.map(([title, key]) => {
        const people = app.data.f6[key] || [];
        return (
          <div key={key}>
            <Heading>
              {title} ({people.length})
            </Heading>
            {people.length ? (
              people.map((person, index) => (
                <Person key={person.uid ?? index} app={app} sectionKey={key} person={person} index={index} startOpen={key === firstFilled && index === 0} />
              ))
            ) : (
              <Empty>Not provided.</Empty>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ScopeTab({ app }) {
  const { f6 } = app.data;
  const asked = applicationScopes(app.data.f1, f6);
  const scopes = [...asked.scopes.filter(scope => scope !== "Others"), asked.otherScope];

  return (
    <>
      <Heading>Scope of Halal Certification Activities</Heading>
      <Grid>
        <Info label="Selected Scope" full value={joined(scopes)} />
        <Files app={app} field="signature" label="Signature of the Authorised Representative" />
      </Grid>

      <Heading>Declared Personnel</Heading>
      <Grid>
        {PERSON_SECTIONS.map(([title, key]) => (
          <Info key={key} label={title} value={String((f6[key] || []).length)} />
        ))}
      </Grid>
    </>
  );
}
