// หน้าที่ของไฟล์นี้ จัดทางเข้าสำหรับสำรอง กู้คืน และล้างข้อมูลของแอดมิน
import { useState } from "react";
import AdminBackup from "./AdminBackup";
import AdminDatabase from "./AdminDatabase";

// Admin > Database management: backup and restore, and editing table rows.
export default function AdminData({ onDone }) {
  const [tab, setTab] = useState("backup");
  return (
    <div>
      <div className="detail-tabs" style={{ marginBottom: 14 }}>
        <button className={`detail-tab${tab === "backup" ? " active" : ""}`} onClick={() => setTab("backup")}>
          💾 Backup &amp; restore
        </button>
        <button className={`detail-tab${tab === "tables" ? " active" : ""}`} onClick={() => setTab("tables")}>
          🗄️ Edit tables
        </button>
      </div>
      {tab === "backup" && <AdminBackup onDone={onDone} />}
      {tab === "tables" && <AdminDatabase />}
    </div>
  );
}
