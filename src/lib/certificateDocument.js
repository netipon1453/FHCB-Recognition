// หน้าที่ของไฟล์นี้ จัดวางข้อมูลใบรับรองสำหรับแสดงผลหรือส่งออกเป็นเอกสาร
import { logoUrls } from "./reportDocument";
import sealUrl from "../assets/cicot-seal.png";
import { saveHtmlAsPdf } from "./pdf";
import { applicationScopes } from "./scopes";

// The certificate is one self-contained HTML document laid out like the official CICOT recognition certificate. The
// applicant page shows it in a frame, the download saves it, and the browser prints it to PDF. The wording is a first
// draft taken from the sample certificate and will be revised.

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

// A title may run over several lines (typed with Enter under Signatories).
const multiline = value => escapeHtml(value).split(String.fromCharCode(10)).join("<br>");

const longDate = value =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" });

// How strong the red seal prints. 1 = the picture as it is (fully opaque); above 1 makes the red deeper (up to about 2); below 1 makes
// it fainter (0.5 is half). Change this one number to adjust the seal on every certificate.
const SEAL_STRENGTH = 1.6;

const CSS = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html { overflow-x: hidden; }
  body { margin: 0; background: #e9ebea; color: #111; font-family: Calibri, Carlito, "Segoe UI", "Noto Sans", Arial, sans-serif; line-height: 1.6; }
  .sheet { width: 210mm; min-height: 297mm; margin: 0 auto; padding: 27.5mm 25.7mm 12mm 25.7mm; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.18); display: flex; flex-direction: column; font-size: 10pt; }
  .logos { display: flex; justify-content: center; align-items: center; gap: 28px; margin-top: 0; }
  .logos img { height: 84px; width: auto; object-fit: contain; }
  .org-line { margin: 12px 0 0; text-align: center; font-size: 0.97rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
  h1 { margin: 24px 0 0; text-align: center; font-size: 1.33rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; }
  .name { margin: 16px 0 0; text-align: center; font-size: 1.12rem; font-weight: 700; }
  .addr { margin: 4px 0 6px; text-align: center; }
  p.body { margin: 4px 0 0; text-align: justify; hyphens: auto; -webkit-hyphens: auto; }
  h2 { margin: 14px 0 2px; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
  ol { margin: 0; padding-left: 34px; text-align: justify; hyphens: auto; -webkit-hyphens: auto; }
  ol li { margin: 0; }
  .grow { flex: 1; min-height: 18px; }
  .note { margin: 18px 0 0; font-size: 0.875rem; }
  .bottom { display: grid; grid-template-columns: 1.15fr 1fr; gap: 16px; align-items: end; margin-top: 12px; }
  .meta { display: grid; grid-template-columns: 11.5em 1.2em 1fr; gap: 9px 0; margin: 0; font-size: 0.875rem; line-height: 1.4; }
  .meta dt { font-weight: 700; }
  .meta dd { margin: 0; }
  .sign { position: relative; text-align: center; font-size: 0.875rem; line-height: 1.4; }
  .seal { position: absolute; right: -66px; top: 50%; transform: translateY(-58%); z-index: 1; width: 124px; height: auto; opacity: ${Math.min(1, SEAL_STRENGTH)}; filter: saturate(${(1 + 0.5 * (SEAL_STRENGTH - 1)).toFixed(2)}) contrast(${(1 + 0.35 * (SEAL_STRENGTH - 1)).toFixed(2)}); mix-blend-mode: multiply; pointer-events: none; }
  .sign .mark { display: flex; justify-content: center; align-items: flex-end; min-height: 56px; }
  .sign .sigwrap { position: relative; display: inline-block; line-height: 0; }
  .sign .rank { position: absolute; right: 100%; bottom: 8px; margin-right: 16px; white-space: nowrap; line-height: 1.4; }
  .sign .sig { display: block; margin: 0 auto 4px; max-height: 64px; max-width: 230px; }
  .sign .space { display: block; width: 170px; height: 56px; }
  .sign .who { font-weight: 700; font-size: inherit; }
  .foot { margin-top: 14px; font-size: 0.585rem; white-space: nowrap; color: #333; }
  @media (min-width: 900px) { .sheet { margin: 24px auto; } }
  @media print { body { background: #fff; } .sheet { height: 297mm; min-height: 0; margin: 0; box-shadow: none; break-after: avoid; } @page { size: A4; margin: 0; } }
`;

// The signature is copied into the document when it is issued, so it never changes afterwards.
const signBlock = (signature, fallbackTitle, seal) => {
  const plain = signature?.name?.trim() || "";
  const prefix = signature?.prefix?.trim() || "";
  // On a certificate the prefix (Mr., Dr., a rank such as Pol.Maj.Gen.) is printed beside the signature, the name under it.
  const rank = prefix;
  const name = plain;
  const full = [prefix, plain].filter(Boolean).join(" ");
  const title = signature?.title?.trim() || (full ? fallbackTitle : "");
  const mark = signature?.image ? `<img class="sig" src="${escapeHtml(signature.image)}" alt="">` : `<span class="space"></span>`;
  // The council is printed under the title, unless the title already names it.
  const orgLine = /central islamic council/i.test(title) ? "" : `<div>The Central Islamic Council of Thailand</div>`;
  // The signature is centred over the name and position; the prefix hangs to its left and the seal over its right end.
  return `<div class="sign"><div class="mark"><span class="sigwrap">${rank ? `<b class="rank">${escapeHtml(rank)}</b>` : ""}${mark}${seal ? `<img class="seal" src="${escapeHtml(seal)}" alt="">` : ""}</span></div><div class="who">${escapeHtml(name || fallbackTitle)}</div>${title ? `<div>${multiline(title)}</div>` : ""}${orgLine}</div>`;
};

export function certificateHtml(certificate, { logos = [], seal = sealUrl } = {}) {
  const application = certificate.fhcb_applications;
  const provisional = certificate.kind === "provisional";
  // The organisation details come from the copy kept when the certificate was issued; a certificate without one (issued before
  // the copy existed) falls back to the application form.
  const copy = certificate.snapshot;
  const organisation = copy?.organisation ?? application?.form1?.company_name ?? "-";
  const asked = applicationScopes(application?.form1, application?.form6);
  const scopes = (copy ? copy.scopes ?? [] : asked.scopes).filter(Boolean);
  const otherScopeText = copy ? copy.otherScope : asked.otherScope;
  const address =
    copy?.address ??
    [application?.form2?.house_number, application?.form2?.street_road, application?.form2?.city, application?.form2?.state_province, application?.form2?.postal_code, application?.form1?.country]
      .filter(Boolean)
      .join(", ");
  // Full certificates last three years: the stored expiry date, or three years from issue for one without it.
  const until = certificate.expires_at ? new Date(certificate.expires_at) : new Date(certificate.issued_at);
  if (!certificate.expires_at) until.setFullYear(until.getFullYear() + 3);
  // The scopes the applicant ticked in section 6 are listed one by one ("Others" is replaced by what they typed).
  const otherScope = otherScopeText?.trim();
  const ticked = scopes.map(scope => (scope === "Others" && otherScope ? otherScope : scope));
  const intro = "This recognition attests to the technical competence of the Foreign Halal Certification Body in halal certification and shall apply to";
  const exception =
    "<b>slaughter&shy;houses and animal-derived products</b>, which shall be considered by CICOT on a case-by-case basis. CICOT reserves the right to conduct a special review of any such case and to carry out an on-site inspection of the production facility or the slaughter&shy;houses.";
  // The ticked scopes replace "all halal certification schemes and production scopes" in the original sentence. With none on
  // record the certificate says so: it must never claim every scope by default.
  const applies = escapeHtml(ticked.join(", "));
  // Slaughterhouses and animal products are the scopes CICOT considers case by case. When the applicant ticked one of them, the
  // "with the exception of ..." wording would contradict the list, so the certificate names the ticked ones instead.
  const caseByCase = ticked.filter(scope => /slaughter|animal/i.test(scope));
  const joinNames = names => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);
  const scopeText = !ticked.length
    ? "No scope of recognition is recorded on this certificate. Please contact the CICOT secretariat."
    : caseByCase.length
    ? `${intro} <b>${applies}</b>. <b>${escapeHtml(joinNames(caseByCase))}</b> shall be considered by CICOT on a case-by-case basis. CICOT reserves the right to conduct a special review of any such case and to carry out an on-site inspection of the production facility${
        ticked.some(scope => /slaughter/i.test(scope)) ? " or the slaughter&shy;houses" : ""
      }.`
    : `${intro} <b>${applies}</b>, with the exception of ${exception}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${provisional ? "Provisional certificate" : "Recognition certificate"} ${escapeHtml(certificate.number)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="sheet">
  <div class="logos">${logos.map(src => `<img src="${escapeHtml(src)}" alt="">`).join("")}</div>
  <div class="org-line">The Central Islamic Council of Thailand</div>
  <h1>Recognition Certificate</h1>

  <div class="name">${escapeHtml(organisation)}</div>
  ${address ? `<div class="addr">${escapeHtml(address)}</div>` : ""}
  <p class="body">is hereby recognised by the Central Islamic Council of Thailand (CICOT) as a Foreign Halal Certification Body, pursuant to the approval decision endorsed by the Halal Affairs Department of the Central Islamic Council of Thailand (CICOT), and in accordance with the CICOT procedures governing the recognition of Foreign Halal Certification Bodies.</p>

  <h2>Scope of recognition</h2>
  <p class="body">${scopeText}</p>

  <h2>Conditions of recognition</h2>
  <ol>
    <li>This recognition is subject to the continued compliance of the Foreign Halal Certification Body with all requirements prescribed by CICOT.</li>
    <li>All halal audits and certification activities undertaken by the Foreign Halal Certification Body shall be conducted in accordance with the <b>Thai Agricultural Standard: Halal Food (TAS) 8400-2025</b>.</li>
  </ol>

  <h2>Important notice</h2>
  <ol>
    <li>CICOT shall not recognise any halal certificate issued in respect of a production facility located outside the country in which the Foreign Halal Certification Body is registered or recognised.</li>
    <li>Should CICOT determine that a recognised Foreign Halal Certification Body has conducted halal audits or issued halal certificates within the Kingdom of Thailand, this recognition shall be revoked with immediate and permanent effect.</li>
  </ol>

  ${provisional ? `<p class="note"><b>Note:</b> Completed Recognition Certificate will be issued after on-site assessment</p>` : ""}

  <div class="bottom">
    <dl class="meta">
      <dt>Issued in Bangkok on</dt><dd>:</dd><dd>${provisional ? "-" : escapeHtml(longDate(certificate.issued_at))}</dd>
      <dt>Valid until</dt><dd>:</dd><dd>${provisional ? "-" : escapeHtml(longDate(until))}</dd>
      <dt>Certificate Number</dt><dd>:</dd><dd>${escapeHtml(certificate.number)}</dd>
    </dl>
    ${signBlock(certificate.signature, "Authorised signatory", seal)}
  </div>

  <div class="grow"></div>

  <div class="foot">The recognition status of the Foreign Halal Certification Body may be verified on the official CICOT website: https://halal.or.th/en/foreign_halal_cb/search</div>
</div>
<script>
  // A long organisation name, address or scope list must not push the certificate onto a second page: shrink the text a little.
  (function () {
    var sheet = document.querySelector(".sheet");
    if (!sheet) return;
    function fit() {
      var limit = (297 / 25.4) * 96;
      var size = parseFloat(getComputedStyle(sheet).fontSize);
      for (var i = 0; i < 30 && sheet.scrollHeight > limit + 1 && size > 8; i++) {
        size -= 0.25;
        sheet.style.fontSize = size + "px";
      }
    }
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(fit);
  })();
</script>
</body>
</html>
`;
}

async function toDataUri(url) {
  try {
    const blob = await (await fetch(url, { headers: { Accept: "image/avif,image/webp,image/png,image/*,*/*;q=0.8" } })).blob();
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

export async function downloadCertificate(certificate) {
  const logos = (await Promise.all(logoUrls.map(toDataUri))).filter(Boolean);
  const seal = (await toDataUri(sealUrl)) || sealUrl;
  await saveHtmlAsPdf(certificateHtml(certificate, { logos, seal }), `certificate-${certificate.number}.pdf`);
}

export { logoUrls };
