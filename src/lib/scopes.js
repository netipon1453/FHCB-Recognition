// หน้าที่ของไฟล์นี้ รวมรายการขอบข่ายการรับรอง และหาว่าใบสมัครหนึ่งขอขอบข่ายใด
// The scopes of halal certification an application can ask for. A normal application chooses them in Form 6; the Europe-wide
// shortcut on Form 1 skips Form 6, so it chooses them on Form 1. certificate_snapshot() in supabase-schema.sql and
// supabase/functions/create-charge/index.ts follow the same rule; keep them in step.

export const SCOPES = [
  "Food",
  "Beverages",
  "Chemical Products",
  "Biological Products (including Microbiological Products)",
  "Cosmetics",
  "Pharmaceuticals",
  "Health Supplements",
  "Slaughterhouses",
  "Animal Products",
  "Others",
];

export const SCOPE_OPTIONS = SCOPES.map(scope => [scope, scope]);

const list = value => (Array.isArray(value) ? value.filter(Boolean) : []);

export function applicationScopes(form1, form6) {
  if (list(form6?.scopeOfActivities).length) return { scopes: list(form6.scopeOfActivities), otherScope: form6.otherScope ?? "" };
  if (form1?.europeWideRecognition === true) return { scopes: list(form1.europeScopes), otherScope: form1.europeOtherScope ?? "" };
  return { scopes: [], otherScope: "" };
}

// What still stops the Europe-wide shortcut from being paid for. Empty when it is complete.
export function europeScopeProblems(form1) {
  const scopes = list(form1?.europeScopes);
  if (!scopes.length) return ["Form 1, Europe-wide recognition: choose at least one scope."];
  if (scopes.includes("Others") && !String(form1.europeOtherScope ?? "").trim()) return ["Form 1, Europe-wide recognition: specify the other scope."];
  return [];
}
