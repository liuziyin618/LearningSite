"use client";
import { useState, useEffect } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCheck,
  ChevronDown,
  ListOrdered,
  NotebookPen,
  Plus,
  Search,
  Check,
  Undo2,
} from "lucide-react";
import type { Snapshot } from "@/lib/service";
import { shortDate } from "@/lib/time";
import { useLearning } from "./learning-context";
import { Modal, newRequestKey } from "./ui";

type Point = Snapshot["oiPoints"][number];
const topicKey = (point: Point) => `${point.stageCode}:${point.topicNumber}`;
const columns = [
  { key: "unseen", title: "尚未学习", Icon: BookOpen },
  { key: "queue", title: "待学习", Icon: ListOrdered },
  { key: "completed", title: "已学习", Icon: CheckCheck },
] as const;
type Column = (typeof columns)[number]["key"];

function useOiApi() {
  const { data, api } = useLearning();
  return (action: string, values: object, refresh = true) =>
    api(action, { ...values, expectedChildId: data.child?.id }, refresh);
}

export function OiLearningView() {
  const { data } = useLearning();
  return <OiBoard key={data.child?.id} />;
}

function OiBoard() {
  const { data, busy } = useLearning();
  const api = useOiApi();
  const [stage, setStage] = useState(""),
    [topic, setTopic] = useState(""),
    [query, setQuery] = useState("");
  const [mobileColumn, setMobileColumn] = useState<Column>("unseen");
  const [newItem, setNewItem] = useState<{ id: string; content: string } | null>(null);
  const [addError, setAddError] = useState("");
  const disabled = busy || !data.child;
  const notes = data.oiNotes;
  const noteByPoint = new Map(notes.filter((n) => n.pointId).map((n) => [n.pointId, n]));
  const points = data.oiPoints;
  const pointById = new Map(points.map((p) => [p.id, p]));
  const topics = new Map<string, Point[]>();
  for (const point of points) {
    const key = topicKey(point);
    if (!topics.has(key)) topics.set(key, []);
    topics.get(key)!.push(point);
  }
  const stages = [...new Map(points.map((point) => [point.stageCode, point.stageName])).entries()];
  const keyword = query.trim().toLowerCase();
  const visible = points.filter(
    (point) =>
      (!stage || point.stageCode === stage) &&
      (!topic || topicKey(point) === topic) &&
      `${point.stageName} ${point.topicTitle} ${point.content}`.toLowerCase().includes(keyword),
  );
  const lists = {
    unseen: visible.filter((p) => !p.completed && p.queuePosition == null),
    queue: visible
      .filter((p) => !p.completed && p.queuePosition != null)
      .sort((a, b) => a.queuePosition! - b.queuePosition!),
    completed: visible.filter((p) => p.completed),
  };
  const done = points.filter((p) => p.completed).length;
  const percent = points.length ? Math.round((done / points.length) * 1000) / 10 : 0;
  const boardKey = "oi-board-return:" + data.child?.id;
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(boardKey);
      if (!saved) return;
      sessionStorage.removeItem(boardKey);
      const info = JSON.parse(saved);
      setStage(info.stage);
      setTopic(info.topic);
      setQuery(info.query);
      setMobileColumn(info.mobileColumn);
      requestAnimationFrame(() => {
        const row = document.querySelector<HTMLElement>(`[data-point-id="${CSS.escape(info.pointId)}"]`);
        row?.closest("details")?.setAttribute("open", "");
        row?.scrollIntoView({ block: "nearest" });
      });
    } catch {}
  }, [boardKey]);
  async function openNote(point?: Point) {
    let url = "/oi/notes";
    if (point) {
      try {
        const note = noteByPoint.get(point.id) ?? (await api("oi.note.open", { pointId: point.id }, false));
        url += "?id=" + encodeURIComponent(note.id) + (note.deletedAt ? "&view=trash" : "");
      } catch {
        return;
      }
    }
    try {
      sessionStorage.setItem(boardKey, JSON.stringify({ stage, topic, query, mobileColumn, pointId: point?.id ?? "" }));
    } catch {}
    location.assign(url);
  }
  function move(point: Point, adjacent: Point) {
    const position = (p: Point) => ({ pointId: p.id, queuePosition: p.queuePosition });
    void api("oi.swap", { first: position(point), second: position(adjacent) }).catch(() => {});
  }
  function row(point: Point, column: Column, index = 0) {
    const note = noteByPoint.get(point.id);
    const queued = column === "queue";
    const actions = (label: string) => ({
      title: label,
      "aria-label": `${label} · ${point.content}`,
      type: "button" as const,
      disabled,
    });
    return (
      <div key={point.id} className={`oi-knowledge ${point.completed ? "done" : ""}`} data-point-id={point.id}>
        <label>
          <input
            type="checkbox"
            checked={point.completed}
            disabled={disabled}
            aria-label={`已完成：${point.content}`}
            onChange={(event) =>
              void api("oi.progress", { pointId: point.id, completed: event.target.checked }).catch(() => {})
            }
          />
          <span>
            {queued && <small>{point.topicTitle}</small>}
            <strong>{point.content}</strong>
            {point.completed && (
              <small>{point.completedAt ? `${shortDate(point.completedAt)} 完成` : "课表中已完成"}</small>
            )}
          </span>
        </label>
        <div className="oi-row-tools">
          {queued && (
            <>
              <button
                {...actions("上移")}
                disabled={disabled || index === 0}
                onClick={() => move(point, lists.queue[index - 1])}
              >
                <ArrowUp />
              </button>
              <button
                {...actions("下移")}
                disabled={disabled || index === lists.queue.length - 1}
                onClick={() => move(point, lists.queue[index + 1])}
              >
                <ArrowDown />
              </button>
            </>
          )}
          <button
            {...actions(note ? "编辑笔记" : "写笔记")}
            className={note ? "has-note" : ""}
            onClick={() => void openNote(point)}
          >
            <NotebookPen />
          </button>
          {!point.completed && (
            <button
              {...actions(queued ? "移回尚未学习" : "加入待学习")}
              className={queued ? "" : "oi-enqueue"}
              onClick={() => void api("oi.queue", { pointId: point.id, queued: !queued }).catch(() => {})}
            >
              {queued ? (
                <Undo2 />
              ) : (
                <>
                  <ArrowRight />
                  待学习
                </>
              )}
            </button>
          )}
          {column === "unseen" && (
            <button
              {...actions("直接移到已学习")}
              className="oi-direct"
              onClick={() => void api("oi.progress", { pointId: point.id, completed: true }).catch(() => {})}
            >
              <Check />
              已学完
            </button>
          )}
        </div>
      </div>
    );
  }
  function grouped(column: Column) {
    const matching = new Set(lists[column].map((point) => point.id));
    const groups = [...topics.values()]
      .map((all) => ({ all, shown: all.filter((p) => matching.has(p.id)) }))
      .filter((group) => group.shown.length);
    const mostRecent = (group: Point[]) =>
      Math.max(...group.map((p) => (p.completedAt ? Date.parse(p.completedAt) : 0)));
    if (column === "completed") groups.sort((a, b) => mostRecent(b.shown) - mostRecent(a.shown));
    return groups.map(({ all, shown }) => {
      const first = all[0];
      return (
        <details
          className="oi-topic"
          key={topicKey(first)}
          open={keyword || topic || groups.length < 4 ? true : undefined}
        >
          <summary>
            <span>
              <small>{first.custom ? first.stageName : `${first.stageName} · 第 ${first.topicNumber} 课`}</small>
              <strong>{first.topicTitle}</strong>
            </span>
            <span className="oi-topic-count">
              {all.filter((p) => p.completed).length}/{all.length} 已学
            </span>
            <ChevronDown size={17} />
          </summary>
          <div className="oi-knowledge-list">{shown.map((point) => row(point, column))}</div>
        </details>
      );
    });
  }
  const customText = newItem?.content.trim().toLowerCase() ?? "";
  const matches = customText
    ? points.filter((p) => !p.completed && p.queuePosition == null && p.content.toLowerCase().includes(customText))
    : [];
  async function add(point?: Point) {
    if (!newItem || disabled) return;
    try {
      if (point) await api("oi.queue", { pointId: point.id, queued: true });
      else await api("oi.create", newItem);
      setNewItem(null);
      setStage("");
      setTopic("");
      setQuery("");
      setMobileColumn("queue");
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "添加失败");
    }
  }
  return (
    <div className="oi-learning" data-mobile-column={mobileColumn}>
      <div className="oi-top">
        <div className="oi-views">
          <button aria-pressed={true}>
            <BookOpen />
            知识点
          </button>
          <button disabled={disabled} onClick={() => void openNote()}>
            <NotebookPen />
            学习笔记 {notes.length || ""}
          </button>
        </div>
        <section className="oi-meter" aria-label="OI 学习进度">
          <span>
            已学习 {done} / {points.length}
          </span>
          <progress max={points.length || 1} value={done} />
          <b>{percent}%</b>
        </section>
      </div>
      <div className="oi-toolbar">
        <label className="oi-search">
          <Search size={19} />
          <input
            type="search"
            aria-label="搜索 OI 知识点"
            placeholder="搜索专题、算法或知识点"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          <span>阶段</span>
          <select
            aria-label="OI 学习阶段"
            value={stage}
            onChange={(event) => {
              setStage(event.target.value);
              setTopic("");
            }}
          >
            <option value="">全部阶段</option>
            {stages.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>专题</span>
          <select aria-label="OI 学习专题" value={topic} onChange={(event) => setTopic(event.target.value)}>
            <option value="">全部专题</option>
            {[...topics]
              .filter(([, [p]]) => !stage || stage === p.stageCode)
              .map(([key, [p]]) => (
                <option key={key} value={key}>
                  {p.custom ? p.topicTitle : `${p.stageName} · ${p.topicNumber}. ${p.topicTitle}`}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="oi-mobile-columns">
        {columns.map(({ key, title }) => (
          <button key={key} aria-pressed={mobileColumn === key} onClick={() => setMobileColumn(key)}>
            {title} {lists[key].length}
          </button>
        ))}
      </div>
      <div className="oi-board">
        {columns.map(({ key, title, Icon }) => (
          <section key={key} className={`panel oi-column oi-${key}`} aria-label={title + "知识点"}>
            <div className="oi-column-header">
              <div>
                <Icon size={21} />
                <h2>{title}</h2>
                <span className="oi-count">{lists[key].length}</span>
                {key === "queue" && (
                  <button
                    className="button primary small"
                    disabled={disabled}
                    onClick={() => {
                      setAddError("");
                      setNewItem({ id: newRequestKey(), content: "" });
                    }}
                  >
                    <Plus size={16} />
                    添加
                  </button>
                )}
              </div>
            </div>
            {lists[key].length ? (
              <div className="oi-topic-list">
                {key === "queue" ? lists.queue.map((p, i) => row(p, key, i)) : grouped(key)}
              </div>
            ) : (
              <div className="oi-empty">
                {keyword || stage || topic
                  ? "没有符合筛选的知识点"
                  : key === "queue"
                    ? "点击知识点旁的 → 加入，或直接添加。"
                    : key === "completed"
                      ? "勾选学完的知识点后会显示在这里。"
                      : "暂无尚未学习的知识点"}
              </div>
            )}
          </section>
        ))}
      </div>
      <p className="oi-footnote">勾选记录学习进度，取消勾选移回待学习。OI 学习不计分。</p>
      {newItem && (
        <Modal title="添加到待学习" onClose={() => setNewItem(null)}>
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              void add(matches.find((p) => p.content.toLowerCase() === customText));
            }}
          >
            <input
              autoFocus
              required
              aria-label="知识点名称"
              maxLength={300}
              placeholder="搜索已有知识点，或输入新内容"
              value={newItem.content}
              onChange={(e) => {
                setAddError("");
                setNewItem({ ...newItem, content: e.target.value });
              }}
            />
            {matches.slice(0, 6).map((point) => (
              <button
                key={point.id}
                type="button"
                disabled={disabled}
                className="oi-match"
                onClick={() => void add(point)}
              >
                {point.content}
                <Plus size={18} />
              </button>
            ))}
            {addError && <p role="alert">{addError}</p>}
            <button className="button primary" disabled={!customText || disabled}>
              {matches.some((p) => p.content.toLowerCase() === customText) ? "加入待学习" : "新建并加入待学习"}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
