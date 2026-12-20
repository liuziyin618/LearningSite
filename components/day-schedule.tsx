"use client";
import { useId, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from "react";
import { GripVertical, Plus, Trash2, ArrowUp, ArrowDown, CalendarClock } from "lucide-react";
import { useLearning } from "./learning-context";
import { Modal } from "./ui";
import { clockText, clockMinute, makeHomeworkPlan, WORD_STUDY_KIND, type DayScheduleItem, type PlanOptions, type PlanBlock } from "@/lib/homework-policy";
import type { HomeworkData } from "@/lib/homework";

type DayTemplate = HomeworkData["dayTemplates"][number];
const timeFields = [["arrivalMinute", "到家时间"], ["dinnerStartMinute", "晚饭开始"], ["dinnerEndMinute", "晚饭结束"], ["endMinute", "最晚结束"]] as const;
const getOptions = (value: PlanOptions): PlanOptions => ({ arrivalMinute: value.arrivalMinute, dinnerStartMinute: value.dinnerStartMinute, dinnerEndMinute: value.dinnerEndMinute, endMinute: value.endMinute, focusMinutes: value.focusMinutes, restMinutes: value.restMinutes });
const templateItems = (value: DayTemplate) => value.items as unknown as DayScheduleItem[];
const templateOptions = (value: DayTemplate) => value.options as unknown as PlanOptions;
function invalid(items: DayScheduleItem[], options: PlanOptions) {
  const p = makeHomeworkPlan(items, options);
  return items.some(i => !Number.isInteger(i.estimatedMinutes) || i.estimatedMinutes < 10 || i.estimatedMinutes > 600) || options.arrivalMinute >= options.endMinute || options.dinnerStartMinute >= options.dinnerEndMinute || options.dinnerEndMinute > options.endMinute || p.conflicts.length > 0 || p.overflowMinutes > 0 || !items.length;
}

const taskColors = ["#2563eb", "#7c3aed", "#00856b", "#b45309", "#be185d", "#0369a1"];

export function DayScheduleBoard({ items, onItems, options, onOptions, editable = true }: { items: DayScheduleItem[]; onItems: (items: DayScheduleItem[]) => void; options: PlanOptions; onOptions: (options: PlanOptions) => void; editable?: boolean }) {
  const { data, notify } = useLearning(), settings = data.homework!.settings;
  const [editing, setEditing] = useState<string | null>(null), [dragging, setDragging] = useState<string | null>(null);
  const [selected, setSelected] = useState(items[0]?.id ?? ""), [feedback, setFeedback] = useState("");
  const boardRef = useRef<HTMLDivElement>(null), timesRef = useRef<HTMLDetailsElement>(null);
  const preview = makeHomeworkPlan(items, options);
  const current = items.find(item => item.id === selected) ?? items[0];
  const currentBlocks = preview.blocks.filter(b => b.taskId === current?.id);
  const currentStart = current?.startMinute ?? currentBlocks[0]?.start ?? options.arrivalMinute;
  const durationLocked = !editable && data.homework!.tasks.some(t => t.id === current?.id && t.status === "running");
  const color = (id: string) => ({ "--task-color": taskColors[Math.max(0, items.findIndex(i => i.id === id)) % taskColors.length] } as CSSProperties);
  const number = (id: string) => items.findIndex(i => i.id === id) + 1;
  // 空闲按最多 10 分钟展示，遇到实际任务起点提前结束，保留非整十分钟的完整时段。
  const timeline: PlanBlock[] = [];
  for (let cursor = options.arrivalMinute; cursor < options.endMinute;) {
    const block = preview.blocks.find(b => b.start <= cursor && b.end > cursor);
    if (block && block.kind !== "free") { timeline.push({ ...block, start: cursor }); cursor = block.end; }
    else {
      const end = Math.min(cursor + 10, options.endMinute, ...preview.blocks.filter(b => b.start > cursor).map(b => b.start));
      timeline.push({ kind: "free", title: "空闲", start: cursor, end }); cursor = end;
    }
  }
  function select(id: string, side: "jobs" | "line", behavior: ScrollBehavior = "smooth") {
    setSelected(id);
    const nodes = boardRef.current?.querySelectorAll<HTMLElement>(side === "jobs" ? "[data-day-item]" : "[data-timeline-task]");
    const node = [...(nodes ?? [])].find(node => (side === "jobs" ? node.dataset.dayItem : node.dataset.timelineTask) === id);
    if (node?.parentElement) {
      const pane = node.parentElement;
      const top = node.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 12;
      pane.scrollTo({ top: Math.max(0, top), behavior });
    }
  }
  function patch(id: string, fields: Partial<DayScheduleItem>) { onItems(items.map(item => item.id === id ? { ...item, ...fields } : item)); }
  function resize(id: string, value: number) {
    if (!Number.isFinite(value)) return;
    const at = items.findIndex(i => i.id === id);
    onItems(items.map((item, i) => ({ ...item, ...(item.id === id ? { estimatedMinutes: value } : {}), ...(i > at ? { startMinute: null } : {}) })));
    setFeedback(`学习时长已改为 ${value} 分钟，后面的作业自动顺延。`);
  }
  function automatic() { onItems(items.map(item => ({ ...item, startMinute: null }))); setFeedback("已按左侧顺序重新安排，自动避开晚饭和休息。"); }
  function nudge(delta: number) {
    if (!current) return;
    let minute = currentStart + delta;
    if (minute >= options.dinnerStartMinute && minute < options.dinnerEndMinute) minute = delta > 0 ? options.dinnerEndMinute : options.dinnerStartMinute - 10;
    move(current.id, undefined, minute);
  }
  function move(id: string, targetId?: string, minute?: number) {
    const item = items.find(item => item.id === id); if (!item || targetId === id) return;
    const rest = items.filter(item => item.id !== id);
    let at = targetId ? rest.findIndex(item => item.id === targetId) : rest.length;
    if (targetId && items.findIndex(row => row.id === targetId) > items.findIndex(row => row.id === id)) at += 1;
    if (minute !== undefined) {
      if (minute < options.arrivalMinute || minute >= options.endMinute) { notify("开始时间需在当天起止时间内", true); return; }
      if (minute >= options.dinnerStartMinute && minute < options.dinnerEndMinute) { notify("这是晚饭时段，请修改晚饭时间或选择其它时段", true); return; }
      at = rest.findIndex(row => { const block = preview.blocks.find(b => b.taskId === row.id); return block && block.start >= minute; });
    }
    if (at < 0) at = rest.length;
    const result = [...rest.slice(0, at), { ...item, startMinute: minute ?? null }, ...rest.slice(at)];
    onItems(result.map((row, i) => minute === undefined || i > at ? { ...row, startMinute: null } : row));
    setSelected(id); setDragging(null);
    requestAnimationFrame(() => { if (boardRef.current) { select(id, "line", "auto"); select(id, "jobs", "auto"); } });
    setFeedback(minute === undefined ? "顺序已调整，时间表已重新安排。" : `${item.title} 改为 ${clockText(minute)} 开始，后面的作业自动顺延。`);
  }
  function drop(event: DragEvent, targetId?: string, minute?: number) { event.preventDefault(); move(event.dataTransfer.getData("application/x-homework") || dragging || "", targetId, minute); }
  function touchMove(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse" || !dragging) return;
    event.preventDefault();
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-schedule-scroll]");
    if (hit) { const box = hit.getBoundingClientRect(); if (event.clientY > box.bottom - 35) hit.scrollBy(0, 25); if (event.clientY < box.top + 35) hit.scrollBy(0, -25); }
  }
  function touchDrop(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse" || !dragging) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-drop-minute],[data-drop-item]");
    if (hit) move(dragging, hit.dataset.dropItem, hit.dataset.dropMinute === undefined ? undefined : Number(hit.dataset.dropMinute));
    setDragging(null);
  }
  function add() { const id = crypto.randomUUID(); onItems([...items, { id, title: "新的作业", subject: settings.subjects[0], kind: "写作业", requirements: "", estimatedMinutes: 20 }]); setEditing(id); setSelected(id); }
  function editDay(field?: string) { if (timesRef.current) { timesRef.current.open = true; timesRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" }); if (field) timesRef.current.querySelector<HTMLInputElement>(`[aria-label="${field}"]`)?.focus({ preventScroll: true }); } }
  return <div className="hw-day-board" ref={boardRef}>
    <details className="hw-day-times" ref={timesRef}><summary><CalendarClock size={17} />到家、晚饭和休息设置 · {clockText(options.arrivalMinute)}—{clockText(options.endMinute)} · 点击修改</summary><div className="hw-plan-fields">{timeFields.map(([key, label]) => <label key={key}>{label}<input aria-label={label} type="time" required step={60} value={clockText(options[key])} onChange={e => { if (!e.target.value) return; onOptions({ ...options, [key]: clockMinute(e.target.value) }); automatic(); }} /></label>)}{[["focusMinutes", "连续学习（分钟）"], ["restMinutes", "休息远眺（分钟）"]].map(([key, label]) => <label key={key}>{label}<input aria-label={label} type="number" required min={10} max={key === "focusMinutes" ? 120 : 60} step={1} value={options[key as "focusMinutes"]} onChange={e => { onOptions({ ...options, [key]: Math.max(10, Number(e.target.value)) }); automatic(); }} /></label>)}</div></details>
    <div className="hw-schedule-guide"><strong>① 点选作业 → ② 改开始时间 / 时长 → ③ 确认保存</strong><span>两边相同编号、颜色就是同一项作业。右侧作业块也可以点选。</span></div>
    {current && <div className="hw-time-editor" style={color(current.id)}><strong><b className="hw-task-number">{number(current.id)}</b>正在调整：{current.title}</strong><div className="hw-time-inputs"><label>开始时间<input aria-label="开始时间" type="time" step={60} required value={clockText(currentStart)} onChange={e => { if (e.target.value) move(current.id, undefined, clockMinute(e.target.value)); }} /></label><label>学习时长（分钟）<input aria-label="学习时长（分钟）" disabled={durationLocked} type="number" min={10} max={600} step={1} required value={current.estimatedMinutes} onChange={e => resize(current.id, Number(e.target.value))} /></label></div><div className="hw-time-nudge"><button type="button" disabled={currentStart - 10 < options.arrivalMinute} onClick={() => nudge(-10)}>提前 10 分钟</button><button type="button" disabled={currentStart + 10 >= options.endMinute} onClick={() => nudge(10)}>推迟 10 分钟</button></div><small>{durationLocked ? "正在进行的作业需先暂停，才可改学习时长。" : "时长精确到分钟（如 15 分钟），后续作业自动顺延；确认保存后生效。"}</small></div>}
    <div className="hw-day-columns" data-dragging={Boolean(dragging)}>
      <section className="hw-day-jobs" aria-label="作业列表"><header><h3>① 选择作业</h3>{editable && <button type="button" className="button secondary small" onClick={add}><Plus size={15} />新增作业</button>}</header><div className="hw-day-scroll" data-schedule-scroll>
        {items.map((item, index) => { const blocks = preview.blocks.filter(b => b.taskId === item.id); return <article className={`hw-day-job ${dragging === item.id ? "dragging" : ""} ${current?.id === item.id ? "selected" : ""}`} style={color(item.id)} key={item.id} data-day-item={item.id} data-drop-item={item.id} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, item.id)}>
          <div className="hw-day-job-head"><button type="button" className="hw-drag-handle" draggable aria-label={`拖动${item.title}`} onDragStart={e => { e.dataTransfer.setData("application/x-homework", item.id); e.dataTransfer.effectAllowed = "move"; setDragging(item.id); setSelected(item.id); }} onDragEnd={() => setDragging(null)} onPointerDown={e => { if (e.pointerType !== "mouse") { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDragging(item.id); setSelected(item.id); } }} onPointerMove={touchMove} onPointerUp={touchDrop} onPointerCancel={() => setDragging(null)}><GripVertical size={20} /></button><button type="button" className="hw-day-job-title" aria-label={`选择${item.title}`} aria-pressed={current?.id === item.id} onClick={() => select(item.id, "line")}><b className="hw-task-number">{index + 1}</b>{item.title}</button></div>
          <button type="button" className="hw-job-range" onClick={() => select(item.id, "line")} aria-label={`调整${item.title}的时间`}>{blocks.map(b => `${clockText(b.start)}—${clockText(b.end)}`).join(" / ")}<span>共 {item.estimatedMinutes} 分钟 · 点击调整</span></button>
          <p>{item.subject}{item.kind === WORD_STUDY_KIND && " · 单词任务"}{current?.id === item.id && " · 已选中 →"}</p>
          <div className="hw-day-job-actions"><button type="button" className="icon-button" aria-label={`上移${item.title}`} disabled={index === 0} onClick={() => move(item.id, items[index - 1].id)}><ArrowUp size={15} /></button><button type="button" className="icon-button" aria-label={`下移${item.title}`} disabled={index === items.length - 1} onClick={() => move(item.id, items[index + 1].id)}><ArrowDown size={15} /></button>{editable && <button type="button" className="text-button" onClick={() => { setSelected(item.id); setEditing(editing === item.id ? null : item.id); }}>{editing === item.id ? "收起" : "编辑内容"}</button>}{editable && <button type="button" className="icon-button red" aria-label={`删除${item.title}`} disabled={item.kind === WORD_STUDY_KIND} onClick={() => onItems(items.filter(r => r.id !== item.id))}><Trash2 size={15} /></button>}</div>
          {editable && editing === item.id && <div className="hw-day-job-fields"><label>任务名称<input aria-label="任务名称" required maxLength={150} value={item.title} onChange={e => patch(item.id, { title: e.target.value })} /></label><label>科目<select aria-label="模板作业科目" value={item.subject} disabled={item.kind === WORD_STUDY_KIND} onChange={e => patch(item.id, { subject: e.target.value })}>{[...new Set([...settings.subjects, item.subject])].map(s => <option key={s}>{s}</option>)}</select></label><label>类型<select aria-label="模板作业类型" value={item.kind} disabled={item.kind === WORD_STUDY_KIND} onChange={e => patch(item.id, { kind: e.target.value })}>{settings.kinds.filter(k => k !== WORD_STUDY_KIND || item.kind === k).map(k => <option key={k}>{k}</option>)}</select></label><label>具体要求<textarea aria-label="具体要求" rows={2} maxLength={4000} value={item.requirements} onChange={e => patch(item.id, { requirements: e.target.value })} /></label></div>}
        </article>; })}
        {!items.length && <p className="notice subtle">新增或勾选作业，即可安排时间。</p>}
      </div></section>
      <section className="hw-day-line" aria-label="当天时间线"><header><h3>对应时间表</h3><button type="button" className="text-button" onClick={automatic}>按顺序自动排</button></header>

        <div className="hw-day-scroll" data-schedule-scroll>{timeline.map((block, i) => {
          const study = block.kind === "study" && block.taskId, meal = block.kind === "meal", rest = block.kind === "rest";
          const more = study && timeline.slice(0, i).some(b => b.taskId === block.taskId);
          return <button type="button" className={`hw-time-slot ${block.kind} ${study && current?.id === block.taskId ? "selected" : ""}`} style={study ? color(block.taskId!) : undefined} key={`${block.start}-${i}`} data-drop-minute={block.start} data-timeline-task={block.taskId} onDragOver={e => { if (!meal) e.preventDefault(); }} onDrop={e => drop(e, undefined, block.start)} aria-label={study ? `${clockText(block.start)} 时段，${number(block.taskId!)}号 ${block.title}，点击调整` : meal ? `${clockText(block.start)} 晚饭，点击修改` : rest ? `${clockText(block.start)} 休息，点击修改` : `${clockText(block.start)} 空闲，点击安排选中作业`} onClick={() => { if (study) select(block.taskId!, "jobs"); else if (meal || rest) editDay(meal ? "晚饭开始" : "连续学习（分钟）"); else if (current) move(current.id, undefined, block.start); }}>
            <time>{clockText(block.start)}<span>—{clockText(block.end)}</span></time><span>{study && <b className="hw-task-number">{number(block.taskId!)}</b>}{block.title}<small>{study ? `${more ? "接着学习 · " : ""}${block.end - block.start} 分钟 · 点击调整` : meal ? "点击修改晚饭时间" : rest ? "点击修改休息设置" : current ? `点此安排 ${number(current.id)} 号作业` : "请先选择作业"}</small></span>
          </button>;
        })}</div>
      </section>
    </div>
    {feedback && <p className="hw-schedule-feedback" aria-live="polite">{feedback}</p>}
    <p className={`notice ${invalid(items, options) ? "hw-warning" : "subtle"}`} role="status">{items.length} 项作业 · 学习 {preview.studyMinutes} 分钟 · 预计 {clockText(preview.finishMinute)} 结束{preview.overflowMinutes > 0 && ` · 超出 ${preview.overflowMinutes} 分钟，请减少时长或延后结束时间`}{preview.conflicts.length > 0 && ` · ${preview.conflicts.join("；")}，请修改开始时间或点击“按顺序自动排”`}</p>
  </div>;
}

export function DayTemplateLibrary({ onClose }: { onClose: () => void }) {
  const { data, api, busy } = useLearning(), hw = data.homework!;
  const [editing, setEditing] = useState<DayTemplate | "new" | null>(null);
  if (editing) return <DayTemplateEditor template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />;
  return <Modal title="设置整日作业模板" wide onClose={onClose}><p className="notice subtle">一个模板保存一整天的作业、顺序和时间线，可为上学日、周末分别设置。编辑模板不会改变已派发作业。</p><div className="hw-template-list">{hw.dayTemplates.map(t => <article key={t.id}><div><strong>{t.title}</strong><p>{templateItems(t).length} 项作业 · 含单词学习 · {clockText(templateOptions(t).arrivalMinute)}—{clockText(templateOptions(t).endMinute)}</p><p>{t.weekdays.map(d => `周${"日一二三四五六"[d]}`).join("、")}</p></div><button type="button" className="button secondary small" onClick={() => setEditing(t)}>编辑整日安排</button><button type="button" className="text-button red" disabled={busy} onClick={() => api("homework.day-template-remove", { id: t.id }).catch(() => {})}>删除模板</button></article>)}</div><button type="button" className="button primary" onClick={() => setEditing("new")}><Plus size={17} />新增整日模板</button></Modal>;
}
function DayTemplateEditor({ template, onClose }: { template: DayTemplate | null; onClose: () => void }) {
  const formId = useId();
  const { data, api, busy } = useLearning(), hw = data.homework!;
  const [title, setTitle] = useState(template?.title ?? "新的整日安排"), [weekdays, setWeekdays] = useState(template?.weekdays ?? [0,1,2,3,4,5,6]);
  const [items, setItems] = useState<DayScheduleItem[]>(template ? templateItems(template) : [{ id: "daily-words", title: WORD_STUDY_KIND, subject: "英语", kind: WORD_STUDY_KIND, requirements: "完成单词学习、历史复习和听写巩固", estimatedMinutes: 20 }]);
  const [options, setOptions] = useState<PlanOptions>(template ? templateOptions(template) : getOptions(hw.settings));
  return <Modal title={template ? "编辑整日模板" : "新增整日模板"} wide onClose={onClose} footer={<button form={formId} className="button primary" disabled={busy || !weekdays.length || invalid(items, options)}>{busy ? "正在保存…" : "保存整日模板"}</button>}><form id={formId} className="stack-form hw-day-editor" onSubmit={async e => { e.preventDefault(); if (busy || invalid(items, options)) return; try { await api("homework.day-template-save", { id: template?.id, title, weekdays, options, items }); onClose(); } catch {} }}><label>模板名称<input aria-label="模板名称" required maxLength={150} value={title} onChange={e => setTitle(e.target.value)} /></label><fieldset className="hw-weekdays"><legend>适用星期</legend>{["日","一","二","三","四","五","六"].map((day,i) => <label className="checkbox-label" key={i}><input type="checkbox" checked={weekdays.includes(i)} onChange={e => setWeekdays(e.target.checked ? [...weekdays, i] : weekdays.filter(d => d !== i))} />周{day}</label>)}</fieldset><DayScheduleBoard items={items} onItems={setItems} options={options} onOptions={setOptions} /></form></Modal>;
}

export function DayTemplateApply({ day, onClose, onTemplates }: { day: string; onClose: () => void; onTemplates: () => void }) {
  const formId = useId();
  const { data, api, busy } = useLearning(), hw = data.homework!;
  const weekday = new Date(`${day}T12:00:00+08:00`).getUTCDay();
  const [selected, setSelected] = useState(() => hw.dayTemplates.find(t => t.weekdays.includes(weekday))?.id ?? hw.dayTemplates[0]?.id ?? "");
  const template = hw.dayTemplates.find(t => t.id === selected);
  const [items, setItems] = useState<DayScheduleItem[]>(template ? templateItems(template) : []), [options, setOptions] = useState<PlanOptions>(template ? templateOptions(template) : getOptions(hw.settings));
  const already = hw.tasks.some(t => t.templateKey?.startsWith(`day-template:${selected}:${day}:`));
  return <Modal title={`${day} · 整日安排草稿`} wide onClose={onClose} footer={<button form={formId} className="button primary" disabled={busy || !template || already || invalid(items, options)}>{busy ? "正在生成…" : "确认生成并发布时间表"}</button>}><form id={formId} className="stack-form hw-day-editor" onSubmit={async e => { e.preventDefault(); if (busy || already || invalid(items, options)) return; try { await api("homework.day-template-generate", { id: selected, date: day, options, items }); onClose(); } catch {} }}><div className="hw-draft-intro"><label>选择整日模板<select aria-label="选择整日模板" value={selected} onChange={e => { const t = hw.dayTemplates.find(t => t.id === e.target.value)!; setSelected(t.id); setItems(templateItems(t)); setOptions(templateOptions(t)); }}>{hw.dayTemplates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label><button type="button" className="button secondary small" onClick={onTemplates}>设置作业模板</button></div>{template && !template.weekdays.includes(weekday) && <p className="notice subtle">此模板通常不在当天使用，仍可调整后手动生成。</p>}{already && <p className="notice">当天已经从此模板生成，请关闭后点击“安排时间表”调整已有作业，不会重复派发。</p>}<p className="fine muted">修改只用于本次安排。确认后同时生成作业并发布时间表；如需长期复用，请在模板设置中编辑。</p><DayScheduleBoard items={items} onItems={setItems} options={options} onOptions={setOptions} /></form></Modal>;
}

export function DayPlanEditor({ day, onClose }: { day: string; onClose: () => void }) {
  const formId = useId();
  const { data, api, busy } = useLearning(), hw = data.homework!, saved = hw.days.find(d => d.dateKey === day);
  const eligible = hw.tasks.filter(t => !["pending", "completed", "cancelled"].includes(t.status));
  const [options, setOptions] = useState<PlanOptions>(getOptions(saved ?? hw.settings));
  const [items, setItems] = useState<DayScheduleItem[]>(() => {
    const blocks = (saved?.blocks ?? []) as unknown as PlanBlock[], ids = [...new Set(blocks.flatMap(b => b.taskId ? [b.taskId] : []))];
    const previous = ids.flatMap(id => eligible.find(t => t.id === id) ?? []);
    const chosen = previous.length ? previous : eligible.filter(t => t.plannedDate <= day);
    return chosen.map(t => ({ id: t.id, title: t.title, subject: t.subject, kind: t.kind, requirements: t.requirements, estimatedMinutes: t.estimatedMinutes, startMinute: blocks.find(b => b.taskId === t.id)?.start ?? null }));
  });
  return <Modal title={`${day} 安排时间表`} wide onClose={onClose} footer={<button form={formId} className="button primary" disabled={busy || invalid(items, options)}>{busy ? "正在发布…" : "确认并发布时间表"}</button>}><form id={formId} className="stack-form hw-day-editor" onSubmit={async e => { e.preventDefault(); if (busy || invalid(items, options)) return; try { await api("homework.plan", { date: day, taskIds: items.map(i => i.id), starts: Object.fromEntries(items.filter(i => i.startMinute != null).map(i => [i.id, i.startMinute])), durations: Object.fromEntries(items.map(i => [i.id, i.estimatedMinutes])), options }); onClose(); } catch {} }}><details className="hw-day-times"><summary>选择当天需要安排的已有作业</summary><div className="hw-plan-select">{eligible.map(t => <label className="checkbox-label" key={t.id}><input type="checkbox" checked={items.some(i => i.id === t.id)} onChange={e => setItems(e.target.checked ? [...items, { id: t.id, title: t.title, subject: t.subject, kind: t.kind, requirements: t.requirements, estimatedMinutes: t.estimatedMinutes }] : items.filter(i => i.id !== t.id))} />{t.title} · {t.estimatedMinutes} 分钟</label>)}</div></details><DayScheduleBoard editable={false} items={items} onItems={setItems} options={options} onOptions={setOptions} /></form></Modal>;
}
