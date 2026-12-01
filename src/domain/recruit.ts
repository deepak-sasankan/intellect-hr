/** Resume parsing and ranking. Deterministic keyword matching, not a language model: it never reads names, gender, age or photos. */
import type { Job, Match, Scorecard } from "./types.js";

export const MAX_RESUME = 20000;
export const MIN_RESUME = 40;

const ALIASES: Record<string, string[]> = {
  javascript: ["javascript", "js", "ecmascript"], typescript: ["typescript", "ts"], react: ["react", "react.js", "reactjs"], css: ["css", "css3", "tailwind"], html: ["html", "html5"],
  "next.js": ["next.js", "nextjs"], testing: ["testing", "jest", "cypress", "unit tests", "playwright"], accessibility: ["accessibility", "a11y", "wcag"], graphql: ["graphql"], git: ["git", "github"],
  "node.js": ["node.js", "nodejs", "node"], sql: ["sql", "mysql", "t-sql"], rest: ["rest", "rest api", "restful", "rest apis"], docker: ["docker", "containers", "kubernetes"],
  postgresql: ["postgresql", "postgres"], redis: ["redis"], aws: ["aws", "amazon web services"], "ci/cd": ["ci/cd", "cicd", "continuous integration"], linux: ["linux"],
  excel: ["excel", "spreadsheets"], python: ["python", "pandas"], statistics: ["statistics", "statistical analysis", "regression"], tableau: ["tableau"], "power bi": ["power bi", "powerbi"], forecasting: ["forecasting"], reporting: ["reporting", "dashboards"],
  recruitment: ["recruitment", "recruiting", "talent acquisition", "hiring"], "employee relations": ["employee relations", "grievance handling"], onboarding: ["onboarding", "induction"], hris: ["hris", "hrms", "workday", "bamboohr"],
  payroll: ["payroll"], "talent management": ["talent management", "succession planning"], coaching: ["coaching", "mentoring"], compliance: ["compliance", "labour law", "labor law"],
};
export const SKILLS = Object.keys(ALIASES);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const RES = Object.fromEntries(SKILLS.map((k) => [k, new RegExp(`(?<![a-z0-9+#.])(?:${ALIASES[k].map(esc).join("|")})(?![a-z0-9+#]|\\.[a-z])`, "i")]));

export function extractSkills(text: string): string[] { return SKILLS.filter((s) => RES[s].test(text)); }
export function extractYears(text: string): number {
  let best = 0; const re = /(?<![\d.])(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) best = Math.max(best, Number(m[1]));
  return Math.min(best, 45);
}

export function validateResume(text: unknown): string {
  if (typeof text !== "string") throw new Error("resume must be text");
  const t = text.replace(/\r\n/g, "\n").trim();
  if (t.length < MIN_RESUME) throw new Error(`resume is too short (minimum ${MIN_RESUME} characters)`);
  if (t.length > MAX_RESUME) throw new Error(`resume is too long (maximum ${MAX_RESUME} characters)`);
  return t;
}

export function matchJob(resume: string, job: Job): Match {
  const skills = extractSkills(resume); const years = extractYears(resume);
  const have = (list: string[]) => list.filter((s) => skills.includes(s)).length;
  const req = job.required.length ? have(job.required) / job.required.length : 1;
  const nice = job.nice.length ? have(job.nice) / job.nice.length : 0;
  const exp = job.minYears > 0 ? Math.min(years / job.minYears, 1) : 1;
  return { skills, years, missingRequired: job.required.filter((s) => !skills.includes(s)), score: Math.round((req * 0.7 + nice * 0.1 + exp * 0.2) * 100) };
}

const COMM = /\b(present(?:ed|ing)?|mentor(?:ed|ing)?|wrote|documentation|stakeholders?|communicat\w*|workshops?|training|speaker|published)\b/gi;
const CULT = /\b(collaborat\w*|ownership|owned|open[- ]source|learn(?:ed|ing)?|cross[- ]team|volunteer\w*|feedback|team)\b/gi;
const hits = (t: string, re: RegExp) => new Set((t.match(re) ?? []).map((x) => x.toLowerCase())).size;

export function scorecard(resume: string, job: Job): Scorecard {
  const m = matchJob(resume, job);
  const req = job.required.length ? (job.required.length - m.missingRequired.length) / job.required.length : 1;
  const technical = Math.round(req * 100);
  const comm = hits(resume, COMM), cult = hits(resume, CULT);
  const communication = Math.min(100, 35 + comm * 16), culture = Math.min(100, 35 + cult * 16);
  const overall = Math.round(technical * 0.5 + communication * 0.2 + culture * 0.15 + Math.min(m.years / Math.max(job.minYears, 1), 1) * 100 * 0.15);
  const evidence = [
    m.skills.length ? `Skills found: ${m.skills.join(", ")}` : "No recognised skills found in the text",
    m.missingRequired.length ? `Missing required: ${m.missingRequired.join(", ")}` : "All required skills present",
    `Experience stated: ${m.years || "not stated"}${m.years ? " years" : ""} (role asks for ${job.minYears}+)`,
    `Communication signals: ${comm}; collaboration signals: ${cult}`,
  ];
  return { technical, communication, culture, overall, recommendation: overall >= 75 ? "Hire" : overall >= 55 ? "Consider" : "No hire", evidence,
    notice: "Heuristic keyword score for triage only. It reads skills and experience statements, not names or personal attributes. A person must make the hiring decision." };
}
