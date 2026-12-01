/** Small file-backed state: candidates added in the UI, stage changes and onboarding ticks. The sample dataset itself is generated in code. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Candidate, Stage } from "../domain/types.js";

interface State { added: Record<string, Candidate[]>; stage: Record<string, Record<string, Stage>>; onboarding: Record<string, Record<string, number[]>> }
const empty = (): State => ({ added: {}, stage: {}, onboarding: {} });

export class Store {
  private s: State; private file: string;
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true }); this.file = join(dir, "state.json");
    let loaded = empty();
    if (existsSync(this.file)) { try { loaded = { ...empty(), ...(JSON.parse(readFileSync(this.file, "utf8")) as State) }; } catch { /* corrupt file: start clean rather than crash */ } }
    this.s = loaded;
  }
  private save() { const tmp = `${this.file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(this.s)); renameSync(tmp, this.file); }
  added(ws: string): Candidate[] { return this.s.added[ws] ?? []; }
  addCandidate(ws: string, c: Candidate) { (this.s.added[ws] ??= []).push(c); this.save(); }
  stageOf(ws: string, id: string): Stage | undefined { return this.s.stage[ws]?.[id]; }
  setStage(ws: string, id: string, st: Stage) { (this.s.stage[ws] ??= {})[id] = st; this.save(); }
  done(ws: string, id: string): number[] { return this.s.onboarding[ws]?.[id] ?? []; }
  toggle(ws: string, id: string, task: number): boolean {
    const m = (this.s.onboarding[ws] ??= {}); const cur = new Set(m[id] ?? []); const on = !cur.has(task); on ? cur.add(task) : cur.delete(task);
    m[id] = [...cur].sort((a, b) => a - b); this.save(); return on;
  }
}
