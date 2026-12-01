import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { request } from "node:http";
import { createApp } from "../src/server/app.js";
import { DEMO_PASSWORD, LoginLimiter, Tokens } from "../src/server/auth.js";

let server: Server, base = "", dir = "", clock = 1_000_000;
before(async () => { dir = mkdtempSync(join(tmpdir(), "ih-")); server = createApp({ dataDir: dir, sessionSecret: "test-secret", webDir: join(dir, "none"), now: () => clock }); await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as { port: number }).port}`; });
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

async function api(path: string, o: { method?: string; token?: string; body?: unknown } = {}) {
  const r = await fetch(base + path, { method: o.method ?? (o.body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text(); let json: any; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: r.status, json, text, headers: r.headers };
}
const login = async (email: string) => (await api("/api/auth/login", { body: { email, password: DEMO_PASSWORD } })).json.token as string;
const ADMIN = "m.pillai@meridian.example", MGR = "r.nair@meridian.example", VIEW = "v.iyer@meridian.example";

test("health and overview are public; everything else needs a session", async () => {
  assert.equal((await api("/api/health")).status, 200);
  const o = await api("/api/overview"); assert.equal(o.json.workspaces, 4); assert.ok(o.json.employees > 0);
  for (const p of ["/api/me", "/api/workspaces", "/api/dashboard?ws=apac-hq", "/api/candidates?ws=apac-hq", "/api/reports/workforce?ws=apac-hq"]) assert.equal((await api(p)).status, 401, p);
  assert.equal((await api("/api/me", { token: "garbage" })).status, 401);
  assert.equal((await api("/api/me", { token: "a.b" })).status, 401);
});

test("login validation, wrong credentials, unknown user", async () => {
  assert.equal((await api("/api/auth/login", { body: {} })).status, 400);
  assert.equal((await api("/api/auth/login", { body: { email: ADMIN, password: "" } })).status, 400);
  assert.equal((await api("/api/auth/login", { body: { email: ADMIN, password: 5 } })).status, 400);
  assert.equal((await api("/api/auth/login", { body: { email: "x".repeat(300), password: "a" } })).status, 400);
  const bad = await api("/api/auth/login", { body: { email: ADMIN, password: "nope" } }); assert.equal(bad.status, 401); assert.ok(!/admin|exists/i.test(bad.json.error));
  const ghost = await api("/api/auth/login", { body: { email: "ghost@x.example", password: "nope" } }); assert.equal(ghost.json.error, bad.json.error, "no user enumeration");
  const ok = await api("/api/auth/login", { body: { email: ADMIN.toUpperCase(), password: DEMO_PASSWORD } }); assert.equal(ok.status, 200); assert.equal(ok.json.user.role, "hr_admin"); assert.ok(!("hash" in ok.json.user) && !("salt" in ok.json.user));
});

test("five failed attempts lock the email, then it recovers after the window", async () => {
  const e = "r.nair@meridian.example";
  for (let i = 0; i < 5; i++) assert.equal((await api("/api/auth/login", { body: { email: e, password: "bad" + i } })).status, 401);
  const locked = await api("/api/auth/login", { body: { email: e, password: DEMO_PASSWORD } }); assert.equal(locked.status, 429); assert.ok(locked.headers.get("retry-after")); assert.match(locked.json.error, /try again/);
  assert.equal((await api("/api/auth/login", { body: { email: ADMIN, password: DEMO_PASSWORD } })).status, 200, "other accounts unaffected");
  clock += 16 * 60 * 1000;
  assert.equal((await api("/api/auth/login", { body: { email: e, password: DEMO_PASSWORD } })).status, 200);
});

test("limiter unit: stale failures expire; success clears", () => {
  let t = 0; const l = new LoginLimiter(() => t, 3, 1000);
  l.fail("a"); l.fail("a"); t = 2000; l.fail("a"); assert.equal(l.retryAfter("a"), 0, "old failures expired");
  l.fail("a"); l.fail("a"); assert.ok(l.retryAfter("a") > 0); l.ok("a"); assert.equal(l.retryAfter("a"), 0);
});

test("tokens: tampering and expiry are rejected", () => {
  let t = 0; const k = new Tokens(Buffer.from("s"), 1000, () => t); const tok = k.issue(ADMIN);
  assert.equal(k.verify(tok)?.email, ADMIN);
  const [p, s] = tok.split("."); const forged = Buffer.from(JSON.stringify({ e: VIEW, x: 9e15 })).toString("base64url");
  assert.equal(k.verify(`${forged}.${s}`), undefined); assert.equal(k.verify(`${p}.${s.slice(0, -2)}xx`), undefined);
  assert.equal(new Tokens(Buffer.from("other"), 1000, () => t).verify(tok), undefined, "different secret");
  t = 1001; assert.equal(k.verify(tok), undefined, "expired");
});

test("workspace access follows role and tenant", async () => {
  const a = await login(ADMIN), m = await login(MGR), v = await login(VIEW);
  assert.equal((await api("/api/workspaces", { token: a })).json.length, 4);
  assert.deepEqual((await api("/api/workspaces", { token: m })).json.map((w: any) => w.id), ["apac-hq", "sandbox"]);
  assert.deepEqual((await api("/api/workspaces", { token: v })).json.map((w: any) => w.id), ["sandbox"]);
  assert.equal((await api("/api/dashboard?ws=europe", { token: m })).status, 403);
  assert.equal((await api("/api/dashboard?ws=apac-hq", { token: v })).status, 403);
  assert.equal((await api("/api/dashboard", { token: a })).status, 400);
  assert.equal((await api("/api/dashboard?ws=nope", { token: a })).status, 400);
  assert.equal((await api("/api/dashboard?ws=sandbox", { token: v })).status, 200);
});

test("dashboard returns real KPIs for every workspace", async () => {
  const a = await login(ADMIN);
  for (const id of ["apac-hq", "americas", "europe", "sandbox"]) { const d = await api(`/api/dashboard?ws=${id}`, { token: a }); assert.equal(d.status, 200); assert.ok(d.json.kpis.activeCandidates >= 0); assert.equal(d.json.trend.length, 14); assert.ok(d.json.table.length > 0); }
});

test("employee profile: found, not found, malformed ids", async () => {
  const a = await login(ADMIN); const list = (await api("/api/employees?ws=apac-hq", { token: a })).json;
  const p = await api(`/api/employees/${list[0].id}?ws=apac-hq`, { token: a }); assert.equal(p.status, 200); assert.equal(p.json.days.length, 14); assert.ok("burnout" in p.json && "attrition" in p.json);
  assert.equal((await api("/api/employees/nobody?ws=apac-hq", { token: a })).status, 404);
  assert.equal((await api(`/api/employees/${list[0].id}?ws=europe`, { token: a })).status, 404, "cannot read an employee through another workspace");
  assert.equal((await api("/api/employees/..%2f..%2fetc?ws=apac-hq", { token: a })).status, 404);
});

const RESUME = "Priya Test, 7 years of experience. Skills: javascript, typescript, react, css. Mentored juniors and presented to stakeholders.";
test("add candidate: validation, duplicates, RBAC, ranking, scorecard", async () => {
  const a = await login(ADMIN), m = await login(MGR), v = await login(VIEW);
  const ok = await api("/api/candidates?ws=apac-hq", { token: a, body: { name: "Priya Test", jobId: "job-fe", resume: RESUME } }); assert.equal(ok.status, 201); assert.equal(ok.json.match.score >= 80, true); assert.ok(!("resume" in ok.json));
  assert.equal((await api("/api/candidates?ws=apac-hq", { token: a, body: { name: "priya test", jobId: "job-fe", resume: RESUME } })).status, 409, "case-insensitive duplicate");
  assert.equal((await api("/api/candidates?ws=apac-hq", { token: a, body: { name: "Priya Test", jobId: "job-be", resume: RESUME } })).status, 201, "same person may apply for another role");
  for (const bad of [{ name: "A", jobId: "job-fe", resume: RESUME }, { name: "x".repeat(81), jobId: "job-fe", resume: RESUME }, { name: "Okay Name", jobId: "nope", resume: RESUME }, { name: "Okay Name", jobId: "job-fe", resume: "too short" }, { name: "Okay Name", jobId: "job-fe", resume: "y".repeat(20001) }, { name: 5, jobId: "job-fe", resume: RESUME }]) assert.equal((await api("/api/candidates?ws=apac-hq", { token: a, body: bad })).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await api("/api/candidates?ws=sandbox", { token: v, body: { name: "Read Only", jobId: "job-fe", resume: RESUME } })).status, 403);
  assert.equal((await api("/api/candidates?ws=europe", { token: m, body: { name: "Wrong Tenant", jobId: "job-fe", resume: RESUME } })).status, 403);
  const list = (await api("/api/candidates?ws=apac-hq", { token: a })).json; assert.ok(list.every((c: any) => !("resume" in c))); for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].match.score >= list[i].match.score, "sorted by score");
  const one = await api(`/api/candidates/${ok.json.id}?ws=apac-hq`, { token: a }); assert.equal(one.status, 200); assert.ok(["Hire", "Consider", "No hire"].includes(one.json.scorecard.recommendation)); assert.match(one.json.scorecard.notice, /person must/);
  assert.equal((await api(`/api/candidates/${ok.json.id}?ws=americas`, { token: a })).status, 404, "candidate is scoped to its workspace");
  assert.equal((await api("/api/candidates?ws=americas", { token: a })).json.some((c: any) => c.name === "Priya Test"), false);
});

test("stage transitions: forward one step, reject anywhere, finals are final", async () => {
  const a = await login(ADMIN), v = await login(VIEW);
  const c = (await api("/api/candidates?ws=apac-hq", { token: a, body: { name: "Stage Walker", jobId: "job-be", resume: RESUME } })).json;
  const go = (to: unknown, token = a) => api(`/api/candidates/${c.id}/stage?ws=apac-hq`, { token, body: { stage: to } });
  assert.equal((await go("offer")).status, 409, "cannot skip stages"); assert.equal((await go("nonsense")).status, 400); assert.equal((await go(undefined)).status, 400);
  assert.equal((await go("applied")).status, 409);
  for (const s of ["screening", "interview", "offer", "hired"]) assert.equal((await go(s)).status, 200, s);
  assert.equal((await go("rejected")).status, 409, "hired is final"); assert.equal((await go("screening")).status, 409);
  const r = (await api("/api/candidates?ws=apac-hq", { token: a, body: { name: "Reject Me", jobId: "job-da", resume: RESUME } })).json;
  assert.equal((await api(`/api/candidates/${r.id}/stage?ws=apac-hq`, { token: a, body: { stage: "rejected" } })).status, 200);
  assert.equal((await api(`/api/candidates/${r.id}/stage?ws=apac-hq`, { token: a, body: { stage: "screening" } })).status, 409);
  assert.equal((await api(`/api/candidates/${c.id}/stage?ws=apac-hq`, { token: v, body: { stage: "x" } })).status, 403);
  assert.equal((await api("/api/candidates/missing/stage?ws=apac-hq", { token: a, body: { stage: "screening" } })).status, 404);
  const dash = (await api("/api/dashboard?ws=apac-hq", { token: a })).json; assert.ok(dash.kpis.activeCandidates >= 0);
});

test("onboarding: a hired candidate appears as a new hire; ticks persist and toggle", async () => {
  const a = await login(ADMIN), v = await login(VIEW);
  const list = (await api("/api/onboarding?ws=apac-hq", { token: a })).json; assert.ok(list.some((p: any) => p.name === "Stage Walker"), "hired candidate listed");
  const p = list[0]; assert.equal(p.tasks.length, 6); const base = p.progress;
  assert.equal((await api(`/api/onboarding/${p.id}/0?ws=apac-hq`, { token: a, method: "POST", body: {} })).json.done, true);
  assert.ok((await api("/api/onboarding?ws=apac-hq", { token: a })).json.find((x: any) => x.id === p.id).progress > base);
  assert.equal((await api(`/api/onboarding/${p.id}/0?ws=apac-hq`, { token: a, method: "POST", body: {} })).json.done, false, "second click un-ticks");
  assert.equal((await api(`/api/onboarding/${p.id}/10?ws=apac-hq`, { token: a, method: "POST", body: {} })).status, 404, "two-digit index fails the route");
  assert.equal((await api(`/api/onboarding/${p.id}/9?ws=apac-hq`, { token: a, method: "POST", body: {} })).status, 400);
  assert.equal((await api(`/api/onboarding/${p.id}/7?ws=apac-hq`, { token: a, method: "POST", body: {} })).status, 400);
  assert.equal((await api(`/api/onboarding/nobody/0?ws=apac-hq`, { token: a, method: "POST", body: {} })).status, 404);
  assert.equal((await api(`/api/onboarding/${p.id}/0?ws=sandbox`, { token: v, method: "POST", body: {} })).status, 403, "viewer is read-only");
});

test("attendance, copilot and reports", async () => {
  const a = await login(ADMIN), m = await login(MGR), v = await login(VIEW);
  const at = (await api("/api/attendance?ws=apac-hq", { token: a })).json; assert.equal(at.dates.length, 14); assert.equal(at.rate.length, 14); assert.ok(at.burnout[0].score >= at.burnout.at(-1).score);
  const q = await api("/api/copilot?ws=apac-hq", { token: a, body: { question: "who is at risk of burnout" } }); assert.equal(q.json.intent, "burnout");
  assert.equal((await api("/api/copilot?ws=apac-hq", { token: a, body: { question: "" } })).status, 400); assert.equal((await api("/api/copilot?ws=apac-hq", { token: a, body: { question: "q".repeat(301) } })).status, 400);
  assert.equal((await api("/api/copilot?ws=sandbox", { token: v, body: { question: "headcount" } })).status, 200, "viewers may ask questions");
  const csv = await api("/api/reports/recruitment?ws=apac-hq&format=csv", { token: m }); assert.equal(csv.status, 200); assert.match(csv.headers.get("content-type")!, /text\/csv/); assert.match(csv.headers.get("content-disposition")!, /apac-hq-recruitment\.csv/); assert.ok(csv.text.split("\n").length > 5);
  assert.equal((await api("/api/reports/workforce?ws=apac-hq&format=html", { token: a })).status, 200);
  assert.equal((await api("/api/reports/workforce?ws=apac-hq&format=md", { token: a })).status, 200);
  assert.equal((await api("/api/reports/workforce?ws=apac-hq&format=pdf", { token: a })).status, 400);
  assert.equal((await api("/api/reports/payroll?ws=apac-hq", { token: a })).status, 404);
  assert.equal((await api("/api/reports/workforce?ws=sandbox", { token: v })).status, 403, "viewers cannot export");
});

test("transport hardening: bad JSON, array body, oversize body, bad URL, unknown routes, headers", async () => {
  const raw = (path: string, body: string, headers: Record<string, string> = {}) => new Promise<{ status: number; text: string }>((resolve, reject) => { const r = request(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers } }, (res) => { let t = ""; res.on("data", (c) => (t += c)); res.on("end", () => resolve({ status: res.statusCode!, text: t })); }); r.on("error", reject); r.end(body); });
  assert.equal((await raw("/api/auth/login", "{nope")).status, 400); assert.equal((await raw("/api/auth/login", "[1]")).status, 400); assert.equal((await raw("/api/auth/login", "null")).status, 400);
  assert.equal((await raw("/api/auth/login", JSON.stringify({ email: "a", password: "b".repeat(70000) }))).status, 413);
  assert.equal((await api("/api/health")).status, 200, "server still healthy after an oversize body");
  assert.equal((await api("/%E0%A4%A")).status, 400); assert.equal((await api("/api/nothing", { token: await login(ADMIN) })).status, 404);
  assert.equal((await api("/index.html")).status, 404, "web build absent in the test setup, so a clean 404 not a crash"); assert.equal((await api("/../package.json")).status, 404);
  const h = await api("/api/health"); assert.equal(h.headers.get("x-content-type-options"), "nosniff"); assert.match(h.headers.get("content-security-policy")!, /default-src 'self'/);
  assert.equal((await api("/api/dashboard", { token: await login(ADMIN), method: "DELETE" })).status, 400, "wrong method on a known route falls through to workspace check");
});

test("concurrent stage changes and additions never corrupt state", async () => {
  const a = await login(ADMIN);
  const adds = await Promise.all(Array.from({ length: 12 }, (_, i) => api("/api/candidates?ws=europe", { token: a, body: { name: `Parallel Person ${i}`, jobId: "job-fe", resume: RESUME } })));
  assert.ok(adds.every((r) => r.status === 201)); const list = (await api("/api/candidates?ws=europe", { token: a })).json; assert.equal(list.filter((c: any) => c.name.startsWith("Parallel Person")).length, 12);
  const dupes = await Promise.all(Array.from({ length: 6 }, () => api("/api/candidates?ws=europe", { token: a, body: { name: "Race Condition", jobId: "job-be", resume: RESUME } })));
  assert.equal(dupes.filter((r) => r.status === 201).length, 1, "exactly one duplicate request wins"); assert.equal(dupes.filter((r) => r.status === 409).length, 5);
});

test("state persists across a restart, and a corrupt state file starts clean instead of crashing", async () => {
  const d2 = mkdtempSync(join(tmpdir(), "ih2-")); const mk = async (secret: string) => { const s = createApp({ dataDir: d2, sessionSecret: secret, webDir: join(d2, "none") }); await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); return { s, url: `http://127.0.0.1:${(s.address() as { port: number }).port}` }; };
  const call = async (url: string, path: string, token?: string, body?: unknown) => { const r = await fetch(url + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) as any }; };
  try {
    let a = await mk("k1"); let tok = (await call(a.url, "/api/auth/login", undefined, { email: ADMIN, password: DEMO_PASSWORD })).json.token;
    assert.equal((await call(a.url, "/api/candidates?ws=sandbox", tok, { name: "Persist Me", jobId: "job-fe", resume: RESUME })).status, 201);
    await new Promise((r) => a.s.close(r));
    a = await mk("k1"); tok = (await call(a.url, "/api/auth/login", undefined, { email: ADMIN, password: DEMO_PASSWORD })).json.token;
    assert.ok((await call(a.url, "/api/candidates?ws=sandbox", tok)).json.some((c: any) => c.name === "Persist Me"), "candidate survived restart");
    await new Promise((r) => a.s.close(r));
    writeFileSync(join(d2, "state.json"), "{not json");
    a = await mk("k2"); tok = (await call(a.url, "/api/auth/login", undefined, { email: ADMIN, password: DEMO_PASSWORD })).json.token;
    const list = await call(a.url, "/api/candidates?ws=sandbox", tok); assert.equal(list.status, 200); assert.ok(!list.json.some((c: any) => c.name === "Persist Me"));
    assert.equal((await call(a.url, "/api/candidates?ws=sandbox", tok, { name: "After Corrupt", jobId: "job-fe", resume: RESUME })).status, 201, "writes work again after recovery");
    await new Promise((r) => a.s.close(r));
  } finally { rmSync(d2, { recursive: true, force: true }); }
});
