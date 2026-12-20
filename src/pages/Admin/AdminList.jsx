// หน้าที่ของไฟล์นี้ แสดงคิวงานเดียวของใบสมัครทั้งหมด แบ่งตามว่าใครต้องลงมือ แล้วเปิดรายละเอียด
import { STATUS_LABEL } from "../../lib/adminApi";
import { onsiteStage } from "../../lib/onsite";
import { OWNER_FILTERS, byOwner } from "../../lib/team";
import { BUCKETS, countBuckets, queueRows } from "../../lib/workQueue";
import { AppTable } from "./AdminParts";

const STATUS_OPTIONS = ["pending", "correction", "onsite", "onsite_failed", "approved", "rejected"];

const EMPTY = {
  action: "All caught up. Nothing is waiting for you.",
  waiting: "Nothing is waiting for an applicant or a visit.",
  finished: "No application has been decided yet.",
  all: "No applications found",
};

// filter ({ bucket, status, owner, search }) is kept by Admin, so coming back from an application shows the same list.
export default function AdminList({ apps, filter, onFilter, onView, myId, showOwners }) {
  const owner = showOwners ? filter.owner : "";
  const owned = byOwner(apps, owner, myId);
  const counts = countBuckets(owned, onsiteStage);
  const visible = queueRows(owned, filter, onsiteStage);
  const filtering = owner || filter.status || filter.search.trim();

  return (
    <div className="view-panel active">
      <div className="queue-chips" role="group" aria-label="Which applications to show">
        {BUCKETS.map(bucket => (
          <button
            key={bucket.key}
            type="button"
            className={`queue-chip${filter.bucket === bucket.key ? " active" : ""}`}
            aria-pressed={filter.bucket === bucket.key}
            onClick={() => onFilter({ ...filter, bucket: bucket.key, status: "" })}
          >
            {bucket.label} <span>{counts[bucket.key]}</span>
          </button>
        ))}
      </div>

      <div className="tbl-card">
        <div className="tbl-card-header">
          <h3>{BUCKETS.find(bucket => bucket.key === filter.bucket).label}</h3>
          <div className="tbl-filters">
            {showOwners && (
              <select aria-label="Looked after by" value={filter.owner} onChange={event => onFilter({ ...filter, owner: event.target.value })}>
                {OWNER_FILTERS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <select aria-label="Status" value={filter.status} onChange={event => onFilter({ ...filter, status: event.target.value })}>
              <option value="">Every status</option>
              {STATUS_OPTIONS.map(status => (
                <option key={status} value={status}>
                  {STATUS_LABEL[status]}
                </option>
              ))}
            </select>
            <input type="text" placeholder="🔍 Name, reference, country…" value={filter.search} onChange={event => onFilter({ ...filter, search: event.target.value })} />
          </div>
        </div>
        <AppTable apps={visible} onView={onView} showOwners={showOwners} myId={myId} empty={filtering ? "No applications match this filter." : EMPTY[filter.bucket]} />
      </div>
    </div>
  );
}
