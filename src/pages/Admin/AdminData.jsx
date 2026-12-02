// หน้าที่ของไฟล์นี้ จัดทางเข้าสำหรับสำรอง กู้คืน และล้างข้อมูลของแอดมิน
import { useState } from "react";
import AdminBackup from "./AdminBackup";
import AdminDataReset from "./AdminDataReset";

// Admin > Data management: backup and restore on one tab, permanent deletion on the other.
export default function AdminData({ apps, onDone }) {
  const [tab, setTab] = useState("backup");
  return (
    <div>
      <div className="detail-tabs" style={{ marginBottom: 14 }}>
        <button className={`detail-tab${tab === "backup" ? " active" : ""}`} onClick={() => setTab("backup")}>
          💾 Backup &amp; restore
        </button>
        <button className={`detail-tab${tab === "delete" ? " active" : ""}`} onClick={() => setTab("delete")}>
          🗑️ Delete data
        </button>
      </div>
      {tab === "backup" ? <AdminBackup onDone={onDone} /> : <AdminDataReset apps={apps} onDone={onDone} />}
    </div>
  );
}
