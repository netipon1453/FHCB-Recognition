// หน้าที่ของไฟล์นี้ โหลดรายชื่อแอดมินและการมอบหมายใบสมัครสำหรับหน้าแอดมิน
import { useCallback, useEffect, useState } from "react";
import { fetchAssignments, listAdmins } from "../../lib/admins";

// Read again whenever the applications are reloaded (every minute and after each change), so another administrator's assignment shows up.
export function useTeam(apps) {
  const [state, setState] = useState({ admins: [], assignments: {}, since: {}, unavailable: false, loading: true });

  const reload = useCallback(async () => {
    const [list, owners] = await Promise.all([listAdmins(), fetchAssignments()]);
    setState({ admins: list.admins, assignments: owners.assignments, since: owners.since, unavailable: list.unavailable || owners.unavailable, loading: false });
  }, []);

  useEffect(() => {
    reload().catch(error => console.error(error));
  }, [reload, apps]);

  return { ...state, reload };
}
