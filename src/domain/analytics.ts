import { AS_OF } from "./data.js";
import { matchJob } from "./recruit.js";
import { JOBS } from "./data.js";
import type { Attrition, Burnout, Candidate, Employee, Workspace } from "./types.js";

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
export const isActive = (c: Candidate) => c.stage !== "rejected" && c.stage !== "hired";

export function attendanceRate(emps: Employee[], dayIndex: number): number {
  let ok = 0, due = 0;
  for (const e of emps) { const d = e.days[dayIndex]; if (!d || d.status === "leave") continue; due++; if (d.status !== "absent") ok++; }
  return due ? round1((ok / due) * 100) : 0;
}

export function burnout(e: Employee): Burnout {
  const base = { employeeId: e.id, name: e.name, dept: e.dept };
  const recent = e.days.slice(-10); const worked = recent.filter((d) => d.hours > 0);
  const avgHours = round1(avg(worked.map((d) => d.hours)));
  const overtimeDays = worked.filter((d) => d.hours > 9).length, lateNightDays = worked.filter((d) => d.lateNight).length, leaveDays = recent.filter((d) => d.status === "leave").length;
  if (!e.consent) return { ...base, avgHours: 0, overtimeDays: 0, lateNightDays: 0, leaveDays: 0, score: 0, level: "no-consent" };
  const score = Math.round(clamp(Math.max(0, avgHours - 8) * 18 + lateNightDays * 7 + overtimeDays * 4 - leaveDays * 3));
  return { ...base, avgHours, overtimeDays, lateNightDays, leaveDays, score, level: score >= 60 ? "high" : score >= 35 ? "medium" : "low" };
}

export function attrition(e: Employee): Attrition {
  const reasons: string[] = []; let s = 10;
  const tenureYears = (Date.parse(AS_OF) - Date.parse(e.joined)) / 31557600000;
  if (tenureYears < 1) { s += 20; reasons.push("Less than a year of tenure"); }
  if (e.rating <= 3) { s += 25; reasons.push(`Low performance rating (${e.rating})`); }
  const absences = e.days.filter((d) => d.status === "absent").length;
  if (absences >= 2) { s += 15; reasons.push(`${absences} unplanned absences in 14 days`); }
  const b = burnout(e);
  if (b.level === "high") { s += 25; reasons.push("High burnout signal"); } else if (b.level === "medium") { s += 10; reasons.push("Elevated workload"); }
  const score = clamp(s);
  return { employeeId: e.id, name: e.name, dept: e.dept, score, level: score >= 55 ? "high" : score >= 35 ? "medium" : "low", reasons };
}

export function rankedCandidates(cands: Candidate[]) {
  return cands.map((c) => { const job = JOBS.find((j) => j.id === c.jobId)!; return { ...c, jobTitle: job.title, match: matchJob(c.resume, job) }; }).sort((a, b) => b.match.score - a.match.score || a.name.localeCompare(b.name));
}

export function dashboard(ws: Workspace, cands: Candidate[]) {
  const active = cands.filter(isActive); const scored = active.map((c) => matchJob(c.resume, JOBS.find((j) => j.id === c.jobId)!).score);
  const last = ws.employees[0].days.length - 1;
  const burn = ws.employees.map(burnout); const flagged = burn.filter((b) => b.level === "high");
  const trend = ws.employees[0].days.map((d, i) => ({ date: d.date, value: Math.round(avg(ws.employees.map((e) => e.days[i]).filter((x) => x.hours > 0).map((x) => x.focus))) }));
  const top = [...burn].filter((b) => b.level !== "no-consent").sort((a, b) => b.score - a.score)[0];
  const insight = top && top.score >= 35 ? `${top.name} (${top.dept}) averages ${top.avgHours} h per day with ${top.lateNightDays} late-night days in the last 10 working days. Consider moving some of their work to a teammate with lighter load.`
    : "No workload hotspots in the last 10 working days.";
  const bestCand = rankedCandidates(active)[0];
  const rate = attendanceRate(ws.employees, last), prev = attendanceRate(ws.employees, last - 1);
  const table = ws.employees.map((e) => { const d = e.days[last]; const b = burnout(e); return { id: e.id, name: e.name, dept: e.dept, attendance: d.status, focus: d.focus, workload: b.level === "no-consent" ? "No consent" : b.level === "high" ? "Overloaded" : b.level === "medium" ? "Elevated" : "Normal" }; });
  return {
    kpis: { activeCandidates: active.length, avgAiScore: scored.length ? Math.round(avg(scored)) : 0, attendanceRate: rate, attendanceDelta: round1(rate - prev), burnoutAlerts: flagged.length },
    insight, trend, table,
    logs: [
      ...(flagged[0] ? [{ level: "warn", text: `Burnout warning raised for ${flagged[0].name} (${flagged[0].dept})` }] : []),
      ...(bestCand ? [{ level: "ok", text: `Top candidate: ${bestCand.name}, ${bestCand.match.score}% match for ${bestCand.jobTitle}` }] : []),
      { level: "info", text: `Sample dataset loaded: ${ws.employees.length} employees, ${cands.length} candidates` },
    ],
  };
}

export const onboardingTasks = ["Sign employment documents", "Issue laptop and accounts", "Assign a buddy", "Complete security training", "Set 30-day goals", "First 1:1 with manager"] as const;
