// หน้าที่ของไฟล์นี้ รับเหตุการณ์การชำระเงินและปรับข้อมูลใบสมัครตามผลที่ตรวจสอบแล้ว
import { createClient } from "npm:@supabase/supabase-js@2";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async req => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let event: { key?: string; data?: { id?: string } };
  try {
    event = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  if (event.key !== "charge.complete") return new Response("ignored", { status: 200 });

  const chargeId = event.data?.id;
  if (typeof chargeId !== "string" || !/^chrg_[A-Za-z0-9_]+$/.test(chargeId)) {
    return new Response("Bad charge id", { status: 400 });
  }

  const omiseKey = Deno.env.get("OMISE_SECRET_KEY");
  if (!omiseKey) {
    console.error("OMISE_SECRET_KEY is not set");
    return new Response("Not configured", { status: 500 });
  }

  const omiseResponse = await fetch("https://api.omise.co/charges/" + chargeId, {
    headers: { Authorization: "Basic " + btoa(omiseKey + ":") },
  });
  const charge = await omiseResponse.json();

  if (!omiseResponse.ok || charge.object !== "charge") {
    console.error("Could not verify charge", chargeId, charge.code, charge.message);
    return new Response("not verified", { status: 200 });
  }

  const applicationId = charge.metadata?.application_id;
  if (typeof applicationId !== "string" || !UUID.test(applicationId)) {
    console.error("Charge has no application_id", chargeId);
    return new Response("no application", { status: 200 });
  }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: application } = await admin
    .from("fhcb_applications")
    .select("id, status")
    .eq("id", applicationId)
    .maybeSingle();
  if (!application) {
    console.error("Application not found for charge", chargeId, applicationId);
    return new Response("no application", { status: 200 });
  }

  const record = {
    charge_id: charge.id,
    amount_satang: charge.amount,
    currency: charge.currency,
    ...(typeof charge.card?.name === "string" && charge.card.name.trim() ? { cardholder_name: charge.card.name.trim() } : {}),
    method: "card",
    status: charge.status,
    updated_at: new Date().toISOString(),
  };
  let { data: updated, error: paymentError } = await admin
    .from("payments")
    .update(record)
    .eq("charge_id", charge.id)
    .select("id");
  if (!paymentError && !updated?.length) {
    ({ data: updated, error: paymentError } = await admin
      .from("payments")
      .update(record)
      .eq("application_id", application.id)
      .is("charge_id", null)
      .eq("status", "pending")
      .select("id"));
  }
  if (!paymentError && !updated?.length) {
    ({ error: paymentError } = await admin.from("payments").insert({ application_id: application.id, ...record }));
  }
  if (paymentError) {
    console.error("Could not save payment", chargeId, paymentError.message);
    return new Response("db error", { status: 500 });
  }

  if (charge.status === "successful") {
    const { error: applicationError } = await admin
      .from("fhcb_applications")
      .update({ status: "submitted" })
      .eq("id", application.id)
      .eq("status", "draft");
    if (applicationError) {
      console.error("Could not submit application", application.id, applicationError.message);
      return new Response("db error", { status: 500 });
    }
  }

  return new Response("ok", { status: 200 });
});
