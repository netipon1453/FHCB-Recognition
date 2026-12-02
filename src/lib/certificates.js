// หน้าที่ของไฟล์นี้ ประสานการอ่านและออกใบรับรองตามข้อมูลใบสมัคร
import { supabase } from "./supabase";

// Certificates are issued by the database when an application becomes "onsite pending" (provisional) or "approved" (full).
// Both calls stay quiet when the table is missing so the dashboards keep working before the migration has been run.

// A certificate only counts while the application is in the state it was issued for:
//   full         the application is approved
//   provisional  the application is waiting for its on-site assessment
// A rejected, reopened or failed application does not hold a valid certificate, even though the record is kept.
// Both the database names (onsite_pending) and the admin names (onsite) are accepted.
const VALID_STATUS = {
  full: ["approved"],
  provisional: ["onsite_pending", "onsite"],
};

// A certificate whose expiry date has passed is no longer valid (provisional certificates have no expiry date).
export const isCertificateExpired = expiresAt => Boolean(expiresAt) && new Date(expiresAt) <= new Date();

// Valid only in the stage it was issued for, and only until its expiry date.
export const isCertificateValid = (kind, applicationStatus, expiresAt) =>
  (VALID_STATUS[kind] ?? []).includes(applicationStatus) && !isCertificateExpired(expiresAt);

// The stage fits the certificate (ignoring the expiry date): used to offer "Re-issue" for an expired certificate too.
export const isCertificateInStage = (kind, applicationStatus) => (VALID_STATUS[kind] ?? []).includes(applicationStatus);

// Issues the certificate again by hand (see reissue_certificate() in supabase-schema.sql). Returns "ok" or the reason it failed.
export async function reissueCertificate(applicationId, kind) {
  const { data, error } = await supabase.rpc("reissue_certificate", { p_application_id: applicationId, p_kind: kind });
  if (error) {
    console.error(error);
    return "error";
  }
  return data;
}

export async function fetchMyCertificates() {
  const { data, error } = await supabase
    .from("application_certificates")
    .select("id, application_id, kind, number, issued_at, expires_at")
    .order("issued_at", { ascending: true });
  if (error) {
    console.warn("Certificates unavailable:", error.message);
    return [];
  }
  return data;
}

export async function fetchCertificate(id) {
  const { data, error } = await supabase
    .from("application_certificates")
    .select("id, kind, number, remark, issued_at, expires_at, signature, snapshot, fhcb_applications(application_code, status, form1, form2, form6)")
    .eq("id", id)
    .maybeSingle();
  if (error) console.error(error);
  return data ?? null;
}

// The certificate to show for an application: the full one once it exists, otherwise the provisional one, and only while it is valid.
export function currentCertificate(certificates, applicationId, applicationStatus) {
  const own = certificates.filter(
    certificate => certificate.application_id === applicationId && isCertificateValid(certificate.kind, applicationStatus, certificate.expires_at),
  );
  return own.find(certificate => certificate.kind === "full") ?? own.find(certificate => certificate.kind === "provisional") ?? null;
}
