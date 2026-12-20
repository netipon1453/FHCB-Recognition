// หน้าที่ของไฟล์นี้ ประมวลผลงานส่งอีเมลแจ้งเตือนจากระบบและบันทึกผลของการส่ง
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

// Sends one row of email_outbox. Called by a Supabase Database Webhook on INSERT into public.email_outbox
// A call can only ask to send one row of the outbox by its id: the recipient and the text are read from the database, never from
// the call, and a row is sent once.
// Deliver through an SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS),
// or through the Resend HTTPS API when SMTP_HOST is not set (RESEND_API_KEY).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const MAX_ATTEMPTS = 5;

Deno.serve(async req => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const apiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("EMAIL_FROM");
  // Optional: where a reply goes instead of the sender, for example a no-reply address.
  const replyTo = (Deno.env.get("EMAIL_REPLY_TO") ?? "").trim();
  const site = (Deno.env.get("APP_URL") ?? "").replace(/\/$/, "");
  const smtpHost = Deno.env.get("SMTP_HOST") ?? "";
  const smtpPort = Number(Deno.env.get("SMTP_PORT") ?? 465);
  // port 465 starts encrypted at once; port 587 (and others) start plain and upgrade with STARTTLS. SMTP_SECURE=true|false overrides.
  const smtpSecure = (Deno.env.get("SMTP_SECURE") ?? String(smtpPort === 465)).toLowerCase() === "true";
  const smtpUser = Deno.env.get("SMTP_USER") ?? "";
  const smtpPass = Deno.env.get("SMTP_PASS") ?? "";
  const viaSmtp = smtpHost !== "";
  if ((viaSmtp ? !smtpUser || !smtpPass : !apiKey) || !from || !/^https?:\/\/[^/]+/.test(site)) {
    return new Response("Email is not configured", { status: 500 });
  }

  let payload: { record?: { id?: string } };
  try {
    payload = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const settings: Settings = {
    apiKey, from, replyTo, site,
    smtp: viaSmtp ? { host: smtpHost, port: smtpPort, secure: smtpSecure, user: smtpUser, pass: smtpPass } : null,
  };
  const id = payload?.record?.id;
  if (typeof id !== "string" || !UUID.test(id)) return new Response("Invalid record ID", { status: 400 });

  const { data: row, error } = await admin.from("email_outbox").select("*").eq("id", id).maybeSingle();
  if (error) return new Response("Could not read email outbox", { status: 500 });
  if (!row) return new Response("Not found", { status: 404 });
  if (row.sent_at) return new Response("Already sent");
  if (row.attempts > 0) return new Response("Already queued", { status: 202 });
  return deliver(admin, row, settings);
});

type EmailRow = {
  id: string; kind: string; application_id: string | null; to_email: string; subject: string; body: string; link_path: string | null; attempts: number;
};

// How each kind of message looks: the small label above the title, the colour of the label and of the button, and the words on the button.
const LOOKS: Record<string, { label: string; color: string; soft: string; button: string }> = {
  receipt: { label: "Payment received", color: "#0d6b3f", soft: "#e6f4ec", button: "View your receipt" },
  report_sent: { label: "New report", color: "#b45309", soft: "#fff4e0", button: "Open the report" },
  status_onsite_pending: { label: "On-site assessment", color: "#1d4ed8", soft: "#e8efff", button: "Open your dashboard" },
  status_onsite_failed: { label: "Action required", color: "#b42318", soft: "#fdeceb", button: "Open your dashboard" },
  status_approved: { label: "Approved", color: "#067647", soft: "#e3f5ea", button: "View your certificate" },
  status_rejected: { label: "Decision", color: "#b42318", soft: "#fdeceb", button: "Open your dashboard" },
  admin_new: { label: "New application", color: "#4338ca", soft: "#ecebfd", button: "Open the application" },
  admin_corrected: { label: "Corrections received", color: "#4338ca", soft: "#ecebfd", button: "Open the application" },
};
const DEFAULT_LOOK = { label: "Notification", color: "#0d4a2e", soft: "#e6f4ec", button: "Open in the system" };
// What a message may say beyond the subject and the text of the outbox row (used by the receipt).
type Design = {
  subject?: string; title?: string; greeting?: string; intro?: string;
  rows?: [string, string][]; stepsTitle?: string; steps?: string[];
  items?: { title: string; text: string }[]; itemsTitle?: string; button?: string; link?: string;
};

function renderEmail(row: EmailRow, link: string | null, application: { code: string; name: string; contact: string } | null, design: Design = {}) {
  const look = LOOKS[row.kind] ?? DEFAULT_LOOK;
  const e = escapeHtml;
  const rows: [string, string][] = design.rows ?? (application
    ? [["Application", application.code], ...(application.name ? [["Organisation", application.name] as [string, string]] : [])]
    : []);
  const details = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;background:#f7f9f8;border:1px solid #e3e8e5;border-radius:10px">` +
      rows.map(([label, value], index) =>
        `<tr><td style="padding:${index === 0 ? "14px" : "0"} 18px ${index === rows.length - 1 ? "14px" : "10px"};font-size:13px;color:#5b6660;width:38%;vertical-align:top">${e(label)}</td>` +
        `<td style="padding:${index === 0 ? "14px" : "0"} 18px ${index === rows.length - 1 ? "14px" : "10px"};font-size:14px;${index === 0 ? "font-weight:600;" : ""}color:#1a1a1a">${e(value)}</td></tr>`).join("") +
      `</table>`
    : "";
  const steps = design.steps?.length
    ? `<div style="margin:24px 0 0;font-size:13px;font-weight:700;letter-spacing:.4px;color:#10261b">${e((design.stepsTitle ?? "What happens next").toUpperCase())}</div>` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px">` +
      design.steps.map((step, index) =>
        `<tr><td style="width:30px;vertical-align:top;padding:0 0 12px"><div style="width:22px;height:22px;border-radius:50%;background:${look.soft};color:${look.color};font-size:12px;font-weight:700;text-align:center;line-height:22px">${index + 1}</div></td>` +
        `<td style="padding:1px 0 12px;font-size:14px;line-height:1.55;color:#333d37">${e(step)}</td></tr>`).join("") +
      `</table>`
    : "";
  const itemsHtml = design.items?.length
    ? `<div style="margin:26px 0 0;font-size:13px;font-weight:700;letter-spacing:.4px;color:#10261b">${e((design.itemsTitle ?? "Details").toUpperCase())}</div>` +
      design.items.map(item =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border:1px solid #e3e8e5;border-left:4px solid ${look.color};border-radius:8px;background:#fbfcfb"><tr><td style="padding:12px 14px">` +
        `<div style="font-size:14px;font-weight:700;line-height:1.4;color:#1a1a1a">${e(item.title)}</div>` +
        (item.text ? `<div style="margin-top:4px;font-size:14px;line-height:1.55;color:#333d37">${e(item.text)}</div>` : "") +
        `</td></tr></table>`).join("")
    : "";
  const button = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr><td style="background:${look.color};border-radius:8px">` +
      `<a href="${e(link)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${e(design.button ?? look.button)} &rarr;</a></td></tr></table>` +
      `<p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#6b7570">If the button does not work, copy this address into your browser:<br>` +
      `<a href="${e(link)}" style="color:${look.color};word-break:break-all">${e(link)}</a></p>`
    : "";
  const title = design.title ?? row.subject;
  const intro = design.intro ?? row.body;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#eef2ef">` +
    `<div style="display:none;max-height:0;overflow:hidden;color:#eef2ef">${e(intro).slice(0, 110)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2ef"><tr><td align="center" style="padding:28px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dfe6e2;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">` +
    `<tr><td style="background:#ffffff;padding:24px 28px 18px">` +
    `<div style="font-size:12px;letter-spacing:1.8px;color:#0d4a2e;font-weight:700">THE CENTRAL ISLAMIC COUNCIL OF THAILAND</div>` +
    `<div style="margin-top:5px;font-size:15px;font-weight:600;color:#5b6660">Foreign Halal Certification Body Recognition System</div>` +
    `</td></tr>` +
    `<tr><td style="height:5px;background:${look.color};font-size:0;line-height:0">&nbsp;</td></tr>` +
    `<tr><td style="padding:30px 28px 28px">` +
    `<span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${look.soft};color:${look.color};font-size:12px;font-weight:700;letter-spacing:.4px">${e(look.label.toUpperCase())}</span>` +
    `<h1 style="margin:14px 0 12px;font-size:23px;line-height:1.3;color:#10261b">${e(title)}</h1>` +
    (design.greeting ? `<p style="margin:0 0 10px;font-size:15px;line-height:1.65;color:#333d37">${e(design.greeting)}</p>` : "") +
    `<p style="margin:0;font-size:15px;line-height:1.65;color:#333d37">${e(intro)}</p>` +
    details + itemsHtml + steps + button +
    `</td></tr>` +
    `<tr><td style="padding:18px 28px;background:#f7f9f8;border-top:1px solid #e3e8e5;font-size:12px;line-height:1.6;color:#6b7570">` +
    `The Central Islamic Council of Thailand (CICOT) &middot; Foreign Halal Certification Body Recognition System<br>` +
    `This is an automatic message. Please do not reply to this email.</td></tr>` +
    `</table></td></tr></table></body></html>`;
}

// The words of the receipt message: what was paid, when, and what happens next. It is built here from the payment itself.
function receiptDesign(application: { code: string; name: string; contact: string } | null, payment: { amount_satang: number; currency: string; created_at: string } | null): Design {
  const rows: [string, string][] = [];
  if (application) rows.push(["Application", application.code]);
  if (application?.name) rows.push(["Organisation", application.name]);
  if (payment) {
    const code = String(payment.currency ?? "").toUpperCase();
    const amount = (payment.amount_satang / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    rows.push(["Amount paid", code === "USD" ? `US$ ${amount}` : `${amount} ${code}`]);
    rows.push(["Date of payment", new Date(payment.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" })]);
    rows.push(["Payment method", "Credit card"]);
  }
  return {
    subject: "Thank you: we have received your payment",
    title: "Thank you, we have received your payment",
    greeting: application?.contact ? `Dear ${application.contact},` : "Dear applicant,",
    intro: "We have received the application fee for the recognition of your organisation as a Foreign Halal Certification Body. " +
      "Your application is now with the Halal Affairs Department of the Central Islamic Council of Thailand.",
    rows,
    stepsTitle: "What happens next",
    steps: [
      "The council reviews your documents and the answers in your six application forms.",
      "If something has to be corrected or added, we send you a report by email and you answer it from your dashboard.",
      "When the documents pass, your application moves on to the on-site assessment.",
    ],
  };
}

// The words of every other message: a title, a short explanation, the application it is about and what happens next.
function statusDesign(kind: string, application: { code: string; name: string; contact: string } | null): Design | null {
  const rows: [string, string][] = [];
  if (application) rows.push(["Application", application.code]);
  if (application?.name) rows.push(["Organisation", application.name]);
  const hello = application?.contact ? `Dear ${application.contact},` : "Dear applicant,";
  const base = { rows, stepsTitle: "What to do next" };
  switch (kind) {
    case "report_sent":
      return { ...base, subject: undefined, title: "A new report is waiting for you", greeting: hello,
        intro: "The council has reviewed your application and sent you a report. It lists what has to be corrected or added.",
        steps: ["Open the report and read each point.", "Correct or add what is listed, from your dashboard.", "Send the application again. The council then reviews it again."] };
    case "status_onsite_pending":
      return { ...base, stepsTitle: "What happens next", title: "Your documents have passed", greeting: hello,
        intro: "The council has checked the documents and the six application forms, and they have passed. Your application now moves on to the on-site assessment.",
        steps: ["The council arranges the on-site assessment with you.", "Prepare the people, records and premises described in your application.", "Follow the progress and any date from your dashboard."] };
    case "status_onsite_failed":
      return { ...base, title: "Follow-up needed after the on-site assessment", greeting: hello,
        intro: "The on-site assessment of your application found points that need follow-up before the council can go further.",
        steps: ["Open your dashboard and read the points that were found.", "Take the actions that are asked of you.", "Contact the council if you have a question about them."] };
    case "status_approved":
      return { ...base, stepsTitle: "What happens next", title: "Congratulations, your application is approved", greeting: hello,
        intro: "The Central Islamic Council of Thailand has approved the recognition of your organisation as a Foreign Halal Certification Body.",
        steps: ["Open your dashboard and view your certificate.", "Keep the certificate and your application reference for your records."] };
    case "status_rejected":
      return { ...base, stepsTitle: "What you can do", title: "A decision has been made on your application", greeting: hello,
        intro: "The council has made its decision on your application. It was not approved. The reasons are shown on your dashboard.",
        steps: ["Open your dashboard and read the decision.", "Contact the council if you have a question about it."] };
    case "admin_new":
      return { ...base, stepsTitle: "To do", title: "A new application is ready for review", greeting: "Dear administrator,",
        intro: "A new application has been submitted and the fee has been paid. The summary below is what the applicant entered. The application is waiting for the council's review.",
        steps: ["Open the application and mark each of the six forms OK or Needs fix.", "Run the AI check if you want a first look at the documents.", "Return it for correction, pass the documents or decide."] };
    case "admin_corrected":
      return { ...base, stepsTitle: "To do", title: "Corrections received", greeting: "Dear administrator,",
        intro: "The applicant has corrected the application after the council's report and sent it back for review.",
        steps: ["Open the application and check the forms that were corrected.", "Return it for correction again, pass the documents or decide."] };
    default:
      return null;
  }
}

// The facts of the event itself, read from the database: what has to be corrected, why a decision was made, the certificate, who applied.
async function enrich(admin: ReturnType<typeof createClient>, row: EmailRow, design: Design, site: string): Promise<Design> {
  const appId = row.application_id;
  if (!appId) return design;
  const clip = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const next: Design = { ...design };
  try {
    if (row.kind === "report_sent") {
      const reportId = row.link_path?.split("/").pop() ?? "";
      const [report, app] = await Promise.all([
        admin.from("application_reports").select("summary, items").eq("id", reportId).maybeSingle(),
        admin.from("fhcb_applications").select("status").eq("id", appId).maybeSingle(),
      ]);
      const list = Array.isArray(report.data?.items) ? report.data.items : [];
      next.items = list.slice(0, 8).map((item: Record<string, unknown>) => ({
        title: clip(item.label ?? item.title ?? "Point to review", 160),
        text: clip(item.text ?? item.reason ?? "", 400),
      }));
      if (list.length > 8) next.items.push({ title: `And ${list.length - 8} more`, text: "Open the report to see every point." });
      next.itemsTitle = "What has to be corrected";
      const summary = clip(report.data?.summary, 600);
      if (summary) next.intro = summary;
      if (app.data?.status === "needs_correction") {
        next.link = `${site}/correct/${appId}`;
        next.button = "Correct your application";
      }
    } else if (row.kind === "status_rejected") {
      const note = await admin.from("fhcb_applications").select("review_note").eq("id", appId).maybeSingle();
      const reason = clip(note.data?.review_note, 600);
      if (reason) { next.items = [{ title: "Reason given by the council", text: reason }]; next.itemsTitle = "Decision"; }
    } else if (row.kind === "status_onsite_failed") {
      const visit = await admin.from("onsite_appointments").select("result_note, admin_note").eq("application_id", appId)
        .order("round", { ascending: false }).limit(1).maybeSingle();
      const reason = clip(visit.data?.result_note || visit.data?.admin_note, 600);
      if (reason) { next.items = [{ title: "Result of the assessment", text: reason }]; next.itemsTitle = "Why follow-up is needed"; }
    } else if (row.kind === "status_approved") {
      const found = await admin.from("application_certificates").select("id, number, kind").eq("application_id", appId)
        .order("issued_at", { ascending: false }).limit(1).maybeSingle();
      if (found.data) {
        next.rows = [...(next.rows ?? []), ["Certificate number", String(found.data.number)], ["Certificate type", found.data.kind === "full" ? "Full" : "Provisional"]];
        next.link = `${site}/certificate/${found.data.id}`;
        next.button = "View your certificate";
      }
    } else if (row.kind === "admin_new" || row.kind === "admin_corrected") {
      const corrected = row.kind === "admin_corrected";
      const [app, paid, asked] = await Promise.all([
        admin.from("fhcb_applications").select("application_code, form1, form2, form3, form4, form5, form6").eq("id", appId).maybeSingle(),
        admin.from("payments").select("amount_satang, currency").eq("application_id", appId).eq("status", "successful")
          .order("created_at", { ascending: false }).limit(1).maybeSingle(),
        corrected
          ? admin.from("application_reports").select("summary, items").eq("application_id", appId).eq("status", "sent")
            .order("sent_at", { ascending: false }).limit(1).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      // deno-lint-ignore no-explicit-any
      const forms = (app.data ?? {}) as Record<string, any>;
      const form1 = (forms.form1 ?? {}) as Record<string, unknown>;
      const picked = Array.isArray(forms.form6?.scopeOfActivities) && forms.form6.scopeOfActivities.length ? forms.form6.scopeOfActivities : form1.europeScopes;
      const scopes = Array.isArray(picked) ? picked.join(", ") : "";
      const files = [1, 2, 3, 4, 5, 6].reduce((sum, n) => sum + (Array.isArray(forms[`form${n}`]?.uploads) ? forms[`form${n}`].uploads.length : 0), 0);
      const extra: [string, string][] = [];
      if (form1.organisation_type) extra.push(["Type", clip(form1.organisation_type, 80)]);
      if (form1.country) extra.push(["Country", clip(form1.country, 80)]);
      if (form1.islamic_school) extra.push(["School", clip(form1.islamic_school, 80)]);
      if (scopes) extra.push(["Scope of activities", clip(scopes, 160)]);
      if (form1.contact_person) extra.push(["Contact person", clip(form1.contact_person, 80)]);
      if (form1.email) extra.push(["Contact email", clip(form1.email, 120)]);
      if (form1.website) extra.push(["Website", clip(form1.website, 120)]);
      if (files) extra.push(["Documents uploaded", String(files)]);
      if (paid.data) extra.push(["Fee paid", `${String(paid.data.currency ?? "").toUpperCase()} ${(Number(paid.data.amount_satang) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`]);
      next.rows = [...(next.rows ?? []), ...extra];
      const label = [clip(form1.company_name, 80), forms.application_code].filter(Boolean).join(" · ");
      next.subject = `${corrected ? "Corrections received" : "New application"}: ${label}`;
      if (corrected) {
        const list = Array.isArray(asked.data?.items) ? asked.data.items : [];
        next.items = list.slice(0, 8).map((item: Record<string, unknown>) => ({
          title: clip(item.label ?? item.title ?? "Point to review", 160),
          text: clip(item.text ?? item.reason ?? "", 300),
        }));
        next.itemsTitle = "What the council asked the applicant to correct";
      }
    }
  } catch { /* the email is still sent with the standard words */ }
  return next;
}

type Settings = {
  apiKey: string; from: string; replyTo: string; site: string;
  smtp: { host: string; port: number; secure: boolean; user: string; pass: string } | null;
};

async function deliver(
  admin: ReturnType<typeof createClient>,
  row: EmailRow,
  { apiKey, from, replyTo, site, smtp }: Settings,
) {
  const { id } = row;
  const attempts = row.attempts + 1;
  const { data: claim, error: claimError } = await admin.from("email_outbox")
    .update({ attempts, next_attempt_at: new Date(Date.now() + 120000).toISOString() })
    .eq("id", id).eq("attempts", row.attempts).is("sent_at", null).select("id").maybeSingle();
  if (claimError) return new Response("Could not claim email", { status: 500 });
  if (!claim) return new Response("Already claimed", { status: 409 });

  const plainLink = row.link_path ? site + row.link_path : null;
  let application: { code: string; name: string; contact: string } | null = null;
  let payment: { amount_satang: number; currency: string; created_at: string } | null = null;
  if (row.application_id) {
    try {
      const { data } = await admin.from("fhcb_applications").select("application_code, form1").eq("id", row.application_id).maybeSingle();
      if (data?.application_code) {
        application = {
          code: data.application_code,
          name: String(data.form1?.company_name ?? "").slice(0, 120),
          contact: String(data.form1?.contact_person ?? "").slice(0, 80),
        };
      }
      if (row.kind === "receipt") {
        const found = await admin.from("payments").select("amount_satang, currency, created_at").eq("application_id", row.application_id)
          .eq("status", "successful").order("created_at", { ascending: false }).limit(1).maybeSingle();
        payment = found.data ?? null;
      }
    } catch { /* the email is still sent without the details */ }
  }
  const base: Design = row.kind === "receipt" ? receiptDesign(application, payment) : (statusDesign(row.kind, application) ?? {});
  const design = await enrich(admin, row, base, site);
  const subject = design.subject ?? row.subject;
  const link = design.link ?? plainLink;
  const html = renderEmail(row, link, application, design);
  const lines = [subject, "", design.greeting ?? "", design.intro ?? row.body];
  if (design.rows?.length) lines.push("", ...design.rows.map(([label, value]) => `${label}: ${value}`));
  else if (application) lines.push("", `Application: ${application.code}`, ...(application.name ? [`Organisation: ${application.name}`] : []));
  if (design.items?.length) lines.push("", `${design.itemsTitle ?? "Details"}:`, ...design.items.map(item => `- ${item.title}${item.text ? `: ${item.text}` : ""}`));
  if (design.steps?.length) lines.push("", `${design.stepsTitle ?? "What happens next"}:`, ...design.steps.map((step, index) => `${index + 1}. ${step}`));
  if (link) lines.push("", link);
  lines.push("", "-- The Central Islamic Council of Thailand (CICOT). This is an automatic message.");
  const text = lines.filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n");

  let retryable = true;
  try {
    if (smtp) {
      const transport = nodemailer.createTransport({
        host: smtp.host, port: smtp.port, secure: smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      });
      try {
        await transport.sendMail({
          from, to: row.to_email, subject, text, html, ...(replyTo ? { replyTo } : {}),
          // tells mail programs that a machine sent this, so that out-of-office answers are not sent back
          headers: { "Auto-Submitted": "auto-generated" },
        });
      } catch (failure) {
        // 4xx answers of the server are temporary (try again later); 5xx answers (wrong password, refused address) are not
        const code = Number((failure as { responseCode?: number })?.responseCode ?? 0);
        retryable = !(code >= 500 && code < 600);
        throw new Error(`SMTP: ${String((failure as Error)?.message ?? failure).slice(0, 300)}`);
      } finally {
        transport.close();
      }
    } else {
    const delivery = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `fhcb-outbox/${id}`,
      },
      body: JSON.stringify({ from, to: [row.to_email], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}), headers: { "Auto-Submitted": "auto-generated" } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!delivery.ok) {
      retryable = delivery.status === 429 || delivery.status === 408 || delivery.status === 409 || delivery.status >= 500;
      await delivery.body?.cancel();
      throw new Error(`Resend returned HTTP ${delivery.status}`);
    }
    await delivery.body?.cancel();
    }
  } catch (failure) {
    const detail = String((failure as Error)?.message ?? failure).slice(0, 500);
    const nextAttempt = retryable && attempts < MAX_ATTEMPTS
      ? new Date(Date.now() + 60000 * 2 ** (attempts - 1)).toISOString()
      : null;
    await admin.from("email_outbox").update({ error: detail, next_attempt_at: nextAttempt })
      .eq("id", id).eq("attempts", attempts).is("sent_at", null);
    console.error("Email failed", id, detail);
    return new Response("Send failed", { status: 502 });
  }
  const { error: updateError } = await admin.from("email_outbox")
    .update({ sent_at: new Date().toISOString(), error: null, next_attempt_at: null }).eq("id", id).is("sent_at", null);
  if (updateError) {
    console.error("Could not mark email as sent", id, updateError.code);
    return new Response("Could not update email outbox", { status: 500 });
  }
  return new Response("sent", { status: 200 });
}
