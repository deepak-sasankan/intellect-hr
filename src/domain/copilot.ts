/** A rule-based assistant over the sample data. It matches intents by keyword; it does not call a language model. */
import { attendanceRate, attrition, burnout, isActive, rankedCandidates } from "./analytics.js";
import type { Candidate, Workspace } from "./types.js";

export interface CopilotAnswer { intent: string; answer: string; rows: string[][]; head: string[] }
export const MAX_QUESTION = 300;

export function ask(ws: Workspace, cands: Candidate[], q: unknown): CopilotAnswer {
  if (typeof q !== "string" || !q.trim()) throw new Error("ask a question");
  const text = q.trim(); if (text.length > MAX_QUESTION) throw new Error(`question is too long (maximum ${MAX_QUESTION} characters)`);
  const t = text.toLowerCase(); const has = (...w: string[]) => w.some((x) => t.includes(x));
  if (has("burnout", "overload", "overwork", "stress", "workload")) {
    const rows = ws.employees.map(burnout).filter((b) => b.level === "high" || b.level === "medium").sort((a, b) => b.score - a.score);
    return { intent: "burnout", head: ["Employee", "Department", "Avg hours", "Late-night days", "Risk"], rows: rows.map((b) => [b.name, b.dept, String(b.avgHours), String(b.lateNightDays), b.level]),
      answer: rows.length ? `${rows.length} employee${rows.length > 1 ? "s show" : " shows"} elevated workload in the last 10 working days.` : "Nobody shows elevated workload in the last 10 working days." };
  }
  if (has("attrition", "leaving", "quit", "resign", "retention", "flight")) {
    const rows = ws.employees.map(attrition).filter((a) => a.level !== "low").sort((a, b) => b.score - a.score);
    return { intent: "attrition", head: ["Employee", "Department", "Risk score", "Reasons"], rows: rows.map((a) => [a.name, a.dept, String(a.score), a.reasons.join("; ")]),
      answer: rows.length ? `${rows.length} employee${rows.length > 1 ? "s are" : " is"} above low attrition risk. This is a rule-based estimate, not a prediction model.` : "No employee is above low attrition risk." };
  }
  if (has("attendance", "absent", "absence", "late", "leave")) {
    const last = ws.employees[0].days.length - 1;
    const rows = ws.employees.map((e) => [e.name, String(e.days.filter((d) => d.status === "absent").length), String(e.days.filter((d) => d.late).length), String(e.days.filter((d) => d.status === "leave").length)]).filter((r) => r[1] !== "0" || Number(r[2]) >= 3).sort((a, b) => Number(b[1]) - Number(a[1]));
    return { intent: "attendance", head: ["Employee", "Absences", "Late arrivals", "Leave days"], rows, answer: `Attendance on the latest day is ${attendanceRate(ws.employees, last)}%. Employees with absences or three or more late arrivals in the last 14 working days are listed.` };
  }
  if (has("candidate", "hire", "hiring", "applicant", "recruit", "top")) {
    const rows = rankedCandidates(cands.filter(isActive)).slice(0, 5);
    return { intent: "candidates", head: ["Candidate", "Role", "Match", "Stage"], rows: rows.map((c) => [c.name, c.jobTitle, `${c.match.score}%`, c.stage]), answer: rows.length ? `Top ${rows.length} active candidates by keyword match.` : "There are no active candidates." };
  }
  if (has("headcount", "department", "team", "how many", "employees")) {
    const by = new Map<string, number>(); for (const e of ws.employees) by.set(e.dept, (by.get(e.dept) ?? 0) + 1);
    return { intent: "headcount", head: ["Department", "Employees"], rows: [...by].sort((a, b) => b[1] - a[1]).map(([d, n]) => [d, String(n)]), answer: `${ws.employees.length} employees in the sample for ${ws.name}.` };
  }
  return { intent: "help", head: [], rows: [], answer: "I can answer questions about burnout and workload, attrition risk, attendance, top candidates and headcount by department. Try: \"Who is at risk of burnout?\"" };
}
