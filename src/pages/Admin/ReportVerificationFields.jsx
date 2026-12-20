// หน้าที่ของไฟล์นี้ รับรายละเอียดการประเมินที่จะแสดงในรายงาน
import { assessmentScore, PART_B_GROUPS, PART_C_SECTIONS, REVIEW_STATUSES, SCORE_CRITERIA, SCORE_SECTIONS } from "../../lib/reportVerification";
import { useId, useState } from "react";
import { cicotReviewRows } from "../../lib/reportCicot";

function Field({ label, value, onChange, multiline, ...props }) {
  const id = useId();
  const Input = multiline ? "textarea" : "input";
  return (
    <label htmlFor={id} style={{ display: "block", fontSize: "0.8rem", marginBottom: 8 }}>
      {label}
      <Input
        id={id}
        className="notes-area"
        style={{ minHeight: multiline ? 64 : 36 }}
        value={value ?? ""}
        onChange={event => onChange(event.target.value)}
        {...props}
      />
    </label>
  );
}

const EMPTY_REVIEW_ROW = { document: "", file: "", status: "", finding: "" };
const EMPTY_REQUEST_GROUP = { title: "", text: "" };
const EMPTY_SECTION = { title: "", text: "", table: "", notes: "" };

function ReportSection({ title, count, open, children }) {
  return (
    <details className="report-section-editor" open={open}>
      <summary>{title}{count > 0 && <span className="report-section-count">{count}</span>}</summary>
      <div className="report-section-fields">{children}</div>
    </details>
  );
}

export default function ReportVerificationFields({ value, onChange, disabled, openByDefault, showReview }) {
  const data = value ?? {};
  // rows marked Complete need no work, so they are folded away until asked for
  const [showComplete, setShowComplete] = useState(false);
  const set = (key, next) => onChange({ ...data, [key]: next });
  const field = (key, label, options = {}) => (
    <Field label={label} value={data[key]} onChange={next => set(key, next)} disabled={disabled} {...options} />
  );

  function rows(key, label, addLabel, empty, render, folded = () => false) {
    const list = data[key] ?? [];
    const hidden = list.filter(folded).length;
    return (
      <section style={{ margin: "16px 0" }}>
        <h4 style={{ margin: "0 0 8px" }}>{label}</h4>
        {hidden > 0 && (
          <p className="report-fold-note">
            {showComplete ? `Showing all ${list.length} items.` : `Showing the ${list.length - hidden} item(s) that need attention; ${hidden} marked Complete are hidden.`}{" "}
            <button type="button" className="topbar-btn ghost" onClick={() => setShowComplete(!showComplete)}>
              {showComplete ? "Hide complete items" : `Show all ${list.length}`}
            </button>
          </p>
        )}
        {list.map((row, index) => {
          if (!showComplete && folded(row)) return null;
          const change = (key, next) => setRow({ ...row, [key]: next });
          const setRow = next => set(key, list.map((entry, i) => i === index ? next : entry));
          const cell = (key, label, options = {}) => (
            <Field label={label} value={row[key]} onChange={next => change(key, next)} disabled={disabled} {...options} />
          );
          return (
            <div className="detail-entry" key={index}>
              {render(row, cell, change, index)}
              {!disabled && <button type="button" className="topbar-btn ghost" onClick={() => set(key, list.filter((_, i) => i !== index))}>Remove</button>}
            </div>
          );
        })}
        {!disabled && <button type="button" className="topbar-btn ghost" onClick={() => set(key, [...list, { ...empty }])}>{addLabel}</button>}
      </section>
    );
  }

  const subsection = (_, cell) => (
    <>
      {cell("title", "Subsection title")}
      {cell("text", "Introduction", { multiline: true })}
      {cell("table", "Table (paste cells from a spreadsheet, with column headers in the first row)", {
        multiline: true, wrap: "off", spellCheck: false,
      })}
      {cell("notes", "Notes below the table", { multiline: true })}
    </>
  );
  const score = assessmentScore(data.criteria);
  return (
    <details className="detail-entry" style={{ marginTop: 12 }} open={openByDefault}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Detailed verification report</summary>
      <div style={{ marginTop: 12 }}>
        <ReportSection title="Cover page">
          {field("subtitle", "Report subtitle", { placeholder: "Recognition of a Foreign Halal Certification Body" })}
          {field("reference", "Official reference")}
          {field("filesExamined", "Files examined")}
          {field("reviewDate", "Date of review", { type: "date" })}
          {field("outcome", "Outcome", { multiline: true })}
          {field("summaryPoints", "Executive summary key points (one per line)", { multiline: true })}
        </ReportSection>
        <ReportSection title="Part A — Completeness check" count={data.review?.length} open={showReview && data.review?.length > 0}>
          {field("reviewIntro", "Part A introduction", { multiline: true })}
          {!disabled && !data.review?.length && (
            <button type="button" className="topbar-btn ghost" onClick={() => set("review", cicotReviewRows())}>
              Load the 20 required documents
            </button>
          )}
          {rows("review", "Reviewed documents", "Add reviewed document", EMPTY_REVIEW_ROW, (row, cell, change) => (
            <>
              {cell("document", "Required document")}
              {cell("file", "File submitted", { multiline: true })}
              <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 8 }}>
                Status
                <select className="notes-area" style={{ minHeight: 36 }} value={row.status} disabled={disabled} onChange={event => change("status", event.target.value)}>
                  <option value="">Needs manual review</option>
                  {REVIEW_STATUSES.map(status => <option key={status}>{status}</option>)}
                </select>
              </label>
              {cell("finding", "Finding", { multiline: true })}
            </>
          ), row => row.status === "Complete")}
        </ReportSection>
        <ReportSection title="Part B — Documents to be requested" count={data.requests?.length}>
          {field("requestIntro", "Part B introduction", { multiline: true })}
          {!disabled && !data.requests?.length && (
            <button type="button" className="topbar-btn ghost" onClick={() => set("requests", PART_B_GROUPS.map(group => ({ ...group })))}>
              Load the standard groups (legal entity, personnel, evidence)
            </button>
          )}
          {rows("requests", "Request groups", "Add request group", EMPTY_REQUEST_GROUP, (_, cell) => (
            <>
              {cell("title", "Group title")}
              {cell("text", "Documents to request (one per line)", { multiline: true })}
            </>
          ))}
        </ReportSection>
        <ReportSection title="Part C — Detail inconsistencies" count={data.inconsistencies?.length}>
          {field("inconsistencyIntro", "Part C introduction", { multiline: true })}
          {!disabled && !data.inconsistencies?.length && (
            <button type="button" className="topbar-btn ghost" onClick={() => set("inconsistencies", PART_C_SECTIONS.map(section => ({ ...section })))}>
              Load the standard subsections C.1 to C.7
            </button>
          )}
          {rows("inconsistencies", "Inconsistency subsections", "Add inconsistency subsection", EMPTY_SECTION, subsection)}
        </ReportSection>
        <ReportSection title="Conclusion">
          {field("conclusion", "Conclusion text", { multiline: true })}
        </ReportSection>
        <ReportSection title="Appendix — Weighted assessment score" count={data.criteria?.length}>
          {field("scoreIntro", "Appendix introduction", { multiline: true })}
          {!disabled && !data.criteria?.length && (
            <button type="button" className="topbar-btn ghost" onClick={() => set("criteria", SCORE_CRITERIA.map(row => ({ ...row })))}>
              Load the four assessment criteria
            </button>
          )}
          {rows("criteria", "Assessment criteria", "Add criterion", { name: "", weight: "", score: "" }, (_, cell) => (
            <>
              {cell("name", "Criterion")}
              {cell("weight", "Weight (%)", { type: "number", min: 0, max: 100, step: "any" })}
              {cell("score", "Score (%)", { type: "number", min: 0, max: 100, step: "any" })}
            </>
          ))}
          {data.criteria?.length > 0 && (
            <p>{score === null ? "Enter all scores and weights totalling 100% to calculate the overall result." : `Overall result: ${score.toFixed(1)} out of 100`}</p>
          )}
          {!disabled && !data.scoreDetails?.length && (
            <button type="button" className="topbar-btn ghost" onClick={() => set("scoreDetails", SCORE_SECTIONS.map(section => ({ ...section })))}>
              Load the standard scoring breakdown
            </button>
          )}
          {rows("scoreDetails", "Scoring breakdown", "Add scoring subsection", EMPTY_SECTION, subsection)}
        </ReportSection>
      </div>
    </details>
  );
}
