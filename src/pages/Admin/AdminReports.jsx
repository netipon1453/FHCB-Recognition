// หน้าที่ของไฟล์นี้ แสดงภาพรวมและสถิติของใบสมัครตามปีและประเทศ พร้อมส่งออกรายการเป็น Excel หรือ CSV
import { useMemo, useState } from "react";
import { countriesOf, duration, monthOf, summarize, yearsOf } from "../../lib/analytics";
import { adminLabel } from "../../lib/team";
import { MONTHS } from "./AdminParts";
import "./AdminReports.css";

const number = new Intl.NumberFormat("en-GB");
const money = ({ currency, value }) => `${currency} ${value.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
const percent = (count, total) => (total ? Math.round((count / total) * 100) : 0);

function Card({ title, note, action, size, children }) {
  return (
    <section className={`analytics-card${size ? ` analytics-${size}` : ""}`}>
      <header>
        <div>
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

// One row per group: the name, a bar for its size, the number. The text carries everything; the bar is only the picture of it.
function Bars({ rows, total, empty }) {
  if (!total) return <p className="analytics-empty">{empty}</p>;
  const peak = Math.max(1, ...rows.map(row => row.count));
  return (
    <ul className="analytics-rows">
      {rows.map(row => (
        <li key={row.key ?? row.label} title={`${row.label}: ${row.count} of ${total} (${percent(row.count, total)}%)`}>
          <span className="analytics-row-name">{row.label}</span>
          <strong>{number.format(row.count)}</strong>
          <small>{percent(row.count, total)}%</small>
          <span className="analytics-track" aria-hidden="true">
            <span className={`analytics-fill${row.key ? ` is-${row.key}` : ""}`} style={{ width: `${(row.count / peak) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Monthly({ months, year, asTable }) {
  const peak = Math.max(1, ...months.flatMap(month => [month.received, month.decided]));
  if (asTable) {
    return (
      <div className="analytics-scroll">
        <table className="analytics-table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Received</th>
              <th scope="col">Decided</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month, index) => (
              <tr key={MONTHS[index]}>
                <th scope="row">{MONTHS[index]}</th>
                <td>{month.received}</td>
                <td>{month.decided}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      <ul className="analytics-legend">
        <li><span className="analytics-key is-received" aria-hidden="true" />Received</li>
        <li><span className="analytics-key is-decided" aria-hidden="true" />Decided</li>
      </ul>
      <div className="analytics-scroll">
        <ol className="analytics-chart" aria-label={`Applications received and decided each month of ${year}`}>
          {months.map((month, index) => (
            <li key={MONTHS[index]} tabIndex={0} aria-label={`${MONTHS[index]}: ${month.received} received, ${month.decided} decided`}>
              <div className="analytics-slot" aria-hidden="true">
                {["received", "decided"].map(series => (
                  <span key={series} className={`analytics-column is-${series}`} style={{ height: `${(month[series] / peak) * 100}%` }}>
                    {month[series] > 0 && <b>{month[series]}</b>}
                  </span>
                ))}
              </div>
              <span aria-hidden="true">{MONTHS[index]}</span>
              <div className="analytics-tip" aria-hidden="true">
                <strong>{MONTHS[index]} {year}</strong>
                <span>Received {month.received}</span>
                <span>Decided {month.decided}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

export default function AdminReports({ apps, admins = [], onExport }) {
  const currentYear = monthOf(Date.now()).year;
  const [year, setYear] = useState(currentYear);
  const [country, setCountry] = useState("");
  const [asTable, setAsTable] = useState(false);
  const years = useMemo(() => yearsOf(apps, currentYear), [apps, currentYear]);
  const countries = useMemo(() => countriesOf(apps), [apps]);
  const report = useMemo(() => summarize(apps, { year, country, admins }), [apps, year, country, admins]);
  const { total, previous, fees, paid, approved, decided, approvalRate, averageDecisionMs, timed, onsite } = report;
  const change = total - previous;
  const scope = `${year}${country ? ` · ${country}` : ""}`;
  const none = `No applications were submitted in ${scope}.`;
  const names = new Map(admins.map(admin => [admin.user_id, adminLabel(admin)]));

  const metrics = [
    ["Applications received", number.format(total), previous ? `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)} compared with ${year - 1}` : `Submitted in ${scope}`],
    ["Fees collected", fees.length ? money(fees[0]) : "—", [`${paid} paid application${paid === 1 ? "" : "s"}`, ...fees.slice(1).map(money)].join(" · ")],
    ["Approval rate", approvalRate === null ? "—" : `${approvalRate}%`, `${approved} approved of ${decided} decided`],
    ["Average time to decision", duration(averageDecisionMs), `From payment to decision · ${timed} case${timed === 1 ? "" : "s"}`],
  ];

  return (
    <div className="view-panel active analytics-page">
      <div className="analytics-toolbar">
        <div className="analytics-filters">
          <label>
            Submission year
            <select value={year} onChange={event => setYear(Number(event.target.value))}>
              {years.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>
            Country
            <select value={country} onChange={event => setCountry(event.target.value)}>
              <option value="">All countries</option>
              {countries.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        </div>
        <div className="analytics-exports">
          <button type="button" className="topbar-btn primary" onClick={() => onExport(report.selected, "xlsx", `${year} · ${country || "All countries"}`)} disabled={!total}>
            Export Excel ({total})
          </button>
          <button type="button" className="topbar-btn ghost" onClick={() => onExport(report.selected, "csv")} disabled={!total} title="Plain text, for importing into other systems">
            CSV
          </button>
        </div>
      </div>

      <dl className="analytics-metrics">
        {metrics.map(([label, value, detail]) => (
          <div className="analytics-metric" key={label}>
            <dt>{label}</dt>
            <dd className="analytics-value">{value}</dd>
            <dd className="analytics-detail">{detail}</dd>
          </div>
        ))}
      </dl>

      <div className="analytics-grid">
        <Card
          title="Month by month"
          note={`Applications received and decisions made in ${year}`}
          size="main"
          action={
            <button type="button" className="topbar-btn ghost" aria-pressed={asTable} onClick={() => setAsTable(value => !value)}>
              {asTable ? "Show chart" : "Show table"}
            </button>
          }
        >
          <Monthly months={report.months} year={year} asTable={asTable} />
        </Card>

        <Card title="Where applications stand" note="Current status">
          <Bars rows={report.status} total={total} empty={none} />
        </Card>

        <Card title="Countries" note="Where the applicants are">
          <Bars rows={report.countries} total={total} empty={none} />
        </Card>

        <Card title="Organisation types" note="As stated on Form 1">
          <Bars rows={report.types} total={total} empty={none} />
        </Card>

        <Card title="On-site assessment" note={`${onsite.entered} of ${total} reached this stage`}>
          <Bars
            rows={[
              { label: "Passed", count: onsite.passed },
              { label: "Not passed", count: onsite.failed },
              { label: "In progress", count: onsite.open },
              ...(onsite.closed ? [{ label: "Closed without a result", count: onsite.closed }] : []),
            ]}
            total={onsite.entered}
            empty="No application reached the on-site stage."
          />
        </Card>

        {report.workload.length > 0 && (
          <Card title="By administrator" note="Who looks after the applications of this selection" size="wide">
            <div className="analytics-scroll">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th scope="col">Administrator</th>
                    <th scope="col">Open</th>
                    <th scope="col">Finished</th>
                    <th scope="col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.workload.map(row => (
                    <tr key={row.id ?? "nobody"}>
                      <th scope="row">{row.id ? names.get(row.id) : "Not assigned"}</th>
                      <td>{row.open}</td>
                      <td>{row.finished}</td>
                      <td>{row.open + row.finished}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
