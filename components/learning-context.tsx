"use client";
import { createContext, useContext } from "react";
import type { Snapshot } from "@/lib/service";
export type LearningContext = { data: Snapshot; busy: boolean; api: (action: string, data?: unknown, refresh?: boolean) => Promise<any>; notify: (message: string, error?: boolean) => void; refresh: () => Promise<void>; holdBackgroundRefresh?: () => () => void };
export const Context = createContext<LearningContext | null>(null);
export function useLearning() { const value = useContext(Context); if (!value) throw new Error("Learning context missing"); return value; }
export function ruleLabel(data: Snapshot, code: string) { return data.rules.find(r => r.code === code)?.name ?? (code === "math_exam" ? "数学考试记录" : "管理员调整"); }
export function nameLabel(data: Snapshot, id: string) { return data.names[id] ?? data.users.find(u => u.id === id)?.name ?? "家庭成员"; }
