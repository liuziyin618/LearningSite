"use client";
import { MathSolution } from "./math-solution";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, CheckCheck, Equal, LockKeyhole, Play, Timer, Trophy } from "lucide-react";
import { useLearning } from "./learning-context";
import { Badge } from "./ui";
import { MathImprovementBonus } from "./math-improvement-bonus";
import { formatDuration, shortDate } from "../lib/time";
import { fractionPolynomial } from "../lib/fraction-game";
import { FACTOR_STAGES, stageReward, stageEncouragement, stageSpeedRule, factorSpeedStep } from "../lib/factor-game";
import { EQUATION_STAGES, EQUATION_SKILLS, EQUATION_TITLE, EQUATION_TOTAL, equationSourceText, equationMethodHint, type EquationValues } from "../lib/equation-game";
import { equationRuleCode, EQUATION_REPEAT_RULE } from "../lib/equation-rewards";
import { parseRootSet, type EquationTerm } from "../lib/equation-algebra";
import type { PublicEquationRun } from "../lib/equation-learning";

const clock = (ms: number) => { const n = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
const nameOf = (stage: number) => `${EQUATION_STAGES[stage - 1].name} · ${EQUATION_STAGES[stage - 1].title}`;
const freshValues = (): EquationValues => ({ kind: "finite", roots: "", excluded: "", diagnosis: "" });
export function EquationTopicCard({ onStart }: { onStart: (mode: string, stage: number) => void }) {
  const { data, busy } = useLearning(), topic = data.math!.equation, child = data.actor.role === "child" || data.mathTesting === true;
  const amount = (code: string, fallback: number) => formatDuration(data.rules.find(r => r.code === equationRuleCode(code))?.rewardSeconds ?? fallback * 60);
  return <article className="math-topic-card equation-topic-card" aria-label={EQUATION_TITLE}>
    <div className="math-topic-title"><span className="stat-icon blue"><Equal size={26} /></span><div><h3>{EQUATION_TITLE}</h3></div></div>
    <p>解完整、验得准。把移项、因式分解、去分母和二次方程串成完整能力，并识别漏解、增根与错误变形。</p>
    <div className="math-topic-tags"><span>每轮40题 · {topic.durationMs / 60000}分钟</span><span>每题2.5分 · 首次作答计分</span><span>{Object.keys(EQUATION_SKILLS).length}种题型 · 随机变式</span><span>全程实数范围</span></div>
    <div className="math-auto-completion"><strong>已通关 {topic.stats.passedStages} / 5 关</strong><div className="progress-track"><span style={{ width: `${topic.stats.passedStages * 20}%` }} /></div><p>100分通关并解锁下一关；五关全通自动完成。任何关卡都可不限时练习；前四关通关后练习，第五关可重复挑战。</p></div>
    <details className="fraction-method"><summary>作答方式、验根和奖励规则</summary><p>先选择“有限个实数解／无实数解／定义域内恒等”。多个根用逗号分隔；接受根的顺序交换、等价分数和根式，如 -3/2、sqrt(2)、(1±sqrt(5))/2。分式方程还需填写原式分母不能为0的排除值；约去因式后限制仍保留。辨析题需同时判断题中变形并求原方程的解。</p><p>错误只在页面提示，不弹窗；必须改对才能继续，同题多次错只记一道错题。基础奖励只取最高档，只有100分通关才叠加提前完成奖；练习、超时、退出无奖励。奖励系数在管理员中独立配置，开局保存，家长审核后入账；自主学习自动记录。</p></details>
    <div className="math-stage-list">{topic.stages.map(s => {
      const base = FACTOR_STAGES[s.stage - 1];
      return <section className={`math-stage-card ${s.passed ? "passed" : s.unlocked ? "unlocked" : "locked"}`} key={s.stage} aria-label={`方程${s.name}`}>
        <div className="math-stage-heading"><span className="math-stage-number">{s.passed ? <CheckCheck size={20} /> : s.unlocked ? s.stage : <LockKeyhole size={18} />}</span><div><h4>{s.name} · {s.title}</h4><span>{s.passed ? s.repeatable ? "已通关 · 可重复挑战" : "已通关 · 可继续练习" : s.unlocked ? "可挑战" : "通关前一关后解锁"}</span></div></div>
        <p>{s.skills.map(skill => EQUATION_SKILLS[skill]).join("、")}。每轮覆盖本关所有类型，再按近期薄弱点补充随机变式。</p>
        <p className="math-stage-reward">100分：+{amount(stageReward(s.stage), base.perfectMinutes)}{base.nearMinutes > 0 && <>；97分以上未满分：+{amount(stageReward(s.stage, false), base.nearMinutes)}</>}；95分、未命中更高档：+{amount(stageEncouragement(s.stage), base.encouragementMinutes)}。只有满分时，每完整提前{factorSpeedStep(5, s.stage) / 1000}秒另加{amount(stageSpeedRule(s.stage), s.stage >= 3 ? 10 : 5)}。</p>
        {s.repeatable && <p className="fine">第五关再次满分且比上次更快，另加“提速秒数×5÷10”向下取整的份数，每份{formatDuration(data.rules.find(r => r.code === EQUATION_REPEAT_RULE)?.rewardSeconds ?? 60)}。上次满分：{s.previousElapsedMs === null ? "尚无" : clock(s.previousElapsedMs)}。</p>}
        <div className="math-start-actions"><button className="button secondary" disabled={busy || !child} onClick={() => onStart("practice", s.stage)}><BookOpen size={16} />学习练习</button><button className="button primary" disabled={busy || !child || !s.unlocked || s.passed && !s.repeatable} onClick={() => onStart("challenge", s.stage)}><Play size={16} />{s.passed ? s.repeatable ? "再次挑战" : "已通关" : "开始挑战"}</button></div>
      </section>;
    })}</div>
  </article>;
}

export function EquationHistory({ onView }: { onView: (id: string) => void }) {
  const { data } = useLearning(), topic = data.math!.equation;
  const attempted = topic.skills.filter(s => s.total).sort((a, b) => a.correct / a.total - b.correct / b.total || b.total - a.total);
  return <>{attempted.length > 0 && <section className="panel"><div className="panel-title"><h2>方程能力与错因</h2><span className="fine muted">近30轮 · 后续题组优先加强薄弱类型</span></div><div className="equation-error-tags">{topic.errors.filter(e => e.count).map(e => <span key={e.code}>{e.name}<strong>{e.count}题</strong></span>)}</div><div className="math-skill-grid">{attempted.slice(0, 9).map(s => <div key={s.code}><span>{s.name}</span><strong>{Math.round(s.correct / s.total * 100)}%</strong><div className="progress-track"><span style={{ width: `${s.correct / s.total * 100}%` }} /></div><small>{s.correct}/{s.total}题首次正确</small></div>)}</div><details className="fraction-method"><summary>查看全部题型覆盖</summary><div className="equation-coverage">{topic.skills.map(s => <span key={s.code}>{s.name}：{s.total ? `${s.correct}/${s.total}` : "待练习"}</span>)}</div></details></section>}
    {topic.recent.length > 0 && <section className="panel"><div className="panel-title"><h2>方程与验根 · 练习与挑战记录</h2></div><div className="math-history">{topic.recent.map(r => <button key={r.id} className="math-history-row" onClick={() => onView(r.id)}><span><strong>{nameOf(r.stage)} · {r.mode === "challenge" ? "挑战" : "练习"}</strong><small>{shortDate(r.startedAt)} · {r.status === "expired" ? "超时" : r.status === "abandoned" ? "已退出" : "已完成"}</small></span><strong>{r.points}分<small>{r.correct}/{r.attempted}题 · {clock(r.elapsedMs ?? 0)}</small></strong><span>查看复盘 →</span></button>)}</div></section>}</>;
}

function Term({ value }: { value: EquationTerm }) {
  if (value.denominator.length === 1 && value.denominator[0] === 1) return <span>{fractionPolynomial(value.numerator)}</span>;
  return <span className="fraction-expression"><span>{fractionPolynomial(value.numerator)}</span><span>{fractionPolynomial(value.denominator)}</span></span>;
}
function Equation({ problem }: { problem: NonNullable<PublicEquationRun["current"]> }) {
  if (problem.display !== equationSourceText(problem.source)) return <div className="equation-expression" role="math" aria-label={problem.display}>{problem.display}</div>;
  const side = (terms: EquationTerm[]) => terms.map((t, i) => <span className="equation-term" key={i}>{i > 0 && <span className="equation-plus">+</span>}<Term value={t} /></span>);
  return <div className="equation-expression" role="math" aria-label={problem.display}><span className="equation-side">{side(problem.source.left)}</span><span className="equation-equals">=</span><span className="equation-side">{side(problem.source.right)}</span></div>;
}
const solutionText = (s: { kind: string; roots: string[]; excluded: string[] }) => `${s.kind === "all" ? "定义域中的所有实数" : s.kind === "none" ? "无实数解" : `x = ${s.roots.join("，")}`}${s.excluded.length ? `；原式排除 x = ${s.excluded.join("，")}` : ""}`;

export function EquationGame({ initial, onClose }: { initial: PublicEquationRun; onClose: () => void }) {
  const { data, api, busy, refresh } = useLearning();
  const [run, setRun] = useState(initial), [values, setValues] = useState(freshValues), [error, setError] = useState(""), [wrongOnly, setWrongOnly] = useState(true), [now, setNow] = useState(Date.parse(initial.serverNow));
  const form = useRef<HTMLFormElement | null>(null), sending = useRef(false), offset = useRef(0);
  const done = run.status !== "active", child = data.actor.role === "child" || data.mathTesting === true, problem = run.current;
  const remaining = run.deadlineAt ? Date.parse(run.deadlineAt) - now : null, timedOut = run.timedOut || remaining !== null && remaining < 0;
  const receive = async (next: PublicEquationRun) => { setRun(next); offset.current = Date.parse(next.serverNow) - Date.now(); setNow(Date.parse(next.serverNow)); if (next.status !== "active") await refresh(); };
  useEffect(() => { offset.current = Date.parse(initial.serverNow) - Date.now(); const timer = setInterval(() => setNow(Date.now() + offset.current), 200); return () => clearInterval(timer); }, []);
  useEffect(() => { setValues(run.last?.index === run.cursor && !run.last.solved ? run.last.values : freshValues()); setError(""); }, [run.cursor]);
  const fields = () => [...(form.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("[data-equation-field]:not(:disabled)") ?? [])];
  useEffect(() => { if (!done && !busy) fields()[0]?.focus(); }, [run.cursor, done, busy]);
  const submit = async () => {
    if (sending.current || busy || !child || !problem) return;
    try {
      if (values.kind === "finite" && !values.roots.trim()) throw new Error("请填写全部实数根，多个根用逗号分隔。");
      parseRootSet(values.roots); parseRootSet(values.excluded);
      if (problem.diagnosis && !values.diagnosis) throw new Error("请选择对题中变形的判断。");
    } catch (e) { setError(e instanceof Error ? e.message : "请检查输入格式"); return; }
    sending.current = true; setError("");
    try { await receive(await api("math.equation.answer", { id: run.id, index: run.cursor, values }, false)); }
    catch { try { await receive(await api("math.equation.get", { id: run.id }, false)); } catch {} }
    finally { sending.current = false; }
  };
  const keyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); if (!e.repeat) void submit(); return; }
    const target = e.target as HTMLInputElement | HTMLSelectElement | HTMLButtonElement, all = fields(), index = all.indexOf(target);
    if (index < 0) return;
    if (e.key === "Enter" && target.tagName !== "BUTTON") { e.preventDefault(); if (!e.repeat) all[index + 1]?.focus(); return; }
    if (target.tagName !== "INPUT" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const input = target as HTMLInputElement, start = input.selectionStart ?? 0, end = input.selectionEnd ?? start, back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (start !== end || (back ? start > 0 : end < input.value.length)) {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const position = start !== end ? back ? start : end : back ? start - 1 : end + 1; input.setSelectionRange(position, position); } return;
    }
    e.preventDefault(); const next = all[index + (back ? -1 : 1)]; next?.focus();
    if (next?.tagName === "INPUT") { const text = next as HTMLInputElement, position = back ? text.value.length : 0; text.setSelectionRange(position, position); }
  };
  const close = async () => { onClose(); await refresh(); };
  if (done) {
    const submission = data.submissions.find(s => s.id === run.rewardSubmissionId), wrong = run.review.filter(a => !a.correct), visible = wrongOnly ? wrong : run.review;
    return <div className="factor-results equation-results"><button className="text-button" onClick={close}>← 返回数学学习</button><section className="panel factor-result-hero"><span className="reward-icon"><Trophy size={36} /></span><span className="eyebrow blue">{nameOf(run.stage)}</span><h2>{run.status === "expired" ? "已超时，挑战失败" : run.status === "abandoned" ? "本轮已退出" : run.passed ? "100分，闯关成功！" : "本轮完成，继续练强"}</h2><div className="factor-result-number">{run.points}<small>/100分</small></div><p>首次答对 {run.correct}/{run.attempted}题 · 完成 {run.cursor}/{run.total}题 · 用时 {clock(run.elapsedMs ?? 0)}</p>
      {run.rewardSubmissionId ? <><p className="notice subtle" role="status">{formatDuration(run.rewardSeconds)} 编程时间奖励：{submission?.status === "approved" ? "已入账" : submission?.status === "voided" ? "已作废" : submission?.status === "rejected" ? "已退回" : "已申请，等待家长审核"}。</p><p className="factor-reward-breakdown">基础奖励 {formatDuration(run.baseRewardSeconds)} + 提前完成奖 {formatDuration(run.timeBonusSeconds)}；未满分不叠加提前完成奖。</p></> : <p className="muted">{run.mode === "practice" ? "学习练习不计奖。" : timedOut ? "超时不计通关、不奖励，成绩和错题已保留。" : run.eligible ? "成绩已保存，奖励规则未启用。" : "未达到95分，不奖励也不扣分。"}</p>}
      {run.improvement.repeat && run.improvement.improved && run.rewardSubmissionId && <MathImprovementBonus stage={run.stage} improvement={run.improvement} originalSeconds={run.baseRewardSeconds + run.timeBonusSeconds} totalSeconds={run.rewardSeconds} />}
      {run.passed && <p>{run.stage < 5 ? "下一关已解锁。本关可继续不限时练习。" : "五关全通，课题自动完成；第五关仍可继续挑战。"}</p>}
      <button className="button secondary" onClick={close}>返回课题，继续学习</button></section>
      {run.review.length > 0 && <section className="panel"><div className="panel-title"><h2>方程复盘 · {wrong.length}道首次错题</h2><label className="checkbox-label"><input type="checkbox" checked={wrongOnly} onChange={e => setWrongOnly(e.target.checked)} />只看错题</label></div>{visible.map(a => <details className={`factor-review ${a.correct ? "correct" : "wrong"}`} key={a.index}><summary><Badge status={a.correct ? "approved" : "rejected"}>{a.correct ? "正确" : "需加强"}</Badge><strong>第{a.index + 1}题 · {EQUATION_SKILLS[a.problem.skill]}</strong><span>查看解法</span></summary><Equation problem={a.problem} /><p>首次填写：{a.values.kind === "finite" ? a.values.roots : a.values.kind === "none" ? "无实数解" : "恒等"}；排除值：{a.values.excluded || "无"}</p><p>正确结论：{solutionText(a.solution)}</p>{a.steps.map((step, i) => <p key={i}>{step}</p>)}</details>)}{!visible.length && <p className="muted">本轮没有首次错题；取消筛选可查看全部解法。</p>}</section>}</div>;
  }
  return <section className="factor-game equation-game" aria-label="方程与验根游戏"><div className="factor-game-top"><button className="text-button" onClick={async () => { if (!child) return close(); if (!confirm("退出本轮？已答记录保留，本轮不发奖励。")) return; try { await receive(await api("math.equation.abandon", { id: run.id }, false)); } catch {} }}>退出本轮</button><span>{nameOf(run.stage)} · {run.mode === "challenge" ? "限时挑战" : "学习练习"}</span><strong className={remaining !== null && remaining < 60000 ? "urgent" : ""}><Timer size={18} />{remaining === null ? clock(now - Date.parse(run.startedAt)) : timedOut ? `超时 +${clock(-remaining)}` : clock(remaining)}</strong></div>
    <div className="factor-game-score"><span>第 <b>{run.cursor + 1}</b> / {run.total}题</span><span>当前得分 <b>{run.points}</b> /100</span><span>每题2.5分 · 首次作答计分</span></div><div className="progress-track"><span style={{ width: `${run.cursor / run.total * 100}%` }} /></div>
    {timedOut && <div className="factor-timeout-notice" role="status" aria-label="方程超时提示">已超过{run.durationMs / 60000}分钟，挑战失败；可以继续完成，不计通关、不发奖励。</div>}
    <div className={`factor-last ${error || run.last && !run.last.solved ? "negative" : "positive"}`} role="status">{error || (run.last ? run.last.solved ? run.last.correct ? "上一题首次答对 ✓" : "已改对，首次仍记1道错题。" : run.last.feedback.message : "写出全部解；分式方程先检查原式限制。")}</div>
    {problem && <MathSolution key={`${run.id}:${run.cursor}`} solution={run.solution} disabled={busy || !child} onReveal={async()=>{await receive(await api("math.equation.solution",{id:run.id,index:run.cursor},false));}}/>}
    {problem && <div className="factor-play-layout"><div className="factor-problem"><span className="eyebrow blue">{problem.label}</span><Equation problem={problem} />
      {problem.diagnosis && <div className="equation-diagnosis"><strong>判断下面这一步变形，并求原方程的解：</strong><p>{problem.diagnosis.transformation}</p></div>}
      <form ref={form} className="equation-answer-form" onSubmit={e => { e.preventDefault(); void submit(); }} onKeyDown={keyDown}>
        <label><span>解的情况</span><select data-equation-field aria-label="解的情况" value={values.kind} disabled={busy || !child} onChange={e => setValues(v => ({ ...v, kind: e.target.value as EquationValues["kind"], roots: "" }))}><option value="finite">有限个实数解</option><option value="none">无实数解</option><option value="all">定义域内恒等（无穷多解）</option></select></label>
        <label><span>全部实数根</span><input data-equation-field aria-label="全部实数根" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={400} placeholder={values.kind === "finite" ? "如 -2, 3/2 或 ±sqrt(2)" : "无需填写根"} value={values.roots} disabled={busy || !child || values.kind !== "finite"} onChange={e => setValues(v => ({ ...v, roots: e.target.value }))} /></label>
        {problem.needsDomain && <label className="equation-domain"><span>原式排除值 · x不能等于</span><input data-equation-field aria-label="原式排除值" autoComplete="off" spellCheck={false} maxLength={400} placeholder="多个排除值用逗号分隔，如 1, -2" value={values.excluded} disabled={busy || !child} onChange={e => setValues(v => ({ ...v, excluded: e.target.value }))} /></label>}
        {problem.diagnosis && <label className="equation-domain"><span>变形判断</span><select data-equation-field aria-label="变形判断" value={values.diagnosis} disabled={busy || !child} onChange={e => setValues(v => ({ ...v, diagnosis: e.target.value }))}><option value="">请选择判断依据</option>{problem.diagnosis.choices.map(c => <option value={c.code} key={c.code}>{c.label}</option>)}</select></label>}
        <button data-equation-field className="button primary factor-submit" type="submit" disabled={busy || !child}>{busy ? "正在核对…" : run.last && !run.last.solved ? "改正并重新提交" : "提交并进入下一题"}<small>Shift + Enter</small></button>
      </form><p className="equation-input-help">逗号分隔多个解，顺序不限；可用分数、有限小数、sqrt(2)、±。判断无解或恒等时请选择对应项。</p>
      {run.mode === "practice" && <details className="fraction-practice-hint"><summary>查看方法提示</summary><p>{problem.methodHint}</p></details>}
    </div><aside className="factor-info" aria-label="方程本轮信息"><h3>求全，再验根</h3><dl><div><dt>已完成</dt><dd>{run.cursor}/{EQUATION_TOTAL}题</dd></div><div><dt>首次错题</dt><dd>{run.attempted - run.correct}题</dd></div><div><dt>最高可得</dt><dd>{100 - (run.attempted - run.correct) * 2.5}分</dd></div></dl><p>{run.mode === "practice" ? "不限时、不计奖。" : `${run.durationMs / 60000}分钟内，95分有基础奖；只有100分通关才叠加提前奖。`}</p><div className="factor-keyboard-help"><strong>全键盘操作</strong><p><kbd>Enter</kbd> 下一项／提交<br /><kbd>Shift + Enter</kbd> 直接提交<br /><kbd>↑ ↓ ← →</kbd> 输入框先移字符，到边界再换项</p></div></aside></div>}
  </section>;
}
