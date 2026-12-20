"use client";
import { MathSolution } from "./math-solution";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, CheckCheck, Divide, LockKeyhole, Play, Timer, Trophy } from "lucide-react";
import { useLearning } from "./learning-context";
import { MathImprovementBonus } from "./math-improvement-bonus";
import { repeatBonusRule } from "../lib/math-repeat-bonus";
import { Badge } from "./ui";
import { formatDuration, shortDate } from "../lib/time";
import { FACTOR_STAGES, stageReward, stageEncouragement, stageSpeedRule, factorSpeedStep } from "../lib/factor-game";
import { FRACTION_SKILLS, FRACTION_STAGES, fractionRuleCode, fractionExpressionText, fractionPolynomial, parseFractionPolynomial, type FractionExpr } from "../lib/fraction-game";
import type { PublicFractionRun } from "../lib/fraction-learning";

const timeText = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const runName = (r: { stage: number | null; level: number }) => `分式化简 · ${FRACTION_STAGES[(r.stage ?? r.level) - 1].name}`;

export function FractionTopicCard({ onStart }: { onStart: (mode: string, level: number) => void }) {
  const { data, busy } = useLearning(), topic = data.math!.fraction, child = data.actor.role === "child" || data.mathTesting === true;
  const bonusRule = data.rules.find(r => r.code === repeatBonusRule("fraction"));
  const bonusRate = formatDuration(bonusRule?.active ? Math.max(0, bonusRule.rewardSeconds) : 0);
  const amount = (code: string, fallback: number) => formatDuration(data.rules.find(r => r.code === fractionRuleCode(code))?.rewardSeconds ?? fallback * 60);
  return <article className="math-topic-card fraction-topic-card" aria-label="分式化简">
    <div className="math-topic-title"><span className="stat-icon green"><Divide size={26} /></span><div><h3>分式化简</h3></div></div>
    <p>从约去一个公因子，到独立完成分式四则混合。分子、分母分开输入，整式与因式写法都认可，必须约到最简。</p>
    <div className="fraction-topic-tags"><span>独立五关 · 独立进度</span><span>每关50题 · 10分钟</span><span>首次答对每题2分</span></div>

    {topic.completedAt && <p className="fine muted">{shortDate(topic.completedAt)} 自动完成</p>}
    <div className="math-auto-completion" aria-label="分式化简通关进度"><strong>已通关 {topic.stats.passedStages} / 5 关</strong><div className="progress-track"><span style={{ width: `${topic.stats.passedStages / 5 * 100}%` }} /></div><p>100分解锁下一关；五关全通自动完成。前四关通关后仍可学习练习，第五关可重复挑战。</p></div>
    <details className="fraction-method"><summary>作答方法与奖励规则</summary><p>上框写分子，下框写分母；分母为1也要填1。支持 2x、x^2、(x-1)(x+1)；数字公因数与多项式公因子都需约尽，结果写为整系数最简分式。等价的展开、因式及负号写法均认可。</p><p>原式条件始终保留在题目下方，约分后仍不能取这些值。答错原题修改，多次答错只记一道错题；没有逐题弹窗。Enter依次到分母和提交；Shift + Enter在任一框直接提交，方向键先移字符再换框。练习不限时、不计奖；超时可继续做完，不通关、不奖励。</p><p>基础奖励和提前完成奖励默认与因式分解一致，可由管理员独立调整，以各关展示为准。两课题的奖励和通关进度独立保存。奖励要求10分钟内全部改对做完、首次至少95分；只有100分通关才叠加提前完成奖励。每题2分，实际最低96分。</p></details>
    <div className="math-stage-list">{topic.stages.map(s => {
      const base = FACTOR_STAGES[s.stage - 1];
      return <section key={s.stage} className={`math-stage-card ${s.passed ? "passed" : s.unlocked ? "unlocked" : "locked"}`} aria-label={`分式化简${s.name}`}>
        <div className="math-stage-heading"><span className="math-stage-number">{s.passed ? <CheckCheck size={22} /> : s.unlocked ? s.stage : <LockKeyhole size={18} />}</span><div><h4>{s.name} · {s.title}</h4><span>{s.passed ? s.repeatable ? "已通关 · 可重复挑战" : "已通关 · 挑战已锁定" : s.unlocked ? "可挑战" : "通关前一关后解锁"}</span></div></div>
        <p>{s.description}。每轮随机生成新题、打乱顺序，优先避开近期题目。</p>
        <p className="math-stage-reward">100分：+{amount(stageReward(s.stage), base.perfectMinutes)}{base.nearMinutes > 0 && <>；97分以上、未满分：+{amount(stageReward(s.stage, false), base.nearMinutes)}</>}；达到95分、未命中更高档：+{amount(stageEncouragement(s.stage), base.encouragementMinutes)}。只有100分通关才按每完整提前{s.stage === 1 ? "1分钟" : `${factorSpeedStep(5, s.stage) / 1000}秒`}额外 +{amount(stageSpeedRule(s.stage), s.stage >= 3 ? 10 : 5)}。</p>
        {s.repeatable && <p className="math-stage-reward">通关后每次再次满分且快于上一次满分，保留上述奖励，另加“提速秒数 × {s.stage}关 ÷ 10”向下取整后的份数，每份{bonusRate}。上次满分：{s.previousElapsedMs === null ? "尚无" : `${s.previousElapsedMs / 1000} 秒`}。</p>}
        <div className="math-start-actions"><button className="button secondary" disabled={busy || !child} onClick={() => onStart("practice", s.stage)}><BookOpen size={16} />学习练习</button><button className="button primary" disabled={busy || !child || !s.unlocked || s.passed && !s.repeatable} onClick={() => onStart("challenge", s.stage)}><Play size={16} />{s.passed && !s.repeatable ? "已通关" : s.passed ? "再次挑战" : "开始挑战"}</button></div>
      </section>;
    })}</div>
    {!child && <p className="fine muted">家长可查看独立进度和成绩，请孩子登录作答。</p>}
  </article>;
}

export function FractionHistory({ onView }: { onView: (id: string) => void }) {
  const { data } = useLearning(), recent = data.math?.fraction.recent ?? [];
  return recent.length ? <section className="panel"><div className="panel-title"><h2>分式化简 · 练习与挑战记录</h2></div><div className="math-history">{recent.map(r => <button className="math-history-row fraction-history-row" key={r.id} onClick={() => onView(r.id)}><span><strong>{runName(r)} · {r.mode === "challenge" ? "限时挑战" : "学习练习"}</strong><small>{shortDate(r.startedAt)} · {r.status === "expired" ? "已超时" : r.status === "abandoned" ? "已退出" : "已完成"}</small></span><strong>{r.points}分<small>{r.correct}/{r.attempted}题 · {timeText(r.elapsedMs ?? 0)}</small></strong><span>查看复盘 →</span></button>)}</div></section> : null;
}

function Expression({ value }: { value: FractionExpr }) {
  if (value.kind === "fraction") return <span className="fraction-expression"><span>{fractionPolynomial(value.numerator)}</span><span>{fractionPolynomial(value.denominator)}</span></span>;
  const part = (e: FractionExpr) => e.kind === "operation" ? <span className="fraction-expression-group"><span>(</span><Expression value={e} /><span>)</span></span> : <Expression value={e} />;
  return <span className="fraction-operation">{part(value.left)}<span className="fraction-operator">{value.op}</span>{part(value.right)}</span>;
}

export function FractionGame({ initial, onClose }: { initial: PublicFractionRun; onClose: () => void }) {
  const { data, api, busy, refresh } = useLearning();
  const [run, setRun] = useState(initial), [values, setValues] = useState(["", ""]), [error, setError] = useState(""), [now, setNow] = useState(Date.parse(initial.serverNow)), [wrongOnly, setWrongOnly] = useState(true);
  const fields = useRef<(HTMLInputElement | null)[]>([]), button = useRef<HTMLButtonElement | null>(null), inFlight = useRef(false), offset = useRef(0);
  const child = data.actor.role === "child" || data.mathTesting === true, done = run.status !== "active", question = run.current;
  const remaining = run.deadlineAt ? Date.parse(run.deadlineAt) - now : null, timedOut = run.timedOut || remaining !== null && remaining < 0;
  const receive = async (next: PublicFractionRun) => { setRun(next); offset.current = Date.parse(next.serverNow) - Date.now(); setNow(Date.parse(next.serverNow)); if (next.status !== "active") await refresh(); };
  useEffect(() => { offset.current = Date.parse(initial.serverNow) - Date.now(); const timer = setInterval(() => setNow(Date.now() + offset.current), 200); return () => clearInterval(timer); }, []);
  useEffect(() => { setValues(["", ""]); setError(""); }, [run.cursor]);
  useEffect(() => { if (!done && !busy) fields.current[0]?.focus(); }, [run.cursor, done, busy]);
  const keyDown = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) { if (e.shiftKey) void submit(); else (i === 0 ? fields.current[1] : button.current)?.focus(); } return; }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.currentTarget, start = el.selectionStart ?? 0, end = el.selectionEnd ?? start, back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (start !== end || (back ? start > 0 : end < el.value.length)) {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const caret = start !== end ? back ? start : end : back ? start - 1 : end + 1; el.setSelectionRange(caret, caret); }
      return;
    }
    e.preventDefault(); const target = fields.current[i + (back ? -1 : 1)];
    if (target && !target.disabled) { target.focus(); const caret = back ? target.value.length : 0; target.setSelectionRange(caret, caret); }
  };
  const submit = async () => {
    if (inFlight.current || busy || !child || !question) return;
    for (let i = 0; i < 2; i++) try { parseFractionPolynomial(values[i]); } catch (e) { setError(e instanceof Error ? e.message : "请检查输入"); fields.current[i]?.focus(); return; }
    inFlight.current = true; setError("");
    try { const next = await api("math.fraction.answer", { id: run.id, index: run.cursor, values }, false); await receive(next); if (next.cursor === run.cursor && next.status === "active") { fields.current[0]?.focus(); fields.current[0]?.select(); } }
    catch { try { await receive(await api("math.fraction.get", { id: run.id }, false)); } catch {} }
    finally { inFlight.current = false; }
  };
  const close = async () => { onClose(); await refresh(); };
  if (done) {
    const wrong = run.review.filter(a => !a.correct), visible = wrongOnly ? wrong : run.review, submission = data.submissions.find(s => s.id === run.rewardSubmissionId);
    return <div className="factor-results fraction-results"><button className="text-button" onClick={close}>← 返回数学学习</button><section className="panel factor-result-hero"><span className="reward-icon"><Trophy size={36} /></span><span className="eyebrow blue">{runName(run)}</span><h2>{run.status === "expired" ? "本轮已超时，挑战失败" : run.status === "abandoned" ? "本轮已退出" : run.passed ? "100分，闯关成功！" : "本轮完成，继续练强"}</h2><div className="factor-result-number">{run.points}<small>/ 100 分</small></div><p>首次答对 {run.correct}/{run.attempted} 题 · 完成 {run.cursor}/50 题 · 用时 {timeText(run.elapsedMs ?? 0)}</p>
      {run.rewardSubmissionId ? <><p className="notice subtle" role="status">{formatDuration(run.rewardSeconds)} 编程时间奖励：{submission?.status === "approved" ? "已入账" : submission?.status === "rejected" ? "家长已退回，可补充说明重新提交" : "已自动申请，等待家长审核"}。</p><p className="factor-reward-breakdown">基础奖励 {formatDuration(run.baseRewardSeconds)} + 提前完成奖励 {formatDuration(run.timeBonusSeconds)}（完整提前 {run.timeBonusUnits} × {run.timeBonusStepMs / 1000}秒）</p></> : <p className="muted">{run.mode === "practice" ? "学习练习不计奖、不解锁关卡。" : timedOut ? "超时成绩已保存，不计通关、不发奖励。" : run.eligible ? "成绩已保存，对应奖励规则未启用。" : "未达到95分，不奖励也不扣分。"}</p>}
      {run.improvement?.repeat && run.rewardSubmissionId && run.improvement.improved && <MathImprovementBonus stage={run.stage!} improvement={run.improvement} originalSeconds={run.baseRewardSeconds + run.timeBonusSeconds} totalSeconds={run.rewardSeconds} />}
      {run.improvement?.repeat && <p className="factor-improvement-result">上次满分 {run.improvement.previousElapsedMs! / 1000} 秒 · 本次 {(run.elapsedMs ?? 0) / 1000} 秒。{run.passed ? run.improvement.improved ? `提速 ${run.improvement.improvementMs! / 1000} 秒。` : "本次满分未提速。" : "本次未满分，不更新比较基线。"}</p>}
      {run.passed && <p>{run.stage === 5 ? "五关全通，分式化简课题已自动完成；第五关仍可反复挑战。" : "本关已通关，下一关已解锁。"}</p>}
      {run.status === "expired" && run.cursor < 50 && child && <button className="button primary" disabled={busy} onClick={async () => { try { await receive(await api("math.fraction.resume", { id: run.id }, false)); } catch {} }}>继续完成剩余题目</button>}<button className="button secondary" onClick={close}>返回课题，继续闯关</button></section>
      {run.review.length > 0 && <section className="panel"><div className="panel-title"><h2>分式化简复盘 · {wrong.length} 道错题</h2><label className="checkbox-label"><input type="checkbox" checked={wrongOnly} onChange={e => setWrongOnly(e.target.checked)} />只看错题</label></div>{visible.map(a => <details className={`factor-review ${a.correct ? "correct" : "wrong"}`} key={a.index}><summary><Badge status={a.correct ? "approved" : "rejected"}>{a.correct ? "正确" : "需加强"}</Badge><strong>第{a.index + 1}题 · {FRACTION_SKILLS[a.problem.skill]}</strong><span>展开解法</span></summary><div className="fraction-source"><Expression value={a.problem.expression} /></div><p>首次填写：({a.values[0]}) / ({a.values[1]})</p>{!a.correct && <p>{a.solved ? "后来已改对，首次仍记未通过。" : "本轮结束时尚未改对。"}</p>}{a.explanation.steps.map(step => <p key={step}>{step}</p>)}</details>)}{!visible.length && <p className="muted">本轮没有错题，取消“只看错题”可查看全部解法。</p>}</section>}
    </div>;
  }
  return <section className="factor-game fraction-game" aria-label="分式化简游戏"><div className="factor-game-top"><button className="text-button" onClick={async () => { if (child) { if (!confirm("退出后本轮不能继续，未完成不计奖。确认退出？")) return; try { await receive(await api("math.fraction.abandon", { id: run.id }, false)); } catch {} } else await close(); }}>退出本轮</button><span>{runName(run)} · {run.mode === "challenge" ? "限时挑战" : "学习练习"}</span><strong className={remaining !== null && remaining < 60000 ? "urgent" : ""}><Timer size={18} />{remaining === null ? timeText(now - Date.parse(run.startedAt)) : timedOut ? `超时 +${timeText(-remaining)}` : timeText(remaining)}</strong></div>
    <div className="factor-game-score"><span>第 <b>{run.cursor + 1}</b> / 50题</span><span>当前得分 <b>{run.points}</b> / 100</span><span>每题2分 · 首次作答计分</span></div><div className="progress-track"><span style={{ width: `${run.cursor / 50 * 100}%` }} /></div>
    {timedOut && <div className="factor-timeout-notice" role="status" aria-label="分式超时提示">已超过10分钟，挑战失败；可以继续做完，不计通关、不发奖励。</div>}
    <div className={`factor-last ${error || run.last && !run.last.correct ? "negative" : "positive"}`} role="status">{error || (run.last ? run.last.solved ? run.last.correct ? "上一题首次答对 ✓" : "已改对，首次仍记1道错题，继续下一题。" : `${run.last.message}多次答错只记1道错题，改对才能继续。` : "化成最简分式，分别填写分子和分母。")}</div>
    {question && <MathSolution key={`${run.id}:${run.cursor}`} solution={run.solution} disabled={busy || !child} onReveal={async()=>{await receive(await api("math.fraction.solution",{id:run.id,index:run.cursor},false));}}/>}
    {question && <div className="factor-play-layout"><div className="factor-problem"><span className="eyebrow blue">{FRACTION_SKILLS[question.skill]}</span><div className="fraction-source" role="math" aria-label={`待化简的分式：${fractionExpressionText(question.expression)}`}><Expression value={question.expression} /></div><p className="fraction-restrictions">原式条件：x ≠ {question.restrictions.join("、")}（约分后仍保留）</p>
      <form onSubmit={e => { e.preventDefault(); void submit(); }}><div className="fraction-answer-board"><span className="eyebrow blue">化简结果</span>{["化简后的分子", "化简后的分母"].map((label, i) => <label key={i}><span>{i === 0 ? "分子" : "分母"}</span><input ref={el => { fields.current[i] = el; }} aria-label={label} placeholder={i === 0 ? "如 x+2" : "如 2x-1；为1也填1"} value={values[i]} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false} disabled={busy || !child} onChange={e => setValues(old => old.map((v, j) => j === i ? e.target.value : v))} onKeyDown={e => keyDown(e, i)} /></label>)}</div><p className="fraction-input-help">支持 x^2、2x、(x-1)(x+1)。数字与多项式公因子都要约尽。</p><button ref={button} className="button primary factor-submit" type="submit" disabled={busy || !child}>{busy ? "正在判定…" : run.last && !run.last.solved ? "改正并重新提交" : "提交并进入下一题"}<small>Shift + Enter</small></button></form>
      {run.mode === "practice" && <details className="fraction-practice-hint"><summary>方法提示</summary><p>{question.skill === "monomial" ? "数字先求最大公因数；x的幂约去相同的次数。" : question.skill === "divide" ? "除以分式，先乘它的倒数，再分解和交叉约分。" : question.skill === "add" || question.skill === "subtract" ? "先找公分母，分子加减时保留括号；合并后再找公因子。" : "先看运算顺序，将多项式分解成因式；只能约去相乘的公因子，不能直接约掉相加的项。"}</p></details>}
    </div><aside className="factor-info" aria-label="分式本轮信息"><h3>{timedOut ? "继续完成本轮" : "先分解，再约分"}</h3><div className="factor-info-score"><strong>{run.points}</strong><span>当前得分 / 100</span></div><dl><div><dt>已完成</dt><dd>{run.cursor}/50题</dd></div><div><dt>首次错题</dt><dd>{run.attempted - run.correct}题</dd></div><div><dt>最高可得</dt><dd>{100 - (run.attempted - run.correct) * 2}分</dd></div></dl><p>{run.mode === "practice" ? "不限时、不计奖，任何关卡都可练习。" : `10分钟内至少95分有奖励，100分通关；只有满分通关才按每完整提前${run.timeBonusStepMs / 1000}秒加奖。`}</p>{run.improvement?.repeat && <p>上次满分 {run.improvement.previousElapsedMs! / 1000} 秒；再次满分且提速，另加“提速秒数 × {run.stage}关 ÷ 10”向下取整，每份{formatDuration(run.improvement.bonusRateSeconds)}。</p>}<div className="factor-keyboard-help"><strong>全键盘操作</strong><p>分子 → 分母 → 提交</p><p><kbd>Enter</kbd> 下一框 / 提交<br /><kbd>Shift + Enter</kbd> 直接提交本题<br /><kbd>↑ ↓ ← →</kbd> 先移字符，到边界再换框<br />幂输入 x^2；乘号可省略。</p></div></aside></div>}
    <p className="fine muted factor-game-note">按首次答案计分，错题改对才能继续；允许等价的最简形式，原式定义域不变。挑战计时不能暂停，刷新可继续。</p>
  </section>;
}
