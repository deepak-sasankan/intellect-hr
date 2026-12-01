export type Role = "hr_admin" | "manager" | "viewer";
export type DayStatus = "present" | "remote" | "leave" | "absent";
export type Stage = "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";
export const STAGES: Stage[] = ["applied", "screening", "interview", "offer", "hired", "rejected"];

export interface DayRec { date: string; status: DayStatus; hours: number; late: boolean; lateNight: boolean; focus: number }
export interface Employee { id: string; name: string; dept: string; title: string; joined: string; rating: number; consent: boolean; days: DayRec[] }
export interface Job { id: string; title: string; dept: string; minYears: number; required: string[]; nice: string[]; description: string }
export interface Candidate { id: string; name: string; jobId: string; resume: string; stage: Stage; addedAt: string }
export interface Workspace { id: string; name: string; segment: string; region: string; fte: number; departments: number; employees: Employee[]; candidates: Candidate[] }

export interface Match { skills: string[]; missingRequired: string[]; years: number; score: number }
export interface Scorecard { technical: number; communication: number; culture: number; overall: number; recommendation: "Hire" | "Consider" | "No hire"; evidence: string[]; notice: string }
export interface Burnout { employeeId: string; name: string; dept: string; avgHours: number; overtimeDays: number; lateNightDays: number; leaveDays: number; score: number; level: "low" | "medium" | "high" | "no-consent" }
export interface Attrition { employeeId: string; name: string; dept: string; score: number; level: "low" | "medium" | "high"; reasons: string[] }
