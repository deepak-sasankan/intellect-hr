import { test } from "node:test";
import assert from "node:assert/strict";
import { AS_OF, JOBS, WORKSPACES, rng, workdaysBack } from "../src/domain/data.js";
import { attendanceRate, attrition, burnout, dashboard } from "../src/domain/analytics.js";
import { extractSkills, extractYears, matchJob, scorecard, validateResume } from "../src/domain/recruit.js";
import { ask } from "../src/domain/copilot.js";
import { csvCell, report } from "../src/domain/reports.js";

const ws = WORKSPACES[0];
const job = (id: string) => JOBS.find((j) => j.id === id)!;

test("sample data is deterministic and well formed", () => {
  assert.equal(rng("a")(), rng("a")()); assert.notEqual(rng("a")(), rng("b")());
  const d = workdaysBack(AS_OF, 14); assert.equal(d.length, 14); assert.equal(d[13], AS_OF);
  for (const x of d) assert.ok(![0, 6].includes(new Date(x + "T00:00:00Z").getUTCDay()));
  for (const w of WORKSPACES) { assert.equal(new Set(w.employees.map((e) => e.name)).size + 0, w.employees.length); assert.ok(w.employees.every((e) => e.days.length === 14)); }
  assert.equal(new Set([...ws.employees.map((e) => e.id), ...ws.candidates.map((c) => c.id)]).size, ws.employees.length + ws.candidates.length);
});

test("skill extraction handles punctuation, aliases and false positives", () => {
  assert.deepEqual(extractSkills("Built apps in Node.js and C++ with Docker, CI/CD, REST APIs").sort(), ["ci/cd", "docker", "node.js", "rest"]);
  assert.ok(extractSkills("expert in JavaScript").includes("javascript"));
  assert.ok(!extractSkills("JavaScript only").includes("typescript"));
  assert.ok(!extractSkills("I like forest walks and reactive streams").includes("rest"), "rest inside a word must not match");
  assert.ok(!extractSkills("sqlite and nosql").includes("sql"), "sql inside a word must not match");
  assert.ok(extractSkills("Used React.js and Next.js").includes("react") && extractSkills("Used React.js and Next.js").includes("next.js"));
  assert.ok(extractSkills("TypeScript, JS").includes("javascript"));
  assert.equal(extractYears("8 years and 12+ yrs total"), 12); assert.equal(extractYears("no numbers"), 0); assert.equal(extractYears("999 years"), 0, "3-digit numbers are not years"); assert.equal(extractYears("3.5 years of work"), 3.5); assert.equal(extractYears("founded in 2019 years ago"), 0); assert.equal(extractYears("70 years"), 45, "capped");
});

test("resume validation", () => {
  assert.throws(() => validateResume("short"), /too short/); assert.throws(() => validateResume("x".repeat(20001)), /too long/); assert.throws(() => validateResume(5), /text/);
  assert.equal(validateResume("  " + "a".repeat(50) + "\r\nb  "), "a".repeat(50) + "\nb");
});

test("matching: full match scores high, empty resume scores zero, scores stay in 0..100", () => {
  const full = `10 years. ${job("job-fe").required.concat(job("job-fe").nice).join(", ")}`;
  assert.equal(matchJob(full, job("job-fe")).score, 100);
  const none = matchJob("Chef with ten years of kitchen experience and many recipes", job("job-fe")); assert.equal(none.score, 0); assert.equal(none.missingRequired.length, 4);
  for (const c of ws.candidates) { const s = matchJob(c.resume, job(c.jobId)).score; assert.ok(s >= 0 && s <= 100); }
});

test("scorecard recommendations follow thresholds and carry the human-review notice", () => {
  const strong = scorecard(`12 years. ${job("job-fe").required.concat(job("job-fe").nice).join(", ")}. Mentored juniors, presented to stakeholders, wrote documentation, collaborative cross-team ownership, open source, learning, feedback`, job("job-fe"));
  assert.equal(strong.recommendation, "Hire"); assert.ok(strong.overall <= 100);
  assert.equal(scorecard("A short resume without any listed skills at all, sorry", job("job-fe")).recommendation, "No hire");
  assert.match(strong.notice, /person must make the hiring decision/);
});

test("scorecard ignores names and personal attributes (bias guard)", () => {
  const base = `years: 6. skills: javascript, typescript, react, css`;
  const a = scorecard(`Ananya Nair, female, 25\n${base}`, job("job-fe")), b = scorecard(`John Smith, male, 55\n${base}`, job("job-fe"));
  assert.deepEqual(a.overall, b.overall); assert.deepEqual(a.technical, b.technical);
});

test("burnout: heavy workers flagged, consent respected, bounds hold", () => {
  const all = ws.employees.map(burnout);
  assert.ok(all.some((b) => b.level === "high"), "sample has at least one high-risk employee");
  const nc = all.filter((b) => b.level === "no-consent"); assert.ok(nc.length >= 1); assert.ok(nc.every((b) => b.score === 0 && b.avgHours === 0));
  assert.ok(all.every((b) => b.score >= 0 && b.score <= 100));
  assert.ok(!dashboard(ws, ws.candidates).insight.includes(nc[0].name), "insight never singles out an employee who has not consented");
});

test("attrition and attendance numbers are bounded and explainable", () => {
  for (const e of ws.employees) { const a = attrition(e); assert.ok(a.score >= 0 && a.score <= 100); if (a.level !== "low") assert.ok(a.reasons.length > 0); }
  for (let i = 0; i < 14; i++) { const r = attendanceRate(ws.employees, i); assert.ok(r >= 0 && r <= 100); }
  assert.equal(attendanceRate([], 0), 0);
});

test("dashboard KPIs are real numbers (not placeholders)", () => {
  const d = dashboard(ws, ws.candidates);
  assert.ok(d.kpis.activeCandidates > 0 && d.kpis.avgAiScore > 0 && d.kpis.attendanceRate > 50); assert.equal(d.trend.length, 14); assert.equal(d.table.length, ws.employees.length);
  assert.ok(Number.isFinite(d.kpis.attendanceDelta));
  for (const w of WORKSPACES) assert.doesNotThrow(() => dashboard(w, w.candidates));
  assert.doesNotThrow(() => dashboard(ws, []), "no candidates must not crash");
});

test("copilot intents, validation and fallback", () => {
  assert.equal(ask(ws, ws.candidates, "Who is at risk of burnout?").intent, "burnout");
  assert.equal(ask(ws, ws.candidates, "attrition risk").intent, "attrition");
  assert.equal(ask(ws, ws.candidates, "Show attendance").intent, "attendance");
  assert.equal(ask(ws, ws.candidates, "top candidates").intent, "candidates");
  assert.equal(ask(ws, ws.candidates, "headcount by department").intent, "headcount");
  assert.equal(ask(ws, ws.candidates, "what is the weather").intent, "help");
  assert.throws(() => ask(ws, [], "   "), /ask a question/); assert.throws(() => ask(ws, [], "x".repeat(301)), /too long/); assert.throws(() => ask(ws, [], 7), /ask a question/);
  assert.doesNotThrow(() => ask(ws, [], "top candidates"));
});

test("csv cells neutralise spreadsheet formulas and quote specials", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`); assert.equal(csvCell("+1"), "'+1"); assert.equal(csvCell("a,b"), '"a,b"'); assert.equal(csvCell(5), "5"); assert.equal(csvCell("@x"), "'@x");
});

test("reports render in every format, and html escapes candidate names", () => {
  for (const k of ["workforce", "recruitment", "attrition"] as const) for (const f of ["csv", "md", "html"] as const) { const r = report(k, f, ws, ws.candidates); assert.ok(r.body.length > 100); }
  const evil = [{ ...ws.candidates[0], name: "<img src=x onerror=alert(1)>" }];
  const h = report("recruitment", "html", ws, evil).body; assert.ok(!h.includes("<img src=x")); assert.ok(h.includes("&lt;img"));
  const c = report("recruitment", "csv", ws, [{ ...ws.candidates[0], name: "=cmd|' /C calc'!A0" }]).body; assert.ok(c.includes("'=cmd"));
  assert.ok(report("recruitment", "md", ws, [{ ...ws.candidates[0], name: "a|b" }]).body.includes("a\\|b"));
});
