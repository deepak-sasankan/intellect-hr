import { attendanceRate, attrition, burnout, dashboard, isActive, rankedCandidates } from "./analytics.js";
import { AS_OF } from "./data.js";
import type { Candidate, Workspace } from "./types.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** CSV cell with formula-injection protection: cells starting with = + - @ are prefixed so spreadsheets do not execute them. */
export const csvCell = (v: string | number): string => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export const REPORT_KINDS = ["workforce", "recruitment", "attrition"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_FORMATS = ["csv", "md", "html"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

function table(kind: ReportKind, ws: Workspace, cands: Candidate[]): { title: string; head: string[]; rows: (string | number)[][]; summary: string[] } {
  if (kind === "recruitment") {
    const rows = rankedCandidates(cands).map((c) => [c.name, c.jobTitle, c.stage, c.match.score, c.match.years || "", c.match.missingRequired.join("; ")]);
    return { title: "Recruitment pipeline", head: ["Candidate", "Role", "Stage", "Match %", "Years", "Missing required skills"], rows, summary: [`${cands.filter(isActive).length} active of ${cands.length} candidates`] };
  }
  if (kind === "attrition") {
    const a = ws.employees.map(attrition).sort((x, y) => y.score - x.score);
    return { title: "Attrition risk (rule-based)", head: ["Employee", "Department", "Risk score", "Level", "Reasons"], rows: a.map((x) => [x.name, x.dept, x.score, x.level, x.reasons.join("; ")]), summary: [`${a.filter((x) => x.level === "high").length} high, ${a.filter((x) => x.level === "medium").length} medium`] };
  }
  const last = ws.employees[0].days.length - 1;
  const rows = ws.employees.map((e) => { const b = burnout(e); return [e.name, e.dept, e.title, e.rating, e.days.filter((d) => d.status === "absent").length, b.level === "no-consent" ? "no consent" : b.avgHours, b.level]; });
  return { title: "Workforce health", head: ["Employee", "Department", "Title", "Rating", "Absences (14d)", "Avg hours (10d)", "Burnout level"], rows, summary: [`Attendance on ${ws.employees[0].days[last].date}: ${attendanceRate(ws.employees, last)}%`, `Burnout alerts: ${dashboard(ws, cands).kpis.burnoutAlerts}`] };
}

export function report(kind: ReportKind, format: ReportFormat, ws: Workspace, cands: Candidate[]): { body: string; type: string; ext: string } {
  const t = table(kind, ws, cands); const head = `${t.title}: ${ws.name}`; const foot = `Generated from sample data as of ${AS_OF}.`;
  if (format === "csv") return { body: [t.head, ...t.rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n", type: "text/csv; charset=utf-8", ext: "csv" };
  if (format === "md") {
    const cell = (v: string | number) => String(v).replace(/\|/g, "\\|").replace(/\n/g, " ");
    return { body: `# ${head}\n\n${t.summary.map((s) => `- ${s}`).join("\n")}\n\n| ${t.head.join(" | ")} |\n| ${t.head.map(() => "---").join(" | ")} |\n${t.rows.map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n")}\n\n_${foot}_\n`, type: "text/markdown; charset=utf-8", ext: "md" };
  }
  return { body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(head)}</title><style>body{font:14px system-ui;margin:32px;color:#1b2420}h1{font-size:20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d7ddd9;padding:6px 10px;text-align:left}th{background:#f1f4f2}</style><h1>${esc(head)}</h1><ul>${t.summary.map((s) => `<li>${esc(s)}</li>`).join("")}</ul><table><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(String(c))}</td>`).join("")}</tr>`).join("")}</table><p><small>${esc(foot)}</small></p></html>`, type: "text/html; charset=utf-8", ext: "html" };
}
