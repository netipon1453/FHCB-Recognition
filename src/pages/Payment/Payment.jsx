// หน้าที่ของไฟล์นี้ แสดงค่าธรรมเนียม รับข้อมูลบัตร และพาผู้สมัครผ่านขั้นตอนชำระเงิน
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import FormShell, { ActionBar, Section, TextField } from "../../components/FormKit/FormKit";
import CardBrand from "../../components/CardBrand";
import { revealFirstError } from "../../components/FormKit/useFormKit";
import { detectCardBrand } from "../../lib/cardBrand";
import { OMISE_PUBLIC_KEY } from "../../lib/config";
import { draft } from "../../lib/draft";
import { calculateFeeUsd, form6Problems } from "../../lib/fees";
import { europeScopeProblems } from "../../lib/scopes";
import { FUNCTIONS_URL, supabase } from "../../lib/supabase";
import { unsaved } from "../../lib/unsaved";
import "./Payment.css";
import { notifyError, notifySuccess, notifyWarning, showProgress } from "../../lib/notify";

const EMPTY_PAYMENT_DATA = {
  selectedScopes: [],
  halalAuditorCount: 0,
  technicalAuditorCount: 0,
  shariahAuditorCount: 0,
  europeWideRecognition: false,
};

const filled = form => Boolean(form && Object.keys(form).length);
const FORM_NAMES = { form2: "Form 2", form3: "Form 3", form4: "Form 4", form5: "Form 5", form6: "Form 6" };

// What is being paid for comes from the saved application, not from the browser's storage, so it also works on another
// device and cannot be edited by hand. The server still has to work out the fee itself.
async function loadPaymentGate() {
  if (!draft.id) return { state: "none" };
  const { data, error } = await supabase
    .from("fhcb_applications")
    .select("status, form1, form2, form3, form4, form5, form6")
    .eq("id", draft.id)
    .maybeSingle();
  if (error) return { state: "error" };
  if (!data) return { state: "none" };
  if (data.status !== "draft") return { state: "submitted" };
  if (!filled(data.form1)) return { state: "incomplete", missing: ["Form 1"] };

  const f6 = data.form6 || {};
  const scopes = f6.scopeOfActivities || [];
  const missing = Object.entries(FORM_NAMES)
    .filter(([key]) => !filled(data[key]))
    .map(([, name]) => name);

  // The Europe-wide shortcut on Form 1 goes straight to payment without the other forms.
  if (data.form1.europeWideRecognition && !filled(data.form6)) {
    const unchosen = europeScopeProblems(data.form1);
    if (unchosen.length) return { state: "incomplete", missing: ["Form 1"], problems: unchosen };
    return {
      state: "ready",
      fee: calculateFeeUsd(data.form1, null),
      paymentData: { ...EMPTY_PAYMENT_DATA, selectedScopes: data.form1.europeScopes, europeWideRecognition: true },
    };
  }
  if (missing.length) return { state: "incomplete", missing };

  // Form 6 must be complete: the fee counts only people with every answer and document, exactly as the server does, so the
  // amount shown here is the amount charged.
  const problems = form6Problems(f6);
  if (problems.length) return { state: "incomplete", missing: ["Form 6"], problems };

  const fee = calculateFeeUsd(data.form1, f6);
  return {
    state: "ready",
    fee,
    paymentData: {
      selectedScopes: scopes,
      halalAuditorCount: fee.halal,
      technicalAuditorCount: fee.technical,
      shariahAuditorCount: fee.shariah,
      europeWideRecognition: Boolean(data.form1.europeWideRecognition),
    },
  };
}

const money = value => `US$ ${value.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const CARD_LENGTH = { amex: 15, visa: 16, mastercard: 16, discover: 16, jcb: 16, unionpay: 19 };
const DEFAULT_CARD_LENGTH = 19;

function formatCardNumber(value) {
  const digits = value.replace(/\D/g, "");
  const max = CARD_LENGTH[detectCardBrand(digits)] ?? DEFAULT_CARD_LENGTH;
  const trimmed = digits.slice(0, max);
  const groups = detectCardBrand(trimmed) === "amex" ? [4, 6, 5] : [4, 4, 4, 4, 3];
  const parts = [];
  let start = 0;
  for (const size of groups) {
    if (start >= trimmed.length) break;
    parts.push(trimmed.slice(start, start + size));
    start += size;
  }
  return parts.join(" ");
}

const formatExpiry = value => {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
};

const digitsOnly = value => value.replace(/\D/g, "");

function createCardToken(card) {
  return new Promise((resolve, reject) => {
    window.Omise.setPublicKey(OMISE_PUBLIC_KEY);
    window.Omise.createToken("card", card, (statusCode, response) => {
      if (statusCode === 200) resolve(response.id);
      else reject(new Error(response.message || "The card was rejected"));
    });
  });
}

function checkCard(card) {
  const found = {};
  const [month, shortYear] = card.expiry.split("/");
  if (!card.name.trim()) found.name = "Enter the name on the card.";
  const numberDigits = digitsOnly(card.number);
  const minLength = detectCardBrand(numberDigits) === "amex" ? 15 : detectCardBrand(numberDigits) ? 16 : 13;
  if (numberDigits.length < minLength) found.number = "Enter the full card number.";
  if (!(Number(month) >= 1 && Number(month) <= 12) || !shortYear || shortYear.length < 2) {
    found.expiry = "Enter the expiry date as MM/YY.";
  } else if (new Date(2000 + Number(shortYear), Number(month), 1) <= new Date()) {
    found.expiry = "This card has expired.";
  }
  if (!/^\d{3,4}$/.test(card.cvv.trim())) found.cvv = "Enter the 3 or 4 digit security code.";
  return found;
}

const CARD_ORDER = [
  ["name", "card-name"],
  ["number", "card-number"],
  ["expiry", "card-expiry"],
  ["cvv", "card-cvv"],
];

export default function Payment() {
  const navigate = useNavigate();
  const [gate, setGate] = useState({ state: "loading" });
  const paymentData = gate.paymentData ?? EMPTY_PAYMENT_DATA;
  const fee = gate.fee ?? { scopeFee: 0, auditorFee: 0, europeFee: 0, total: 0 };

  useEffect(() => {
    let cancelled = false;
    loadPaymentGate()
      .catch(() => ({ state: "error" }))
      .then(next => !cancelled && setGate(next));
    return () => {
      cancelled = true;
    };
  }, []);
  const [card, setCard] = useState({ name: "", number: "", expiry: "", cvv: "" });

  const brand = detectCardBrand(card.number);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const setCardField =
    (name, format = value => value) =>
    event => {
      const value = format(event.target.value);
      setCard(prev => ({ ...prev, [name]: value }));
      setErrors(prev => (prev[name] ? { ...prev, [name]: "" } : prev));
    };

  async function submitCardPayment() {
    if (busy) return;

    if (gate.state !== "ready" || paymentData.selectedScopes.length === 0) {
      notifyWarning("This application is not ready for payment yet.");
      return;
    }

    const found = checkCard(card);
    if (Object.keys(found).length) {
      setErrors(found);
      revealFirstError(found, CARD_ORDER);
      return;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      navigate("/login?next=%2Fpayment");
      return;
    }

    const applicationId = draft.id;
    if (!applicationId) {
      notifyWarning("Application not found. Please start from Form 1.");
      return;
    }

    const [month, shortYear] = card.expiry.split("/");
    const omiseCard = {
      name: card.name.trim(),
      number: card.number.replace(/\s+/g, ""),
      expiration_month: Number(month),
      expiration_year: 2000 + Number(shortYear),
      security_code: card.cvv.trim(),
    };

    // typing a card number is not an unsaved form: the redirect to the bank must not trigger a leave-page prompt
    unsaved.clear();
    setBusy(true);
    showProgress("Verifying card", "Please wait while we check your card details.");
    try {
      const token = await createCardToken(omiseCard);
      showProgress("Processing payment", "Please do not close or refresh this page.");

      const response = await fetch(`${FUNCTIONS_URL}/create-charge`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ token, applicationId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Payment failed");

      if (result.authorizeUri) {
        showProgress("Redirecting to your bank", "You will be asked to confirm this payment (3-D Secure).");
        window.location.href = result.authorizeUri;
        return;
      }

      if (result.status === "successful" || result.status === "pending") {
        draft.clear();
        if (result.status === "successful") {
          await notifySuccess("Payment successful. Your application has been submitted.");
        } else {
          await notifyWarning("Your payment is being verified. The status will update on your dashboard shortly.");
        }
        navigate("/dashboard");
        return;
      }

      throw new Error(result.failureMessage || "Payment failed");
    } catch (error) {
      notifyError(error.message);
    } finally {
      setCard({ name: "", number: "", expiry: "", cvv: "" });
      setBusy(false);
    }
  }

  const { selectedScopes } = paymentData;

  if (gate.state !== "ready") {
    const message = {
      loading: "Loading your application…",
      none: "No application was found. Please start from Form 1.",
      error: "Your application could not be loaded. Please check your connection and reload the page.",
      submitted: "This application has already been submitted. You can follow it on your dashboard.",
      incomplete: `Please complete and save ${(gate.missing || []).join(", ")} before paying.`,
    }[gate.state];
    return (
      <FormShell
        name="payment"
        title="FHCB Recognition Application Form - Fee Payment"
        applicationCode={localStorage.getItem("application_code")}
        footer={null}
      >
        <section className="fk-card">
          <p style={{ margin: "8px 0 14px" }}>{message}</p>
          {gate.problems?.length > 0 && (
            <ul style={{ margin: "0 0 14px 18px" }}>
              {gate.problems.map(problem => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          {gate.state === "incomplete" && <Link to="/apply/1">Go to the application forms</Link>}
          {(gate.state === "submitted" || gate.state === "none") && <Link to="/dashboard">Back to dashboard</Link>}
        </section>
      </FormShell>
    );
  }
  const auditors = [
    ["Technical auditors", paymentData.technicalAuditorCount],
    ["Halal auditors", paymentData.halalAuditorCount],
    ["Shariah auditors", paymentData.shariahAuditorCount],
  ];

  return (
    <FormShell
      name="payment"
      title="FHCB Recognition Application Form - Fee Payment"
      applicationCode={localStorage.getItem("application_code")}
      footer={
        <ActionBar
          formId="payment-form"
          onPrevious={() => navigate("/apply/6")}
          saving={busy}
          nextLabel="Submit Payment"
        />
      }
    >
      <form
        id="payment-form"
        noValidate
        onSubmit={event => {
          event.preventDefault();
          submitCardPayment();
        }}
      >
        <Section title="Fee Calculation and Payment">
          <div className="fk-full">
            <p className="fk-subhead">Selected scope</p>
            {selectedScopes.length > 0 ? (
              <ul className="fk-summary-list">
                {selectedScopes.map(scope => (
                  <li key={scope}>✓ {scope}</li>
                ))}
              </ul>
            ) : (
              <p className="fk-subhead-note">No scopes selected. Please go back to Personnel &amp; Scope.</p>
            )}
          </div>

          <div className="fk-full">
            <p className="fk-subhead">Auditors</p>
            <ul className="fk-summary-list">
              {auditors.map(([label, count]) => (
                <li key={label}>
                  {label}: <strong>{count || 0}</strong>
                </li>
              ))}
            </ul>
          </div>

          {paymentData.europeWideRecognition && (
            <div className="fk-full fk-callout">
              <p className="fk-subhead">✓ Europe-wide recognition selected</p>
              <p>This certificate will be valid across all European countries.</p>
            </div>
          )}
        </Section>

        <section className="fk-card">
          <div className="fk-card-head">
            <h2>Fee summary</h2>
          </div>
          <dl className="fk-fees">
            <div>
              <dt>
                Scope fee ({selectedScopes.length} {selectedScopes.length === 1 ? "scope" : "scopes"})
              </dt>
              <dd>{money(fee.scopeFee)}</dd>
            </div>
            <div>
              <dt>Auditor fee</dt>
              <dd>{money(fee.auditorFee)}</dd>
            </div>
            {paymentData.europeWideRecognition && (
              <div>
                <dt>Europe-wide recognition</dt>
                <dd>{money(fee.europeFee)}</dd>
              </div>
            )}
            <div className="fk-fees-total">
              <dt>Total</dt>
              <dd>{money(fee.total)}</dd>
            </div>
          </dl>
        </section>

        <Section title="Payment Method: Credit Card">
          <TextField
            id="card-name"
            label="Cardholder name"
            required
            full
            autoComplete="cc-name"
            value={card.name}
            onChange={setCardField("name")}
            error={errors.name}
          />
          <TextField
            id="card-number"
            label="Card number"
            required
            full
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="XXXX XXXX XXXX XXXX"
            value={card.number}
            adornment={brand ? <CardBrand brand={brand} /> : null}
            onChange={setCardField("number", formatCardNumber)}
            error={errors.number}
          />
          <TextField
            id="card-expiry"
            label="Expiry date"
            required
            inputMode="numeric"
            autoComplete="cc-exp"
            maxLength={5}
            placeholder="MM/YY"
            value={card.expiry}
            onChange={setCardField("expiry", formatExpiry)}
            error={errors.expiry}
          />
          <TextField
            id="card-cvv"
            label="CVV"
            required
            inputMode="numeric"
            autoComplete="cc-csc"
            maxLength={brand && brand !== "amex" ? 3 : 4}
            placeholder="123"
            value={card.cvv}
            onChange={setCardField("cvv", digitsOnly)}
            error={errors.cvv}
          />
        </Section>
      </form>
    </FormShell>
  );
}
