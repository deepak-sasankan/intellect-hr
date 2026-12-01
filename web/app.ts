import type { Attrition, Burnout, DayRec, Role, Scorecard, Stage } from "../src/domain/types.js";

interface User { email: string; name: string; role: Role }
interface WsSum { id: string; name: string; segment: string; region: string; fte: number; departments: number; employees: number; candidates: number; activeCandidates: number }
type Screen = "intro" | "login" | "workspace" | "app";
type Page = "dashboard" | "recruitment" | "onboarding" | "attendance" | "copilot" | "reports";
const PAGES: [Page, string, string][] = [["dashboard", "Dashboard", "Operations"], ["recruitment", "Recruitment", "Operations"], ["onboarding", "Onboarding", "Operations"], ["attendance", "Attendance", "Operations"], ["copilot", "Copilot", "Intelligence"], ["reports", "HR Reports", "Intelligence"]];

let screen: Screen = "intro", page: Page = "dashboard", token = "", user: User | null = null, ws: WsSum | null = null, workspaces: WsSum[] = [];
let loginError = "", pageError = "", busy = false;
let modal = "";
const root = document.getElementById("root")!;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const store = { get: (k: string) => { try { return sessionStorage.getItem(k) ?? ""; } catch { return ""; } }, set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } } };

class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const sep = path.includes("?") ? "&" : "?"; const url = ws && path.startsWith("/api/") && !path.includes("ws=") && !/^\/api\/(auth|workspaces|me|overview|jobs)/.test(path) ? `${path}${sep}ws=${ws.id}` : path;
  const res = await fetch(url, { method: method ?? (body === undefined ? "GET" : "POST"), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) { let msg = `request failed (${res.status})`; try { msg = (await res.json()).error ?? msg; } catch { /* non-JSON error */ } if (res.status === 401 && token) signOut("Your session expired. Sign in again."); throw new ApiError(res.status, msg); }
  return res.headers.get("content-type")?.includes("json") ? res.json() : (res as any);
}
function toast(m: string) { const t = document.getElementById("toast")!; t.textContent = m; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2200); }
const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
const can = () => user?.role === "hr_admin" || user?.role === "manager";
const level = (l: string) => (l === "high" || l === "Overloaded" ? "bad" : l === "medium" || l === "Elevated" ? "mid" : l === "low" || l === "Normal" ? "good" : "mute");

function signOut(msg = "") { token = ""; user = null; ws = null; store.set("token", ""); store.set("ws", ""); modal = ""; loginError = msg; screen = "login"; render(); }

// ------------------------------------------------------------------ screens
function viewIntro(o: { workspaces: number; employees: number; candidates: number } | null) {
  return `<div class="center intro"><div><span class="logo">IH</span><div class="eyebrow">Prototype · sample data</div><h1>The workspace for <em>people teams</em></h1>
  <p>A working prototype of an AI HR suite: candidate ranking, onboarding, attendance and burnout signals, a rule-based copilot and exportable reports. Everything you see runs on generated sample data.</p>
  <div class="facts" aria-label="Sample data size"><div><b class="mono count" data-to="${o?.workspaces ?? 0}">0</b><span>Workspaces</span></div><div><b class="mono count" data-to="${o?.employees ?? 0}">0</b><span>Employees</span></div><div><b class="mono count" data-to="${o?.candidates ?? 0}">0</b><span>Candidates</span></div></div>
  <button class="btn primary" data-act="to-login">Sign in →</button></div></div>`;
}
function viewLogin() {
  return `<div class="center"><form class="card login" id="login" novalidate><div><span class="logo">IH</span></div><h2>Sign in to IntellectHR</h2><small>Demo accounts only. No real data is stored.</small>
  <label for="email">Email address</label><input id="email" type="email" autocomplete="username" required maxlength="200">
  <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required maxlength="200">
  <div class="err" id="lerr" role="alert">${esc(loginError)}</div>
  <button class="btn primary" id="lgo" type="submit" ${busy ? "disabled" : ""}>${busy ? "Signing in…" : "Sign in"}</button>
  <div class="demo"><button type="button" class="btn small" data-act="demo" data-e="m.pillai@meridian.example">HR admin</button><button type="button" class="btn small" data-act="demo" data-e="r.nair@meridian.example">Manager</button><button type="button" class="btn small" data-act="demo" data-e="v.iyer@meridian.example">Viewer</button></div></form></div>`;
}
function viewWorkspace() {
  return `<div class="center"><div><h2>Select a workspace</h2><p class="sub">${esc(user?.name)} can open ${workspaces.length} of the sample workspaces.</p><div class="wsgrid">${workspaces.map((w) => `<button class="ws" data-act="pick-ws" data-id="${esc(w.id)}"><b>${esc(w.name)}</b><small>${esc(w.segment)} · ${esc(w.region)}</small><div class="nums"><span>${w.fte.toLocaleString()} FTEs</span><span>${w.departments} departments</span><span>${w.employees} in sample</span><span>${w.activeCandidates} active candidates</span></div></button>`).join("")}</div></div>
  <button class="btn small" data-act="signout">Sign out</button></div>`;
}
function shell(inner: string) {
  const groups = [...new Set(PAGES.map((p) => p[2]))];
  return `<header class="top"><span class="logo">IH</span><b>Intellect<em>HR</em></b><span class="chip">Prototype</span><span class="chip">${esc(ws?.name)}</span><span class="sp"></span><button class="btn small" data-act="switch-ws">Switch workspace</button><span class="avatar" title="${esc(user?.name)} (${esc(user?.role)})">${esc(initials(user?.name ?? ""))}</span><button class="btn small" data-act="signout">Sign out</button></header>
  <div class="shell"><nav class="side" aria-label="Main">${groups.map((g) => `<h3>${g}</h3>${PAGES.filter((p) => p[2] === g && (p[0] !== "reports" || can())).map((p) => `<button class="nav" data-act="nav" data-p="${p[0]}" ${page === p[0] ? 'aria-current="page"' : ""}>${p[1]}</button>`).join("")}`).join("")}</nav>
  <main id="main" tabindex="-1">${pageError ? `<div class="err" role="alert">${esc(pageError)}</div>` : ""}${inner}</main></div>${modal}`;
}
const table = (head: string[], rows: string[][]) => `<div class="tablewrap"><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}">Nothing to show.</td></tr>`}</tbody></table></div>`;

function lineChart(points: { date: string; value: number }[]) {
  const W = 520, H = 150, p = 28; const min = Math.min(...points.map((x) => x.value)) - 5, max = Math.max(...points.map((x) => x.value)) + 5;
  const x = (i: number) => p + (i * (W - p * 2)) / Math.max(1, points.length - 1), y = (v: number) => H - p - ((v - min) / Math.max(1, max - min)) * (H - p * 2);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average focus score over the last ${points.length} working days, from ${points[0].value} to ${points.at(-1)!.value}"><polyline fill="none" stroke="#c9a84c" stroke-width="2" points="${points.map((q, i) => `${x(i)},${y(q.value)}`).join(" ")}"/>${points.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.value)}" r="3" fill="#c9a84c"><title>${esc(q.date)}: ${q.value}</title></circle>`).join("")}<text x="${p}" y="${H - 6}">${esc(points[0].date.slice(5))}</text><text x="${W - p - 22}" y="${H - 6}">${esc(points.at(-1)!.date.slice(5))}</text><text x="2" y="${y(max - 5) + 3}">${Math.round(max - 5)}</text><text x="2" y="${y(min + 5) + 3}">${Math.round(min + 5)}</text></svg>`;
}

async function viewDashboard() {
  const d = await api("/api/dashboard"); const k = d.kpis; const delta = k.attendanceDelta;
  return `<h1>Executive talent dashboard</h1><p class="sub">${esc(ws?.name)} · sample data as of the latest working day</p>
  <div class="kpis"><div class="card kpi"><small>Active candidates</small><b>${k.activeCandidates}</b><span class="up">in pipeline</span></div><div class="card kpi"><small>Avg match score</small><b>${k.avgAiScore}%</b><span>keyword match, active candidates</span></div><div class="card kpi"><small>Attendance</small><b>${k.attendanceRate}%</b><span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)} pts vs previous day</span></div><div class="card kpi"><small>Burnout alerts</small><b>${k.burnoutAlerts}</b><span class="${k.burnoutAlerts ? "warn" : "up"}">${k.burnoutAlerts ? "needs attention" : "none flagged"}</span></div></div>
  <div class="card insight"><b>Workload insight:</b> ${esc(d.insight)}</div>
  <div class="cols"><div class="card"><b>Focus score, last 14 working days</b>${lineChart(d.trend)}</div><div class="card"><b>Activity log</b><ul class="logs">${d.logs.map((l: any) => `<li><span class="dot ${l.level}"></span>${esc(l.text)}</li>`).join("")}</ul></div></div>
  <div class="card"><b>Workforce snapshot</b>${table(["Employee", "Department", "Attendance", "Focus", "Workload"], d.table.map((e: any) => [`<button class="link" data-act="emp" data-id="${esc(e.id)}">${esc(e.name)}</button>`, esc(e.dept), `<span class="pill ${e.attendance === "absent" ? "bad" : e.attendance === "leave" ? "mid" : "good"}">${esc(e.attendance)}</span>`, e.focus ? `${e.focus}%` : "–", `<span class="pill ${level(e.workload)}">${esc(e.workload)}</span>`]))}</div>`;
}

let jobsCache: any[] = [], jobFilter = "all";
async function viewRecruitment() {
  const [list, jobs] = await Promise.all([api("/api/candidates"), jobsCache.length ? jobsCache : api("/api/jobs")]); jobsCache = jobs;
  const shown = list.filter((c: any) => jobFilter === "all" || c.jobId === jobFilter);
  return `<h1>Recruitment</h1><p class="sub">${list.length} candidates ranked by keyword match against the role. Scores are triage aids; people make the decisions.</p>
  <div class="toolbar"><div><label for="jf">Role</label><select id="jf" data-act="jf"><option value="all">All roles</option>${jobs.map((j: any) => `<option value="${esc(j.id)}" ${jobFilter === j.id ? "selected" : ""}>${esc(j.title)}</option>`).join("")}</select></div>${can() ? `<button class="btn primary" data-act="add-cand">Add candidate</button>` : ""}</div>
  <div class="card">${table(["Candidate", "Role", "Stage", "Match", "Missing required"], shown.map((c: any) => [`<button class="link" data-act="cand" data-id="${esc(c.id)}">${esc(c.name)}</button>`, esc(c.jobTitle), `<span class="pill ${c.stage === "rejected" ? "bad" : c.stage === "hired" ? "good" : "mute"}">${esc(c.stage)}</span>`, `<progress max="100" value="${c.match.score}" aria-label="Match ${c.match.score}%"></progress> ${c.match.score}%`, esc(c.match.missingRequired.join(", ") || "none")]))}</div>`;
}
async function viewOnboarding() {
  const list = await api("/api/onboarding");
  return `<h1>Onboarding</h1><p class="sub">Employees who joined in the last 60 days and candidates marked hired.</p><div class="grid3">${list.map((p: any) => `<div class="card"><b>${esc(p.name)}</b><div class="sub">${esc(p.title)} · starts ${esc(p.start)}</div><progress max="100" value="${p.progress}" aria-label="${p.progress}% complete"></progress> ${p.progress}%<ul class="tasks">${p.tasks.map((t: any, i: number) => `<li><label><input type="checkbox" data-act="task" data-id="${esc(p.id)}" data-i="${i}" ${t.done ? "checked" : ""} ${can() ? "" : "disabled"}> ${esc(t.name)}</label></li>`).join("")}</ul></div>`).join("") || `<p>No new hires right now.</p>`}</div>`;
}
async function viewAttendance() {
  const a = await api("/api/attendance"); const max = 100, W = 520, H = 130, bw = (W - 40) / a.rate.length;
  const bars = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily attendance rate over ${a.rate.length} working days">${a.rate.map((r: number, i: number) => `<rect x="${30 + i * bw}" y="${H - 20 - (r / max) * (H - 30)}" width="${bw - 4}" height="${(r / max) * (H - 30)}" fill="#3ecf8e"><title>${esc(a.dates[i])}: ${r}%</title></rect>`).join("")}<text x="2" y="14">100%</text><text x="30" y="${H - 5}">${esc(a.dates[0].slice(5))}</text><text x="${W - 40}" y="${H - 5}">${esc(a.dates.at(-1).slice(5))}</text></svg>`;
  const rows = a.burnout.map((b: Burnout) => [`<button class="link" data-act="emp" data-id="${esc(b.employeeId)}">${esc(b.name)}</button>`, esc(b.dept), b.level === "no-consent" ? "–" : String(b.avgHours), b.level === "no-consent" ? "–" : String(b.lateNightDays), b.level === "no-consent" ? "–" : String(b.score), `<span class="pill ${level(b.level)}">${b.level === "no-consent" ? "no consent" : esc(b.level)}</span>`]);
  return `<h1>Attendance and workload</h1><p class="sub">Burnout signals combine average hours, overtime days, late-night work and leave over the last 10 working days. Employees who have not consented to activity analysis are excluded.</p>
  <div class="card"><b>Daily attendance rate</b>${bars}</div><div class="card"><b>Burnout risk</b>${table(["Employee", "Department", "Avg hours", "Late-night days", "Score", "Level"], rows)}</div>`;
}
let copilot: any = null;
function viewCopilot() {
  const sugg = ["Who is at risk of burnout?", "Show attrition risk", "Who has been absent?", "Top candidates", "Headcount by department"];
  const ans = copilot ? `<div class="card answer" aria-live="polite"><p>${esc(copilot.answer)}</p>${copilot.rows.length ? table(copilot.head, copilot.rows.map((r: string[]) => r.map(esc))) : ""}</div>` : "";
  return `<h1>Copilot</h1><p class="sub">Ask about the workspace in plain words. It answers from the sample data with fixed rules and does not use a language model.</p><form class="card" id="ask"><label for="q">Question</label><input id="q" maxlength="300" autocomplete="off" required><div class="chips">${sugg.map((s) => `<button type="button" class="btn small" data-act="sugg" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div><button class="btn primary" type="submit">Ask</button></form>${ans}`;
}
function viewReports() {
  const kinds: [string, string][] = [["workforce", "Workforce health"], ["recruitment", "Recruitment pipeline"], ["attrition", "Attrition risk"]];
  return `<h1>HR reports</h1><p class="sub">Download as CSV, Markdown or a print-ready HTML page (use the browser's Print → Save as PDF).</p><div class="grid3">${kinds.map(([k, n]) => `<div class="card"><b>${n}</b><div class="chips">${["csv", "md", "html"].map((f) => `<button class="btn small" data-act="report" data-k="${k}" data-f="${f}">${f.toUpperCase()}</button>`).join("")}</div></div>`).join("")}</div><p class="fine">Presentations (PPTX) and PDF generation are not part of this prototype.</p>`;
}

// ------------------------------------------------------------------ modals
function dlg(title: string, inner: string) { return `<div class="modal" data-act="close-bg"><div class="card" role="dialog" aria-modal="true" aria-label="${esc(title)}"><button class="btn small" data-act="close" aria-label="Close">Close ✕</button>${inner}</div></div>`; }
async function openEmployee(id: string) {
  const e = await api(`/api/employees/${id}`); const b: Burnout = e.burnout, a: Attrition = e.attrition;
  modal = dlg(e.name, `<h2>${esc(e.name)}</h2><div class="sub">${esc(e.title)}, ${esc(e.dept)} · joined ${esc(e.joined)} · rating ${e.rating}/5</div>
  <div class="scores"><div><b>${e.attendanceRate}%</b><small>Attendance</small></div><div><b>${b.level === "no-consent" ? "–" : b.avgHours}</b><small>Avg hours</small></div><div><b>${b.level === "no-consent" ? "–" : b.score}</b><small>Burnout</small></div><div><b>${a.score}</b><small>Attrition</small></div></div>
  ${b.level === "no-consent" ? `<div class="note">This employee has not consented to activity analysis, so no workload signal is shown.</div>` : ""}
  <b>Last ${e.days.length} working days</b><div class="strip" role="img" aria-label="Daily status: green present, blue remote, amber leave, red absent">${e.days.map((d: DayRec) => `<span class="${d.status}" title="${esc(d.date)}: ${esc(d.status)}${d.hours ? `, ${d.hours} h` : ""}">${d.date.slice(8)}</span>`).join("")}</div>
  <p><b>Attrition factors:</b> ${esc(a.reasons.join("; ") || "none")}</p><div class="note">Rule-based estimates from sample data. They are conversation starters, not decisions about a person.</div>`); render();
}
async function openCandidate(id: string) {
  const c = await api(`/api/candidates/${id}`); const s: Scorecard = c.scorecard; const next: Record<string, string> = { applied: "screening", screening: "interview", interview: "offer", offer: "hired" };
  modal = dlg(c.name, `<h2>${esc(c.name)}</h2><div class="sub">${esc(c.jobTitle)} · stage: ${esc(c.stage)}</div>
  <div class="scores"><div><b>${s.technical}</b><small>Technical</small></div><div><b>${s.communication}</b><small>Communication</small></div><div><b>${s.culture}</b><small>Collaboration</small></div><div><b>${s.overall}</b><small>Overall</small></div></div>
  <p><span class="pill ${s.recommendation === "Hire" ? "good" : s.recommendation === "Consider" ? "mid" : "bad"}">${esc(s.recommendation)}</span></p><ul>${s.evidence.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><div class="note">${esc(s.notice)}</div>
  <b>Resume text</b><pre class="note">${esc(c.resume)}</pre>
  ${can() && next[c.stage] ? `<button class="btn primary" data-act="stage" data-id="${esc(c.id)}" data-to="${next[c.stage]}">Move to ${next[c.stage]}</button> <button class="btn danger" data-act="stage" data-id="${esc(c.id)}" data-to="rejected">Reject</button>` : ""}`); render();
}
function openAddCandidate() {
  modal = dlg("Add candidate", `<h2>Add candidate</h2><form id="addc" novalidate><label for="cn">Name</label><input id="cn" maxlength="80" required><label for="cj">Role</label><select id="cj">${jobsCache.map((j) => `<option value="${esc(j.id)}">${esc(j.title)}</option>`).join("")}</select><label for="cr">Resume text (40 to 20,000 characters)</label><textarea id="cr" maxlength="20000" required></textarea><div class="err" id="cerr" role="alert"></div><button class="btn primary" type="submit">Add and rank</button></form>`); render();
}

// ------------------------------------------------------------------ render and events
let renderSeq = 0;
async function render() {
  const mine = ++renderSeq; // overlapping async renders: only the newest one may touch the DOM
  if (screen === "intro") { const o = await fetch("/api/overview").then((r) => r.json()).catch(() => null); if (mine !== renderSeq) return; root.innerHTML = viewIntro(o); animateCounts(); return; }
  if (screen === "login") { root.innerHTML = viewLogin(); (document.getElementById("email") as HTMLInputElement)?.focus(); return; }
  if (screen === "workspace") { root.innerHTML = viewWorkspace(); return; }
  const views: Record<Page, () => Promise<string> | string> = { dashboard: viewDashboard, recruitment: viewRecruitment, onboarding: viewOnboarding, attendance: viewAttendance, copilot: viewCopilot, reports: viewReports };
  const keep = captured();
  try { pageError = ""; const html = await views[page](); if (mine !== renderSeq) return; root.innerHTML = shell(html); } catch (e) { if (screen !== "app" || mine !== renderSeq) return; pageError = (e as Error).message; root.innerHTML = shell(""); }
  restore(keep);
}
// A failed re-render must not wipe what the person typed into an open form.
function captured() { return [...root.querySelectorAll<HTMLInputElement>("#addc input, #addc textarea, #addc select, #ask input")].map((x) => [x.id, x.value] as const); }
function restore(k: readonly (readonly [string, string])[]) { for (const [id, v] of k) { const el = document.getElementById(id) as HTMLInputElement | null; if (el && !el.value) el.value = v; } }
function animateCounts() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll<HTMLElement>(".count").forEach((el) => { const to = Number(el.dataset.to); if (reduce || !to) { el.textContent = String(to); return; } const t0 = performance.now(); const step = (t: number) => { const p = Math.min(1, (t - t0) / 900); el.textContent = String(Math.round(to * p)); if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); });
}
async function enter(w: WsSum) { ws = w; store.set("ws", w.id); screen = "app"; page = "dashboard"; modal = ""; await render(); }
async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> { try { pageError = ""; return await fn(); } catch (e) { if (e instanceof ApiError && e.status === 401) return; toast((e as Error).message); return undefined; } }

root.addEventListener("click", async (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]"); if (!el) return; const act = el.dataset.act!;
  if (act === "close-bg" && ev.target !== el) return;
  switch (act) {
    case "to-login": screen = "login"; loginError = ""; return render();
    case "demo": (document.getElementById("email") as HTMLInputElement).value = el.dataset.e!; (document.getElementById("pw") as HTMLInputElement).value = "demo-password"; return;
    case "signout": return signOut();
    case "switch-ws": modal = ""; screen = "workspace"; return render();
    case "pick-ws": { const w = workspaces.find((x) => x.id === el.dataset.id); if (w) await enter(w); return; }
    case "nav": page = el.dataset.p as Page; modal = ""; copilot = null; return render();
    case "emp": await guard(() => openEmployee(el.dataset.id!)); return;
    case "cand": await guard(() => openCandidate(el.dataset.id!)); return;
    case "add-cand": return openAddCandidate();
    case "close": case "close-bg": modal = ""; return render();
    case "stage": await guard(async () => { await api(`/api/candidates/${el.dataset.id}/stage`, { stage: el.dataset.to }); toast(`Moved to ${el.dataset.to}`); modal = ""; await render(); }); return;
    case "task": { const box = el as HTMLInputElement; await guard(async () => { try { await api(`/api/onboarding/${box.dataset.id}/${box.dataset.i}`, {}); } catch (e) { box.checked = !box.checked; throw e; } await render(); }); return; }
    case "sugg": { const q = document.getElementById("q") as HTMLInputElement; q.value = el.dataset.q!; q.form!.requestSubmit(); return; }
    case "report": await guard(async () => { const r: Response = await api(`/api/reports/${el.dataset.k}?format=${el.dataset.f}`); const url = URL.createObjectURL(await r.blob()); const a = document.createElement("a"); a.href = url; a.download = `${ws!.id}-${el.dataset.k}.${el.dataset.f}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast("Report downloaded"); }); return;
  }
});
root.addEventListener("change", (ev) => { const el = ev.target as HTMLSelectElement; if (el.dataset.act === "jf") { jobFilter = el.value; void render(); } });
root.addEventListener("submit", async (ev) => {
  ev.preventDefault(); const f = ev.target as HTMLFormElement;
  if (f.id === "login") {
    const email = (document.getElementById("email") as HTMLInputElement).value.trim(), password = (document.getElementById("pw") as HTMLInputElement).value;
    if (!email || !password) { (document.getElementById("lerr") as HTMLElement).textContent = "Enter your email and password."; return; }
    busy = true; (document.getElementById("lgo") as HTMLButtonElement).disabled = true;
    try { const r = await api("/api/auth/login", { email, password }); token = r.token; user = r.user; store.set("token", token); workspaces = await api("/api/workspaces"); loginError = ""; busy = false; screen = "workspace"; await render(); }
    catch (e) { busy = false; loginError = (e as Error).message; (document.getElementById("lerr") as HTMLElement).textContent = loginError; (document.getElementById("lgo") as HTMLButtonElement).disabled = false; }
  } else if (f.id === "ask") {
    const q = (document.getElementById("q") as HTMLInputElement).value; await guard(async () => { copilot = await api("/api/copilot", { question: q }); await render(); (document.getElementById("q") as HTMLInputElement).value = q; });
  } else if (f.id === "addc") {
    const err = document.getElementById("cerr")!; err.textContent = "";
    try { await api("/api/candidates", { name: (document.getElementById("cn") as HTMLInputElement).value, jobId: (document.getElementById("cj") as HTMLSelectElement).value, resume: (document.getElementById("cr") as HTMLTextAreaElement).value }); modal = ""; toast("Candidate added"); await render(); }
    catch (e) { err.textContent = (e as Error).message; /* form stays open with everything typed */ }
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal) { modal = ""; void render(); } });

// resume an existing session after a reload
(async () => {
  token = store.get("token");
  if (token) { try { user = await api("/api/me"); workspaces = await api("/api/workspaces"); const w = workspaces.find((x) => x.id === store.get("ws")); if (w) return void (await enter(w)); screen = "workspace"; } catch { token = ""; user = null; } }
  await render();
})();
