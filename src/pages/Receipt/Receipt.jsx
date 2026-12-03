// หน้าที่ของไฟล์นี้ แสดงใบเสร็จจากข้อมูลการชำระเงินของใบสมัคร
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { RECEIPT_ISSUER } from "../../lib/config";
import { calculateFeeUsd } from "../../lib/fees";
import { supabase } from "../../lib/supabase";
import letterhead from "../../assets/cicot-letterhead.webp";
import "./Receipt.css";

const METHOD_LABEL = { card: "Credit / debit card" };

function formatMoney(minorUnits, currency) {
  const amount = minorUnits / 100;
  const code = String(currency || "").toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function wordsBelowThousand(n) {
  const parts = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

function integerInWords(n) {
  if (n === 0) return "zero";
  const scales = [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [1, ""]];
  const parts = [];
  for (const [size, name] of scales) {
    const chunk = Math.floor(n / size);
    if (chunk) parts.push(`${wordsBelowThousand(chunk)}${name ? ` ${name}` : ""}`);
    n %= size;
  }
  return parts.join(" ");
}

const CURRENCY_NAME = { USD: "US dollars", THB: "Thai baht", EUR: "euros" };
const SUBUNIT_NAME = { USD: "cents", EUR: "cents", THB: "satang" };

function amountInWords(minorUnits, currency) {
  const code = String(currency || "").toUpperCase();
  const whole = Math.floor(minorUnits / 100);
  const cents = minorUnits % 100;
  const text = integerInWords(whole) + " " + (CURRENCY_NAME[code] || code) + (cents ? ` and ${integerInWords(cents)} ${SUBUNIT_NAME[code] || "hundredths"}` : " only");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

const formatDate = value =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const usd = value => `US$ ${value.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

// What the fee was made of, worked out from the saved application with the same rule the payment used. If the parts do not add up
// to the amount that was charged (another currency, or an application edited since), the receipt shows the amount as one line.
function feeLines(app, payment) {
  const whole = {
    title: "Application fee for recognition as a Foreign Halal Certification Body",
    detail: "",
    amount: payment.amount_satang,
  };
  if (String(payment.currency).toLowerCase() !== "usd") return [whole];
  const fee = calculateFeeUsd(app.form1, app.form6);
  if (Math.round(fee.total * 100) !== payment.amount_satang) return [whole];

  const lines = [];
  if (fee.scopeFee > 0) {
    lines.push({
      title: `Scope fee: ${fee.scopeCount} scope${fee.scopeCount === 1 ? "" : "s"}`,
      detail: `${usd(1500)} for the first scope${fee.scopeCount > 1 ? `, ${usd(200)} for each further scope` : ""}${fee.europeFee > 0 && !(app.form6?.scopeOfActivities || []).length && !(app.form1?.europeScopes || []).length ? " (Europe-wide recognition counts as one scope)" : ""}`,
      amount: fee.scopeFee * 100,
    });
  }
  if (fee.auditorFee > 0) {
    lines.push({
      title: "Auditor fee",
      detail: `${fee.halal} halal and ${fee.technical} technical auditor${fee.halal + fee.technical === 1 ? "" : "s"} declared`,
      amount: fee.auditorFee * 100,
    });
  }
  if (fee.europeFee > 0) {
    lines.push({ title: "Europe-wide recognition", detail: "Recognition valid across all European countries", amount: fee.europeFee * 100 });
  }
  return lines.length ? lines : [whole];
}

export default function Receipt() {
  const { applicationId } = useParams();
  const [state, setState] = useState({ loading: true, app: null, payment: null });
  const [signature, setSignature] = useState(null);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("fhcb_applications")
      .select("id, application_code, form1, form2, form6, payments(*)")
      .eq("id", applicationId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error(error);
        const payment = data?.payments?.find(p => p.status === "successful") ?? null;
        setState({ loading: false, app: data ?? null, payment });
      });
    // The receipt is issued automatically, so it prints the default receipt signatory (see receipt_signature()).
    supabase.rpc("receipt_signature").then(({ data, error }) => {
      if (!cancelled && !error && data?.image) setSignature(data);
    });
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  const { loading, app, payment } = state;
  const customerAddress = app
    ? [app.form2?.house_number, app.form2?.street_road, app.form2?.city, app.form2?.state_province, app.form2?.postal_code, app.form2?.country]
        .filter(Boolean)
        .join(", ")
    : "";

  const lines = payment ? feeLines(app, payment) : [];

  return (
    <div className="page page-receipt">
      <div className="page-scroll">
        <main className="receipt-wrap">
          <div className="receipt-actions">
            <Link to="/dashboard">&larr; Back to dashboard</Link>
            {payment && (
              <button type="button" onClick={() => window.print()}>
                Print / save as PDF
              </button>
            )}
          </div>

          {loading ? (
            <p>Loading...</p>
          ) : !app || !payment ? (
            <p>No paid receipt was found for this application.</p>
          ) : (
            <article className="receipt">
              <header className="receipt-letterhead">
                {/* The council's own letterhead (Thai and English name, seal, address, telephone and fax). */}
                <img className="receipt-letterhead-img" src={letterhead} alt="The Central Islamic Council of Thailand: 45 Moo 3 Klongkao Rd., Klongsib, Nongchok, Bangkok 10530" />
                {RECEIPT_ISSUER.taxId && <div className="receipt-prog">Tax ID: {RECEIPT_ISSUER.taxId}</div>}
              </header>

              <h1 className="receipt-title">Receipt</h1>

              <section className="receipt-info">
                <dl>
                  <dt>Receipt no.</dt>
                  <dd className="big">RC-{payment.id.slice(0, 8).toUpperCase()}</dd>
                  <dt>Date</dt>
                  <dd>{formatDate(payment.updated_at)}</dd>
                  <dt>Reference</dt>
                  <dd>{app.application_code}</dd>
                  <dt>Payment method</dt>
                  <dd>{METHOD_LABEL[payment.method] || payment.method}</dd>
                  {payment.charge_id && (
                    <>
                      <dt>Transaction</dt>
                      <dd className="mono">{payment.charge_id}</dd>
                    </>
                  )}
                </dl>
                <dl>
                  <dt>Received from</dt>
                  <dd className="big">{app.form1?.company_name || "-"}</dd>
                  <dt>Address</dt>
                  <dd>{customerAddress || "-"}</dd>
                  <dt>Registration no.</dt>
                  <dd>{app.form2?.registration_number || "-"}</dd>
                  <dt>Contact</dt>
                  <dd>{[app.form1?.contact_person || payment.cardholder_name, app.form1?.phone, app.form1?.email].filter(Boolean).join("  ·  ") || "-"}</dd>
                </dl>
              </section>

              <table className="receipt-items">
                <thead>
                  <tr>
                    <th className="no">#</th>
                    <th>Description</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={index}>
                      <td className="no">{index + 1}</td>
                      <td>
                        <strong>{line.title}</strong>
                        {line.detail && <span className="detail">{line.detail}</span>}
                      </td>
                      <td className="num">{formatMoney(line.amount, payment.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="receipt-totals">
                <dl>
                  <dt>Subtotal</dt>
                  <dd>{formatMoney(payment.amount_satang, payment.currency)}</dd>
                  <dt>Discount</dt>
                  <dd>{formatMoney(0, payment.currency)}</dd>
                </dl>
                <div className="receipt-total">
                  <span className="label">Total received</span>
                  <strong>{formatMoney(payment.amount_satang, payment.currency)}</strong>
                </div>
              </div>

              <p className="receipt-words">({amountInWords(payment.amount_satang, payment.currency)})</p>

              <div className="receipt-lower">
                <div className="receipt-ack">
                  <p>
                    Received the amount of <strong>{formatMoney(payment.amount_satang, payment.currency)}</strong> in full, by {(METHOD_LABEL[payment.method] || payment.method).toLowerCase()}, as the
                    application fee for recognition as a Foreign Halal Certification Body.
                  </p>
                </div>
                {/* The person who received the money signs here to acknowledge it. */}
                <div className="receipt-signs">
                  {signature ? <img className="sig" src={signature.image} alt="" /> : <div className="space"></div>}
                  <div className="line"></div>
                  <p className="role">Received by</p>
                  {signature?.name ? <p className="who">{[signature.prefix, signature.name].filter(Boolean).join(" ")}</p> : <p className="who">(CICOT FHCB Recognition System)</p>}
                  {signature?.title ? <p className="name">{signature.title}</p> : null}
                  <p className="date">Date: {formatDate(payment.updated_at)}</p>
                </div>
              </div>

              <p className="receipt-note">
                Paid in full. This receipt is generated by computer from the payment record of the transaction above and is
                valid without a signature. Application {app.application_code}.
              </p>
            </article>
          )}
        </main>
      </div>
    </div>
  );
}
