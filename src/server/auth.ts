import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Role } from "../domain/types.js";

export interface User { email: string; name: string; role: Role; workspaces: string[] | "*" }
interface Account extends User { salt: string; hash: string }

/** Demo accounts only. Their shared password is published in the README on purpose; there is no real user database. */
export const DEMO_PASSWORD = "demo-password";
const mk = (u: User): Account => { const salt = randomBytes(16).toString("hex"); return { ...u, salt, hash: scryptSync(DEMO_PASSWORD, salt, 32).toString("hex") }; };
const ACCOUNTS: Account[] = [
  mk({ email: "m.pillai@meridian.example", name: "Meera Pillai", role: "hr_admin", workspaces: "*" }),
  mk({ email: "r.nair@meridian.example", name: "Rohan Nair", role: "manager", workspaces: ["apac-hq", "sandbox"] }),
  mk({ email: "v.iyer@meridian.example", name: "Vikram Iyer", role: "viewer", workspaces: ["sandbox"] }),
];
const DUMMY = mk({ email: "x@x", name: "x", role: "viewer", workspaces: [] });

export function checkPassword(email: string, password: string): User | undefined {
  const acc = ACCOUNTS.find((a) => a.email === email.toLowerCase());
  const target = acc ?? DUMMY; // always run scrypt so unknown emails take the same time
  const got = scryptSync(password, target.salt, 32); const ok = timingSafeEqual(got, Buffer.from(target.hash, "hex"));
  if (!acc || !ok) return undefined;
  const { salt: _s, hash: _h, ...user } = acc; return user;
}
export const userByEmail = (email: string): User | undefined => { const a = ACCOUNTS.find((x) => x.email === email); if (!a) return undefined; const { salt: _s, hash: _h, ...u } = a; return u; };

export class Tokens {
  constructor(private secret: Buffer = randomBytes(32), private ttlMs = 8 * 3600 * 1000, private now: () => number = Date.now) {}
  private sign(p: string) { return createHmac("sha256", this.secret).update(p).digest("base64url"); }
  issue(email: string): string { const p = Buffer.from(JSON.stringify({ e: email, x: this.now() + this.ttlMs })).toString("base64url"); return `${p}.${this.sign(p)}`; }
  verify(token: string | undefined): User | undefined {
    if (!token) return undefined; const [p, sig] = token.split("."); if (!p || !sig) return undefined;
    const want = Buffer.from(this.sign(p)); const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return undefined;
    try { const { e, x } = JSON.parse(Buffer.from(p, "base64url").toString()) as { e: string; x: number }; return x > this.now() ? userByEmail(e) : undefined; } catch { return undefined; }
  }
}

/** Failed sign-ins per email: five failures lock that email for 15 minutes. */
export class LoginLimiter {
  private m = new Map<string, { n: number; until: number }>();
  constructor(private now: () => number = Date.now, private max = 5, private lockMs = 15 * 60 * 1000) {}
  retryAfter(email: string): number { const r = this.m.get(email); return r && r.n >= this.max && r.until > this.now() ? Math.ceil((r.until - this.now()) / 1000) : 0; }
  fail(email: string) { const r = this.m.get(email); const cur = r && r.until > this.now() ? r : { n: 0, until: 0 }; cur.n++; cur.until = this.now() + this.lockMs; this.m.set(email, cur); }
  ok(email: string) { this.m.delete(email); }
}
