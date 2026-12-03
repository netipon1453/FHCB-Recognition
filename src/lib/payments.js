// หน้าที่ของไฟล์นี้ ถามผู้ให้บริการชำระเงินถึงผลของรายการที่ค้างอยู่ และอ่านรายการค้างให้ผู้ดูแล
// A payment normally gets its result from the provider's webhook. When that never arrives the application stays locked, so the
// applicant or an administrator can ask the server to look the charge up (create-charge, action "check").
import { FUNCTIONS_URL, supabase } from "./supabase";

export const PAYMENT_CHECK_MESSAGE = {
  successful: "The payment was received. The application is submitted.",
  failed: "The payment did not go through. The application can be paid again.",
  released: "The unfinished payment was released. The application can be paid again.",
  none: "There is no payment waiting for this application.",
  waiting: "The payment is still waiting for confirmation from the bank.",
  unavailable: "Checking a payment is not available yet: the create-charge function on the server has to be updated.",
};

// Resolves to { state, authorizeUri? } with a state named above, or throws with a message to show.
export async function checkPayment(applicationId) {
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`${FUNCTIONS_URL}/create-charge`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify({ action: "check", applicationId }),
  });
  const result = await response.json().catch(() => ({}));
  // A server that does not know the action yet asks for a card token.
  if (response.status === 400 && result.error === "token and applicationId are required") return { state: "unavailable" };
  if (!response.ok) throw new Error(result.error || "The payment could not be checked. Please try again.");
  return result;
}

export async function fetchPendingPayments() {
  const { data, error } = await supabase
    .from("payments")
    .select("id, application_id, created_at, charge_id, fhcb_applications(application_code, form1)")
    .eq("status", "pending")
    .order("created_at");
  if (error) {
    console.error(error);
    return null;
  }
  return data;
}
