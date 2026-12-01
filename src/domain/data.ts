/** Deterministic sample data: every workspace is generated from a seeded PRNG, so numbers are stable across runs and in tests. */
import type { Candidate, DayRec, DayStatus, Employee, Job, Stage, Workspace } from "./types.js";

export const AS_OF = "2026-11-30"; // the sample "today" (a Monday)

export function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function workdaysBack(asOf: string, n: number): string[] {
  const out: string[] = []; const d = new Date(asOf + "T00:00:00Z");
  while (out.length < n) { if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 1); }
  return out.reverse();
}

export const JOBS: Job[] = [
  { id: "job-fe", title: "Senior Frontend Engineer", dept: "Engineering", minYears: 5, required: ["javascript", "typescript", "react", "css"], nice: ["next.js", "testing", "accessibility", "graphql"], description: "Own the web client of our analytics product. Build accessible React and TypeScript interfaces, review code, and mentor two engineers." },
  { id: "job-be", title: "Backend Engineer", dept: "Engineering", minYears: 4, required: ["node.js", "sql", "rest", "docker"], nice: ["postgresql", "redis", "aws", "ci/cd"], description: "Design and run the REST services behind our HR platform. Strong SQL, containers, and an eye for reliability." },
  { id: "job-da", title: "People Analytics Analyst", dept: "People", minYears: 3, required: ["sql", "excel", "python", "statistics"], nice: ["tableau", "power bi", "forecasting"], description: "Turn attendance, attrition and hiring data into clear stories for leadership. Present findings to non-technical stakeholders." },
  { id: "job-hrbp", title: "HR Business Partner", dept: "People", minYears: 6, required: ["recruitment", "employee relations", "onboarding", "hris"], nice: ["payroll", "talent management", "coaching"], description: "Partner with engineering leadership on hiring, onboarding and performance. Collaborative, discreet, and comfortable with data." },
];

const FIRST = ["Ananya", "Arjun", "Meera", "Sanjay", "Priya", "Rohan", "Divya", "Karthik", "Neha", "Vikram", "Aisha", "Rahul", "Sneha", "Imran", "Lakshmi", "Nikhil", "Fatima", "Suresh", "Pooja", "Aditya", "Maya", "Harish", "Tara", "Omar", "Revathi", "Kabir", "Ishita", "Joseph", "Anjali", "Daniel", "Sofia", "Lucas", "Emma", "Noah", "Olivia", "Mateo", "Hannah", "Felix", "Chloe", "Leon"];
const LAST = ["Nair", "Menon", "Pillai", "Sharma", "Iyer", "Reddy", "Khan", "Das", "Varma", "Joshi", "Kapoor", "Thomas", "George", "Patel", "Rao", "Bose", "Mehta", "Singh", "Fernandes", "Kurian", "Walker", "Moreau", "Schmidt", "Rossi", "Silva"];
const DEPTS: [string, string[]][] = [["Engineering", ["Software Engineer", "Senior Engineer", "QA Engineer"]], ["Design", ["Product Designer", "UX Researcher"]], ["People", ["HR Executive", "Talent Partner"]], ["Finance", ["Accountant", "Finance Analyst"]], ["Sales", ["Account Executive", "Sales Operations"]], ["Operations", ["Operations Lead", "Support Specialist"]]];

const SKILLSETS: Record<string, string[]> = {
  "job-fe": ["javascript", "typescript", "react", "css", "html", "next.js", "testing", "accessibility", "graphql", "git"],
  "job-be": ["node.js", "sql", "rest", "docker", "postgresql", "redis", "aws", "ci/cd", "git", "linux"],
  "job-da": ["sql", "excel", "python", "statistics", "tableau", "power bi", "forecasting", "reporting"],
  "job-hrbp": ["recruitment", "employee relations", "onboarding", "hris", "payroll", "talent management", "coaching", "compliance"],
};
const JOB_IDS = Object.keys(SKILLSETS);

function makeDays(r: () => number, dates: string[], p: { hours: number; late: number; night: number; leave: number; absent: number; remote: number }): DayRec[] {
  return dates.map((date) => {
    const x = r(); let status: DayStatus = "present";
    if (x < p.absent) status = "absent"; else if (x < p.absent + p.leave) status = "leave"; else if (x < p.absent + p.leave + p.remote) status = "remote";
    const worked = status === "present" || status === "remote";
    const hours = worked ? Math.round((p.hours + (r() - 0.5) * 1.6) * 10) / 10 : 0;
    return { date, status, hours, late: worked && r() < p.late, lateNight: worked && r() < p.night, focus: worked ? Math.round(Math.max(35, Math.min(99, 88 - Math.max(0, hours - 8.5) * 9 + (r() - 0.5) * 14))) : 0 };
  });
}

function makeResume(name: string, jobId: string, r: () => number): string {
  const pool = SKILLSETS[jobId]; const job = JOBS.find((j) => j.id === jobId)!;
  const n = 3 + Math.floor(r() * (pool.length - 2));
  const skills = [...pool].sort(() => r() - 0.5).slice(0, n);
  const years = 1 + Math.floor(r() * 11);
  const soft = ["Presented quarterly results to stakeholders", "Mentored two junior colleagues", "Wrote internal documentation and run-books", "Led a cross-team collaboration on a shared roadmap", "Took ownership of a delayed delivery and shipped it", "Contributed to open source in spare time"];
  const picked = soft.filter(() => r() < 0.4);
  return `${name}\n${years} years of experience as ${job.title.toLowerCase()}.\nSkills: ${skills.join(", ")}.\n${picked.join(". ")}${picked.length ? "." : ""}`;
}

interface Spec { id: string; name: string; segment: string; region: string; fte: number; departments: number; employees: number; candidates: number }
const SPECS: Spec[] = [
  { id: "apac-hq", name: "Meridian APAC HQ", segment: "Corporate segment", region: "Asia Pacific", fte: 4800, departments: 12, employees: 18, candidates: 14 },
  { id: "americas", name: "Meridian Americas", segment: "Subsidiary segment", region: "Americas", fte: 12400, departments: 16, employees: 14, candidates: 10 },
  { id: "europe", name: "Meridian Europe", segment: "Subsidiary segment", region: "Europe", fte: 6800, departments: 14, employees: 12, candidates: 9 },
  { id: "sandbox", name: "Global Sandbox", segment: "Evaluation segment", region: "Global", fte: 120, departments: 3, employees: 6, candidates: 4 },
];

function build(spec: Spec): Workspace {
  const r = rng(spec.id); const dates = workdaysBack(AS_OF, 14); const used = new Set<string>();
  const nameOf = () => { for (;;) { const n = `${FIRST[Math.floor(r() * FIRST.length)]} ${LAST[Math.floor(r() * LAST.length)]}`; if (!used.has(n)) { used.add(n); return n; } } };
  const employees: Employee[] = Array.from({ length: spec.employees }, (_, i) => {
    const [dept, titles] = DEPTS[i % DEPTS.length]; const heavy = i % 5 === 1;
    const joinedDaysAgo = i === spec.employees - 1 ? 12 : i === spec.employees - 2 ? 40 : 200 + Math.floor(r() * 2400);
    const j = new Date(AS_OF + "T00:00:00Z"); j.setUTCDate(j.getUTCDate() - joinedDaysAgo);
    return { id: `${spec.id}-e${String(i + 1).padStart(2, "0")}`, name: nameOf(), dept, title: titles[Math.floor(r() * titles.length)], joined: j.toISOString().slice(0, 10), rating: Math.round((2.4 + r() * 2.6) * 10) / 10, consent: i % 9 !== 8,
      days: makeDays(r, dates, heavy ? { hours: 10.2, late: 0.05, night: 0.45, leave: 0.03, absent: 0.02, remote: 0.1 } : { hours: 8.1, late: 0.12, night: 0.05, leave: 0.07, absent: 0.03, remote: 0.25 }) };
  });
  const stages: Stage[] = ["applied", "applied", "screening", "screening", "interview", "offer", "rejected"];
  const candidates: Candidate[] = Array.from({ length: spec.candidates }, (_, i) => {
    const jobId = JOB_IDS[i % JOB_IDS.length]; const name = nameOf();
    return { id: `${spec.id}-c${String(i + 1).padStart(2, "0")}`, name, jobId, resume: makeResume(name, jobId, r), stage: stages[Math.floor(r() * stages.length)], addedAt: AS_OF };
  });
  return { id: spec.id, name: spec.name, segment: spec.segment, region: spec.region, fte: spec.fte, departments: spec.departments, employees, candidates };
}

export const WORKSPACES: Workspace[] = SPECS.map(build);
export const workspaceById = (id: string) => WORKSPACES.find((w) => w.id === id);
