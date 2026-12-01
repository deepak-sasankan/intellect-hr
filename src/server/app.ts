import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { AS_OF, JOBS, WORKSPACES, workspaceById } from "../domain/data.js";
import { attendanceRate, attrition, burnout, dashboard, isActive, onboardingTasks, rankedCandidates } from "../domain/analytics.js";
import { ask } from "../domain/copilot.js";
import { REPORT_FORMATS, REPORT_KINDS, report, type ReportFormat, type ReportKind } from "../domain/reports.js";
import { scorecard, validateResume, matchJob } from "../domain/recruit.js";
import { STAGES, type Candidate, type Role, type Stage, type Workspace } from "../domain/types.js";
import { LoginLimiter, Tokens, checkPassword, type User } from "./auth.js";
import { Store } from "./store.js";

export interface AppOptions { dataDir: string; sessionSecret?: string; webDir?: string; now?: () => number }
const MAX_BODY = 64 * 1024, MAX_ADDED = 200;
const HERE = dirname(fileURLToPath(import.meta.url));
const STATIC: Record<string, [string, string]> = { "/": ["index.html", "text/html; charset=utf-8"], "/index.html": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript; charset=utf-8"], "/style.css": ["style.css", "text/css; charset=utf-8"] };
const HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'" };

class HttpError extends Error { constructor(public status: number, msg: string, public extra: Record<string, unknown> = {}) { super(msg); } }
const NEXT: Record<string, Stage> = { applied: "screening", screening: "interview", interview: "offer", offer: "hired" };
const WRITE: Role[] = ["hr_admin", "manager"];

export function createApp(opt: AppOptions): Server {
  const store = new Store(opt.dataDir);
  const tokens = new Tokens(opt.sessionSecret ? Buffer.from(opt.sessionSecret) : randomBytes(32), undefined, opt.now);
  const limiter = new LoginLimiter(opt.now);
  const webDir = opt.webDir ?? join(HERE, "..", "..", "web");

  const send = (res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...HEADERS, ...extra }); res.end(JSON.stringify(body)); };
  const readBody = (req: IncomingMessage): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
    let size = 0, over = false; const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BODY) over = true; else chunks.push(c); }); // keep draining so the client sees the 413
    req.on("end", () => {
      if (over) return reject(new HttpError(413, "request body is too large"));
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8")); if (!v || typeof v !== "object" || Array.isArray(v)) throw 0; resolve(v as Record<string, unknown>); } catch { reject(new HttpError(400, "body must be a JSON object")); }
    });
    req.on("error", () => reject(new HttpError(400, "could not read request body")));
  });

  const candidatesOf = (ws: Workspace): Candidate[] => [...ws.candidates, ...store.added(ws.id)].map((c) => ({ ...c, stage: store.stageOf(ws.id, c.id) ?? c.stage }));
  const can = (u: User, ws: string) => u.workspaces === "*" || u.workspaces.includes(ws);
  const summary = (ws: Workspace) => { const c = candidatesOf(ws); return { id: ws.id, name: ws.name, segment: ws.segment, region: ws.region, fte: ws.fte, departments: ws.departments, employees: ws.employees.length, candidates: c.length, activeCandidates: c.filter(isActive).length }; };

  function onboardingList(ws: Workspace) {
    const cutoff = Date.parse(AS_OF) - 60 * 86400000;
    const people = [
      ...ws.employees.filter((e) => Date.parse(e.joined) >= cutoff).map((e) => ({ id: e.id, name: e.name, title: `${e.title}, ${e.dept}`, start: e.joined })),
      ...candidatesOf(ws).filter((c) => c.stage === "hired").map((c) => ({ id: c.id, name: c.name, title: JOBS.find((j) => j.id === c.jobId)!.title, start: AS_OF })),
    ];
    return people.map((p) => { const done = store.done(ws.id, p.id); return { ...p, tasks: onboardingTasks.map((t, i) => ({ name: t, done: done.includes(i) })), progress: Math.round((done.length / onboardingTasks.length) * 100) }; });
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const m = req.method ?? "GET"; const path = url.pathname;
    if (!path.startsWith("/api/")) {
      const f = STATIC[path]; if (!f || m !== "GET") throw new HttpError(404, "not found");
      const file = join(webDir, f[0]); if (!existsSync(file)) throw new HttpError(404, "web build missing: run npm run build");
      res.writeHead(200, { "content-type": f[1], "cache-control": "no-cache", ...HEADERS }); res.end(readFileSync(file)); return;
    }
    // Parse the body before touching state so a read-modify-write never awaits in between.
    const body = m === "POST" ? await readBody(req) : {};
    if (path === "/api/health" && m === "GET") return send(res, 200, { ok: true, asOf: AS_OF });
    if (path === "/api/overview" && m === "GET") return send(res, 200, { workspaces: WORKSPACES.length, employees: WORKSPACES.reduce((n, w) => n + w.employees.length, 0), candidates: WORKSPACES.reduce((n, w) => n + candidatesOf(w).length, 0), modules: 4 });
    if (path === "/api/auth/login" && m === "POST") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""; const password = typeof body.password === "string" ? body.password : "";
      if (!email || !password || email.length > 200 || password.length > 200) throw new HttpError(400, "email and password are required");
      const wait = limiter.retryAfter(email); if (wait) throw new HttpError(429, `too many failed attempts; try again in ${Math.ceil(wait / 60)} minute(s)`, { retryAfter: wait });
      const user = checkPassword(email, password);
      if (!user) { limiter.fail(email); throw new HttpError(401, "email or password is incorrect"); }
      limiter.ok(email); return send(res, 200, { token: tokens.issue(user.email), user });
    }
    // everything below needs a valid session
    const auth = req.headers.authorization ?? ""; const user = tokens.verify(auth.startsWith("Bearer ") ? auth.slice(7) : undefined);
    if (!user) throw new HttpError(401, "sign in required");
    if (path === "/api/me" && m === "GET") return send(res, 200, user);
    if (path === "/api/workspaces" && m === "GET") return send(res, 200, WORKSPACES.filter((w) => can(user, w.id)).map(summary));
    if (path === "/api/jobs" && m === "GET") return send(res, 200, JOBS);

    if (!/^\/api\/(dashboard|employees|candidates|onboarding|attendance|copilot|reports)(\/|$)/.test(path)) throw new HttpError(404, "not found");
    const wsId = url.searchParams.get("ws") ?? ""; const ws = workspaceById(wsId);
    if (!ws) throw new HttpError(400, "choose a workspace (ws=...)");
    if (!can(user, ws.id)) throw new HttpError(403, "you do not have access to this workspace");
    const needWrite = () => { if (!WRITE.includes(user.role)) throw new HttpError(403, "your role is read-only"); };
    const cands = candidatesOf(ws);

    if (path === "/api/dashboard" && m === "GET") return send(res, 200, { workspace: summary(ws), ...dashboard(ws, cands) });
    if (path === "/api/employees" && m === "GET") return send(res, 200, ws.employees.map((e) => { const b = burnout(e); const a = attrition(e); return { id: e.id, name: e.name, dept: e.dept, title: e.title, rating: e.rating, burnout: b.level, attrition: a.level }; }));
    let mm = /^\/api\/employees\/([a-z0-9-]{1,40})$/.exec(path);
    if (mm && m === "GET") { const e = ws.employees.find((x) => x.id === mm![1]); if (!e) throw new HttpError(404, "employee not found"); return send(res, 200, { ...e, burnout: burnout(e), attrition: attrition(e), attendanceRate: Math.round((e.days.filter((d) => d.status === "present" || d.status === "remote").length / Math.max(1, e.days.filter((d) => d.status !== "leave").length)) * 1000) / 10 }); }

    if (path === "/api/candidates" && m === "GET") return send(res, 200, rankedCandidates(cands).map(({ resume: _r, ...c }) => c));
    if (path === "/api/candidates" && m === "POST") {
      needWrite();
      const name = typeof body.name === "string" ? body.name.replace(/[\u0000-\u001f]/g, " ").trim() : "";
      if (name.length < 2 || name.length > 80) throw new HttpError(400, "name must be 2 to 80 characters");
      const job = JOBS.find((j) => j.id === body.jobId); if (!job) throw new HttpError(400, "unknown job");
      let resume: string; try { resume = validateResume(body.resume); } catch (e) { throw new HttpError(400, (e as Error).message); }
      if (cands.some((c) => c.jobId === job.id && c.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "this candidate has already applied for that role");
      if (store.added(ws.id).length >= MAX_ADDED) throw new HttpError(409, "candidate limit reached for the sample workspace");
      const c: Candidate = { id: `${ws.id}-n${randomBytes(4).toString("hex")}`, name, jobId: job.id, resume, stage: "applied", addedAt: AS_OF };
      store.addCandidate(ws.id, c); return send(res, 201, { ...c, resume: undefined, jobTitle: job.title, match: matchJob(resume, job) });
    }
    mm = /^\/api\/candidates\/([a-z0-9-]{1,40})$/.exec(path);
    if (mm && m === "GET") { const c = cands.find((x) => x.id === mm![1]); if (!c) throw new HttpError(404, "candidate not found"); const job = JOBS.find((j) => j.id === c.jobId)!; return send(res, 200, { ...c, jobTitle: job.title, match: matchJob(c.resume, job), scorecard: scorecard(c.resume, job) }); }
    mm = /^\/api\/candidates\/([a-z0-9-]{1,40})\/stage$/.exec(path);
    if (mm && m === "POST") {
      needWrite(); const c = cands.find((x) => x.id === mm![1]); if (!c) throw new HttpError(404, "candidate not found");
      const to = body.stage as Stage; if (!STAGES.includes(to)) throw new HttpError(400, "unknown stage");
      if (c.stage === "hired" || c.stage === "rejected") throw new HttpError(409, `candidate is already ${c.stage}`);
      if (to !== "rejected" && NEXT[c.stage] !== to) throw new HttpError(409, `a ${c.stage} candidate can move to ${NEXT[c.stage]} or rejected`);
      store.setStage(ws.id, c.id, to); return send(res, 200, { id: c.id, stage: to });
    }

    if (path === "/api/onboarding" && m === "GET") return send(res, 200, onboardingList(ws));
    mm = /^\/api\/onboarding\/([a-z0-9-]{1,40})\/(\d)$/.exec(path);
    if (mm && m === "POST") {
      needWrite(); const p = onboardingList(ws).find((x) => x.id === mm![1]); if (!p) throw new HttpError(404, "no such new hire");
      const i = Number(mm[2]); if (i >= onboardingTasks.length) throw new HttpError(400, "unknown task");
      return send(res, 200, { id: p.id, task: i, done: store.toggle(ws.id, p.id, i) });
    }

    if (path === "/api/attendance" && m === "GET") {
      const last = ws.employees[0].days.length - 1;
      return send(res, 200, { dates: ws.employees[0].days.map((d) => d.date), rate: ws.employees[0].days.map((_, i) => attendanceRate(ws.employees, i)), burnout: ws.employees.map(burnout).sort((a, b) => b.score - a.score), today: ws.employees.map((e) => ({ id: e.id, name: e.name, status: e.days[last].status, late: e.days[last].late, hours: e.days[last].hours })) });
    }
    if (path === "/api/copilot" && m === "POST") { try { return send(res, 200, ask(ws, cands, body.question)); } catch (e) { throw new HttpError(400, (e as Error).message); } }
    mm = /^\/api\/reports\/([a-z]+)$/.exec(path);
    if (mm && m === "GET") {
      needWrite(); const kind = mm[1] as ReportKind; const format = (url.searchParams.get("format") ?? "csv") as ReportFormat;
      if (!REPORT_KINDS.includes(kind)) throw new HttpError(404, "unknown report"); if (!REPORT_FORMATS.includes(format)) throw new HttpError(400, "format must be csv, md or html");
      const r = report(kind, format, ws, cands);
      res.writeHead(200, { "content-type": r.type, "content-disposition": `attachment; filename="${ws.id}-${kind}.${r.ext}"`, "cache-control": "no-store", ...HEADERS }); res.end(r.body); return;
    }
    throw new HttpError(404, "not found");
  }

  return createServer((req, res) => {
    let url: URL;
    try { url = new URL(req.url ?? "/", "http://x"); decodeURIComponent(url.pathname); } catch { req.resume(); return send(res, 400, { error: "malformed URL" }); }
    route(req, res, url).catch((e) => {
      if (res.headersSent) return;
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...e.extra }, e.status === 429 ? { "retry-after": String(e.extra.retryAfter ?? 60) } : {});
      console.error(e); send(res, 500, { error: "internal error" });
    });
  });
}
