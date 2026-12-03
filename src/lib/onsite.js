// หน้าที่ของไฟล์นี้ อ่านและบันทึกข้อมูลการประเมิน ณ สถานที่
import { fetchDefaultSignature, signatureSnapshot } from "./signatures";
import { supabase } from "./supabase";

// On-site assessment appointments (see supabase-schema.sql). Every call stays quiet when the table is missing, so the
// dashboards keep working before the migration has been run.

const BASE_COLUMNS =
  "id, application_id, round, status, options, option_ends, scheduled_at, scheduled_end_date, duration_hours, location, admin_note, applicant_note, result, result_note, created_at, updated_at, responded_at, completed_at";

// The assessment criteria and reference documents an administrator can tick for an appointment (printed in the letter).
export const CRITERIA = [
  { key: "tas", label: "Thai Agricultural Standard: Halal Food (TAS 8400-2025)" },
  { key: "oic", label: "OIC/SMIIC 2:2019" },
  {
    key: "docs",
    label:
      "HCB Internal and External Documents Related to the Assessment Criteria (Management System Manual, Procedures, Instructions, local and international products Standards, specification, schemes, any other related documents)",
  },
];
export const DEFAULT_CRITERIA = CRITERIA.map(item => item.key);

// The type of assessment an administrator ticks for an appointment (printed in the letter).
export const ASSESSMENT_TYPES = [
  { key: "pre", label: "Pre-Assessment" },
  { key: "accreditation", label: "Accreditation Assessment" },
  { key: "periodic", label: "Periodic Visit" },
  { key: "re", label: "Re-Assessment" },
  { key: "special", label: "Special/Follow-Up" },
  { key: "extension", label: "Extension of Scope" },
  { key: "unannounced", label: "Unannounced" },
];
export const DEFAULT_ASSESSMENT_TYPES = ["accreditation"];

// The signature and criteria columns come from supabase-schema.sql. Before that is run, everything keeps working without them.
const OPTIONAL_COLUMNS = ["sent_at", "assessor_names", "assessment_types", "criteria", "signature"];
const COLUMNS = `${BASE_COLUMNS}, signature, criteria, assessment_types, assessor_names, sent_at`;
const missingOptional = error => OPTIONAL_COLUMNS.filter(column => new RegExp(column, "i").test(error?.message || ""));

async function selectAppointments(build) {
  let result = await build(COLUMNS);
  const gone = [];
  while (result.error && gone.length < OPTIONAL_COLUMNS.length) {
    const found = missingOptional(result.error).filter(column => !gone.includes(column));
    if (!found.length) break;
    gone.push(...found);
    result = await build([BASE_COLUMNS, ...OPTIONAL_COLUMNS.filter(column => !gone.includes(column))].join(", "));
  }
  return result;
}

// Runs an insert or update; if the database does not have one of the optional columns yet, tries again without it.
async function writeWithFallback(write, values) {
  const current = { ...values };
  let result = await write(current);
  for (let attempt = 0; attempt < OPTIONAL_COLUMNS.length && result.error; attempt++) {
    const gone = missingOptional(result.error).filter(column => column in current);
    if (!gone.length) break;
    gone.forEach(column => delete current[column]);
    result = await write(current);
  }
  return result;
}

// Drafts need the sent_at column. Without it a "draft" would be visible to the applicant at once, so nothing may be saved as
// a draft before the database has it. A positive answer is remembered; a negative one is asked again.
let draftsKnown = false;
export async function draftsSupported() {
  if (draftsKnown) return true;
  const { error } = await supabase.from("onsite_appointments").select("sent_at").limit(1);
  draftsKnown = !error;
  return draftsKnown;
}

// An appointment an administrator saved but has not submitted: the applicant cannot see it.
export const isUnsentDraft = appointment => Boolean(appointment) && appointment.sent_at === null;

export const OPEN_STATUSES =["proposed", "change_requested", "requested", "repick_needed", "confirmed"];

// The applicant picks half-day slots on working days (Bangkok time). supabase-schema.sql enforces the same rules.
export const SLOT_TIMES = { morning: "09:00", afternoon: "13:00" };
export const MIN_LEAD_DAYS = 7;
export const MAX_LEAD_DAYS = 90;
export const MAX_PICKS = 3;

const bangkokDate = (offsetDays = 0) =>
  new Date(Date.now() + offsetDays * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

export const earliestPickDate = () => bangkokDate(MIN_LEAD_DAYS);
export const latestPickDate = () => bangkokDate(MAX_LEAD_DAYS);

export const isWorkingDay = dateText => {
  const [year, month, day] = dateText.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday >= 1 && weekday <= 5;
};

// "2026-12-01" + "morning" -> ISO instant of 09:00 Bangkok time
export const slotToIso = (dateText, part) => new Date(`${dateText}T${SLOT_TIMES[part]}:00+07:00`).toISOString();

export async function requestDates(applicationId, slots, note = "") {
  const { error } = await supabase.rpc("request_onsite_dates", {
    p_application_id: applicationId,
    p_dates: slots,
    p_note: note,
  });
  if (error) console.error(error);
  return error ? error.message : "";
}

export async function confirmRequestedDate(appointment, iso, { location, note, durationHours, criteria = DEFAULT_CRITERIA, assessmentTypes = DEFAULT_ASSESSMENT_TYPES, assessors = "" }) {
  const { signature } = await fetchDefaultSignature("appointment");
  const changes = {
    status: "confirmed",
    scheduled_at: iso,
    location: location.trim(),
    admin_note: note.trim(),
    duration_hours: durationHours,
    criteria,
    assessment_types: assessmentTypes,
    assessor_names: assessors.trim(),
    responded_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const update = values => supabase.from("onsite_appointments").update(values).eq("id", appointment.id).eq("status", "requested").select("id");
  const { data, error } = await writeWithFallback(update, { ...changes, signature: signatureSnapshot(signature) });
  if (error || !data?.length) console.error(error);
  return !error && Boolean(data?.length);
}

export async function askToChooseAgain(appointment, reason) {
  const { data, error } = await supabase
    .from("onsite_appointments")
    .update({ status: "repick_needed", admin_note: reason.trim(), updated_at: new Date().toISOString() })
    .eq("id", appointment.id)
    .eq("status", "requested")
    .select("id");
  if (error || !data?.length) console.error(error);
  return !error && Boolean(data?.length);
}

export const APPOINTMENT_LABEL = {
  requested: "The applicant chose dates, waiting for you to confirm one",
  repick_needed: "Waiting for the applicant to choose again",
  proposed: "Waiting for the applicant to choose a date",
  change_requested: "The applicant asked for other dates",
  confirmed: "Date confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export async function fetchAppointments(applicationId) {
  const { data, error } = await selectAppointments(columns =>
    supabase.from("onsite_appointments").select(columns).eq("application_id", applicationId).order("round", { ascending: false }),
  );
  if (error) {
    console.warn("Appointments unavailable:", error.message);
    return { appointments: [], unavailable: true };
  }
  return { appointments: data, unavailable: false };
}

// Applicant side: row level security only returns the signed-in applicant's own appointments.
export async function fetchMyAppointments() {
  const { data, error } = await selectAppointments(columns =>
    supabase.from("onsite_appointments").select(columns).order("round", { ascending: false }),
  );
  if (error) {
    console.warn("Appointments unavailable:", error.message);
    return [];
  }
  return data;
}

// The last day of an option that runs over several days (null for a one-day assessment).
export const endDateOf = (appointment, iso) => appointment?.option_ends?.[iso] ?? null;

export async function createAppointment(applicationId, { dates, ends = [], fixed, location, note, durationHours, round = null, criteria = DEFAULT_CRITERIA, assessmentTypes = DEFAULT_ASSESSMENT_TYPES, assessors = "", send = false }) {
  // each date may come with the last day of a multi-day assessment ("2026-12-04", the same calendar day or later)
  const endByStart = {};
  dates.forEach((value, index) => {
    if (value && ends[index]) endByStart[new Date(value).toISOString()] = ends[index];
  });
  const options = [...new Set(dates.filter(Boolean).map(value => new Date(value).toISOString()))].sort();
  const optionEnds = Object.fromEntries(options.filter(iso => endByStart[iso]).map(iso => [iso, endByStart[iso]]));
  if (fixed && !send && !(await draftsSupported())) {
    return { appointment: null, message: "Drafts are not available yet: run the latest supabase-schema.sql first (it adds the sent_at column)." };
  }
  const { signature } = await fetchDefaultSignature("appointment");
  const row = {
    application_id: applicationId,
    // 0 lets the database number the round itself (the next one)
    round: round ? Number(round) : 0,
    status: fixed ? "confirmed" : "proposed",
    options,
    option_ends: optionEnds,
    scheduled_at: fixed ? options[0] : null,
    scheduled_end_date: fixed ? optionEnds[options[0]] ?? null : null,
    duration_hours: durationHours,
    criteria,
    assessment_types: assessmentTypes,
    assessor_names: assessors.trim(),
    location: location.trim(),
    admin_note: note.trim(),
    responded_at: fixed ? new Date().toISOString() : null,
    // an appointment fixed by an administrator is a draft until it is sent: the applicant does not see it before that
    sent_at: fixed && !send ? null : new Date().toISOString(),
  };
  // The signature is copied into the appointment now, so the letter never changes if the signature is replaced later.
  const { data, error } = await writeWithFallback(
    values => supabase.from("onsite_appointments").insert(values).select("*").single(),
    { ...row, signature: signatureSnapshot(signature) },
  );
  if (error) console.error(error);
  return error ? { appointment: null, message: error.message } : { appointment: data, message: "" };
}

// Saves the assessment plan (what the appointment letter says about the visit) of an appointment that is still open.
export async function updateAppointmentPlan(id, { location, note, durationHours, criteria, assessmentTypes, assessors }) {
  const values = { ...appointmentPlanValues({ location, note, durationHours, criteria, assessmentTypes, assessors }), updated_at: new Date().toISOString() };
  const { data, error } = await writeWithFallback(
    current => supabase.from("onsite_appointments").update(current).eq("id", id).in("status", OPEN_STATUSES).is("sent_at", null).select("id"),
    values,
  );
  if (error || !data?.length) console.error(error);
  return !error && Boolean(data?.length);
}

// Sends the appointment to the applicant: from now on they see the date and can download the letter. Also used to send it again
// after the plan was changed.
function appointmentPlanValues({ location, note, durationHours, criteria, assessmentTypes, assessors }) {
  return {
    location: location.trim(),
    admin_note: note.trim(),
    duration_hours: durationHours,
    criteria,
    assessment_types: assessmentTypes,
    assessor_names: assessors.trim(),
  };
}

export async function sendAppointment(id, plan = null) {
  // Publish the full plan and timestamp in one update. Do not drop missing columns for a published letter.
  const timestamp = new Date().toISOString();
  const { data, error } = await supabase.from("onsite_appointments")
    .update({ ...(plan ? appointmentPlanValues(plan) : {}), sent_at: timestamp, updated_at: timestamp })
    .eq("id", id).in("status", OPEN_STATUSES).select("id");
  if (error || !data?.length) console.error(error);
  return !error && Boolean(data?.length);
}

export async function cancelAppointment(id) {
  const { data, error } = await supabase
    .from("onsite_appointments")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", OPEN_STATUSES)
    .select("id");
  if (error || !data.length) console.error(error);
  return !error && Boolean(data?.length);
}

export async function answerAppointment(id, { choice = null, note = "" }) {
  const { error } = await supabase.rpc("respond_onsite_appointment", {
    p_appointment_id: id,
    p_choice: choice,
    p_note: note,
  });
  if (error) console.error(error);
  return error ? error.message : "";
}

export const openAppointment = list => list.find(item => OPEN_STATUSES.includes(item.status)) ?? null;

// What the on-site stage of an application is waiting for, from the admin's point of view.
// `rank` puts the applications that need the admin first.
export function onsiteStage(appointment, now = Date.now()) {
  if (!appointment) return { label: "Applicant to choose dates", tone: "wait", rank: 2 };
  if (appointment.sent_at === null) return { label: "Letter not sent yet", tone: "action", rank: 0 };
  if (appointment.status === "requested") return { label: "Dates chosen · confirm", tone: "action", rank: 0 };
  if (appointment.status === "change_requested") return { label: "Other dates requested", tone: "action", rank: 0 };
  if (appointment.status === "proposed" || appointment.status === "repick_needed") {
    return { label: "Waiting for applicant", tone: "wait", rank: 2 };
  }
  const when = new Date(appointment.scheduled_at);
  const date = when.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (when.getTime() < now) return { label: `Result needed · ${date}`, tone: "action", rank: 1 };
  return { label: `Booked ${date}`, tone: "ok", rank: 3 };
}

const BANGKOK = "Asia/Bangkok";

// Shown in the viewer's own time zone, with Bangkok time next to it because the assessors work on Thai time.
const bangkokDay = date => date.toLocaleDateString("en-CA", { timeZone: BANGKOK });

// "Fri, 4 December 2026" for a calendar day such as "2026-12-04"
const dayText = dateText =>
  new Date(`${dateText}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// An assessment over several days: the first day with its time, then the last day.
export function describeSlot(iso, endDate = null) {
  const date = new Date(iso);
  const local = date.toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const bangkok = date.toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: BANGKOK });
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const multiDay = Boolean(endDate) && endDate > bangkokDay(date);
  return { local: multiDay ? `${local} – ${dayText(endDate)}` : local, bangkok: localZone === BANGKOK ? "" : `${bangkok} Bangkok time` };
}

const icsStamp = date => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = value => String(value ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, match => `\\${match}`);

export function downloadCalendarFile(appointment, organisation) {
  const start = new Date(appointment.scheduled_at);
  const startClock = start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: BANGKOK });
  // a multi-day assessment ends on its last day at the same time of day the first day ends
  const lastDay = appointment.scheduled_end_date && appointment.scheduled_end_date > bangkokDay(start) ? appointment.scheduled_end_date : null;
  const end = new Date((lastDay ? new Date(`${lastDay}T${startClock}:00+07:00`) : start).getTime() + Number(appointment.duration_hours) * 3600_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CICOT//FHCB Recognition//EN",
    "BEGIN:VEVENT",
    `UID:${appointment.id}@cicot-fhcb`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(`CICOT on-site assessment${organisation ? ` - ${organisation}` : ""}`)}`,
    ...(appointment.location ? [`LOCATION:${icsText(appointment.location)}`] : []),
    ...(appointment.admin_note ? [`DESCRIPTION:${icsText(appointment.admin_note)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "onsite-assessment.ics";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
