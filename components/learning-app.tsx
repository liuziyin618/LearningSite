"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Clock3, LayoutDashboard, BookOpen, PenLine, Languages, FileText, CheckCheck, ReceiptText, Gift,
  Settings2, LogOut, Menu, Plus, X, LoaderCircle, CheckCircle2, CircleAlert, Code2, Calculator
} from "lucide-react";
import { canOpenLearningView, isLearningView, learningTitles, type LearningView } from "@/lib/learning-navigation";
import type { Snapshot } from "@/lib/service";
import { dateKey } from "@/lib/time";
import { Context } from "./learning-context";
import { Modal } from "./ui";
import { Dashboard, SubmitView } from "./records";
import { TasksView } from "./tasks";
import { ApprovalsView } from "./management";
import { MathLearningNavigation } from "./math-learning-navigation";

const loading = () => <p className="workspace-loading" role="status"><LoaderCircle size={18} className="spin" />正在打开…</p>;
const views = {
  home: Dashboard,
  tasks: TasksView,
  homework: dynamic(() => import("./homework").then(module => module.HomeworkView), { loading }),
  oi: dynamic(() => import("./oi-learning").then(module => module.OiLearningView), { loading }),
  submit: SubmitView,
  words: dynamic(() => import("./vocabulary").then(module => module.WordsView), { loading }),
  wordbooks: dynamic(() => import("./public-books").then(module => module.PublicBooksView), { loading }),
  essays: dynamic(() => import("./vocabulary").then(module => module.EssaysView), { loading }),
  approvals: ApprovalsView,
  ledger: dynamic(() => import("./records").then(module => module.LedgerView), { loading }),
  weekly: dynamic(() => import("./records").then(module => module.WeeklyView), { loading }),
  admin: dynamic(() => import("./management").then(module => module.AdminView), { loading })
};
const navigation = [
  { key: "home", icon: LayoutDashboard, group: 0 },
  { key: "tasks", icon: BookOpen, group: 0 },
  { key: "math", icon: Calculator, group: 0 },
  { key: "homework", icon: BookOpen, group: 0 },
  { key: "oi", icon: Code2, group: 0 },
  { key: "submit", icon: PenLine, group: 0 },
  { key: "words", icon: Languages, group: 0 },
  { key: "wordbooks", icon: BookOpen, group: 0 },
  { key: "essays", icon: FileText, group: 0 },
  { key: "approvals", icon: CheckCheck, group: 1 },
  { key: "ledger", icon: ReceiptText, group: 1 },
  { key: "weekly", icon: Gift, group: 1 },
  { key: "admin", icon: Settings2, group: 2 }
] as const;
const staleSnapshotMs = 30_000;
const headerDate = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long"
});

export default function LearningApp({ initial, children }: { initial: Snapshot; children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const path = pathname.slice(1);
  const view = pathname === "/" ? "home" : path !== "home" && isLearningView(path) ? path : null;
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const loadedAt = useRef(Date.now());
  const refreshVersion = useRef(0);
  const backgroundRefresh = useRef<AbortController | null>(null);
  const refreshHolds = useRef(0);

  useEffect(() => {
    refreshVersion.current++;
    loadedAt.current = Date.now();
    setData(initial);
  }, [initial]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = useCallback((message: string, error = false) => setToast({ message, error }), []);
  const refreshSnapshot = useCallback(async (signal: AbortSignal) => {
    const version = ++refreshVersion.current;
    const response = await fetch("/api/data", { cache: "no-store", signal });
    signal.throwIfAborted();
    if (version !== refreshVersion.current) return;
    if (response.status === 401) { window.location.replace("/login"); return; }
    if (!response.ok) throw new Error("暂时无法更新记录，请刷新重试");
    const next: Snapshot = await response.json();
    signal.throwIfAborted();
    if (version !== refreshVersion.current) return;
    if (next.actor.id !== initial.actor.id || next.actor.role !== initial.actor.role) { window.location.reload(); return; }
    loadedAt.current = Date.now();
    setData(next);
  }, [initial.actor.id, initial.actor.role]);
  const refresh = useCallback(() => refreshSnapshot(AbortSignal.timeout(12_000)), [refreshSnapshot]);

  const holdBackgroundRefresh = useCallback(() => {
    refreshHolds.current++;
    backgroundRefresh.current?.abort();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      refreshHolds.current--;
    };
  }, []);

  const refreshIfStale = useCallback((destination: LearningView | null) => {
    if (!destination || document.visibilityState !== "visible" || backgroundRefresh.current || refreshHolds.current) return;
    const currentDay = dateKey() === data.today;
    const maxAge = destination === "approvals" ? 10_000 : staleSnapshotMs;
    if (currentDay && Date.now() - loadedAt.current < maxAge) return;
    const controller = new AbortController();
    backgroundRefresh.current = controller;
    void refreshSnapshot(AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]))
      .catch(() => {}).finally(() => { backgroundRefresh.current = null; });
  }, [data.today, refreshSnapshot]);

  useEffect(() => {
    const revalidate = () => refreshIfStale(view);
    revalidate();
    document.addEventListener("visibilitychange", revalidate);
    return () => document.removeEventListener("visibilitychange", revalidate);
  }, [view, refreshIfStale]);

  const api = useCallback(async (action: string, values?: unknown, reload = true) => {
    setBusy(true);
    try {
      const response = await fetch("/api/action", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, data: values }),
        signal: action === "task.dictation" || action === "task.dictation-strengthen" ? AbortSignal.timeout(15_000) : undefined
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) window.location.href = "/login";
        throw new Error(result.error);
      }
      if (reload) {
        await refresh();
        if (result.result?.message) notify(result.result.message);
      }
      return result.result;
    } catch (error) {
      notify(error instanceof Error && error.name === "TimeoutError" ? "连接超时，请重试" : error instanceof Error ? error.message : "请求失败，请重试", true);
      throw error;
    } finally {
      setBusy(false);
    }
  }, [notify, refresh]);
  const context = useMemo(() => ({ data, busy, api, notify, refresh, holdBackgroundRefresh }), [data, busy, api, notify, refresh, holdBackgroundRefresh]);

  const parent = data.actor.role !== "child";
  const reviewTab = parent ? "approvals" : "submit";
  if (!view || !canOpenLearningView(view, data.actor.role)) return children;

  const items = navigation.filter(item => canOpenLearningView(item.key, data.actor.role));
  const mainTabs = new Set<LearningView>(["home", "tasks", "math", reviewTab]);
  const pending = data.submissions.filter(submission => submission.status === "pending").length;
  const roleLabel = data.actor.role === "admin" ? "管理员" : parent ? "家长账号" : "孩子账号";
  const View = view === "math" ? null : views[view];
  const taskKey = view === "tasks" ? `${search.get("task") ?? ""}:${search.get("homework") ?? ""}` : view;

  function hrefFor(destination: LearningView) { return destination === "home" ? "/" : `/${destination}`; }
  function navigate(destination: LearningView) {
    setMenu(false);
    const href = hrefFor(destination);
    if (location.pathname !== href || location.search) history.pushState(null, "", href);
    else refreshIfStale(destination);
    window.scrollTo(0, 0);
  }
  async function logout() {
    try {
      const response = await fetch("/api/session", { method: "DELETE", headers: { "Content-Type": "application/json" } });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch { notify("退出失败，请重试", true); }
  }
  const renderNav = (mobile = false) => {
    const available = mobile ? items.filter(item => !mainTabs.has(item.key)) : items;
    return available.map((item, index) => <div key={item.key}>
      {!mobile && index > 0 && item.group !== available[index - 1].group && <div className="nav-divider" />}
      <Link href={hrefFor(item.key)} prefetch={false}
        onNavigate={event => { event.preventDefault(); navigate(item.key); }}
        className={view === item.key ? "nav-link selected" : "nav-link"} aria-current={view === item.key ? "page" : undefined}>
        <item.icon size={20} /><span>{learningTitles[item.key]}</span>
        {item.key === "approvals" && pending > 0 && <b className="nav-count">{pending}</b>}
      </Link>
    </div>);
  };

  const workspaceLayout = (content: ReactNode, mathNavigation?: ReactNode) => <>
      <header className={`topbar workspace-topbar${view === "math" ? " math-workspace-topbar" : ""}`}>
        <h1 className={view === "math" ? "math-workspace-title" : undefined}>{learningTitles[view]}</h1>
        {mathNavigation}
        {parent && data.children.length > 1 && <label className="child-switcher">
          <span>当前学习者</span><select aria-label="当前学习者" value={data.child?.id || ""}
            onChange={event => void api("child.select", { childId: event.target.value }).catch(() => {})}>
            {data.children.map(child => <option key={child.id} value={child.id}>{child.name}</option>)}
          </select>
        </label>}
        {view !== "math" && <span className="header-date">{headerDate.format(new Date(`${data.today}T12:00:00+08:00`))}</span>}
        {!["submit", "oi", "math", "homework"].includes(view) &&
          <Link href="/submit" className="button secondary workspace-record" prefetch={false}
            onNavigate={event => { event.preventDefault(); navigate("submit"); }}><Plus size={17} />记录任务</Link>}
      </header>
      <main className={`main-content workspace-content view-${view}`} id="main">
        {!data.child && <div className="notice">请先在家庭管理中创建孩子账号。 {data.actor.role === "admin" && <Link href="/admin">创建账号</Link>}</div>}
        {data.learningClock?.paused && ["home", "tasks", "words", "approvals"].includes(view) &&
          <div className="notice learning-pause-banner" role="status"><div><strong>{data.child?.name}的单词学习已暂停</strong>
            <p>现有任务、听写进度、每周目标和复习安排已保留，休假期间停止计时。管理员在“家庭管理”点击“恢复学习”后继续；仍可查看学习卡片和已完成记录。</p></div></div>}
        {content}
        {children}
        {["tasks", "words", "wordbooks"].includes(view) && <footer className="page-footer workspace-footer">
          <a href="/audio/pronunciations/gaokao-sources.html" target="_blank" rel="noreferrer">发音来源</a>
        </footer>}
      </main>
  </>;

  return <Context.Provider value={context}><div className="app-shell">
    <aside className="sidebar">
      <Link href="/" prefetch={false} onNavigate={event => { event.preventDefault(); navigate("home"); }} className="brand">
        <span className="brand-icon"><Clock3 size={24} /></span><span>学习时光</span>
      </Link>
      <nav aria-label="主导航">{renderNav()}</nav>
      <div className="sidebar-user">
        <span className="avatar">{data.actor.name.slice(0, 1)}</span><div><strong>{data.actor.name}</strong><small>{roleLabel}</small></div>
        <button type="button" className="icon-button" aria-label="退出登录" onClick={() => void logout()}><LogOut size={18} /></button>
      </div>
    </aside>
    <div className="main-shell">
      {View ? workspaceLayout(<View key={taskKey} />) : <MathLearningNavigation layout={(navigation, content) => workspaceLayout(content, navigation)} />}
    </div>
    <nav className="mobile-nav" aria-label="手机导航">
      {items.filter(item => mainTabs.has(item.key)).map(item => <Link key={item.key} href={hrefFor(item.key)}
        prefetch={false} aria-current={view === item.key ? "page" : undefined}
        onNavigate={event => { event.preventDefault(); navigate(item.key); }} className={view === item.key ? "selected" : ""}>
        <item.icon size={21} /><span>{learningTitles[item.key]}</span>
        {item.key === "approvals" && pending > 0 && <span className="mobile-nav-pending" aria-hidden="true" />}
      </Link>)}
      <button type="button" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={22} /><span>更多</span></button>
    </nav>
    {menu && <Modal title="更多" onClose={() => setMenu(false)}>
      <nav className="mobile-menu" aria-label="更多功能">{renderNav(true)}</nav>
      <button type="button" className="button secondary full" onClick={() => void logout()}><LogOut size={18} />退出登录</button>
    </Modal>}
    {busy && <span className="network-progress" role="status" aria-label="正在保存"><LoaderCircle size={15} className="spin" /></span>}
    {toast && <div className={`toast ${toast.error ? "error" : ""}`} role={toast.error ? "alert" : "status"}>
      {toast.error ? <CircleAlert size={20} /> : <CheckCircle2 size={20} />}<span>{toast.message}</span>
      <button type="button" className="icon-button" onClick={() => setToast(null)} aria-label="关闭提示"><X size={18} /></button>
    </div>}
  </div></Context.Provider>;
}
