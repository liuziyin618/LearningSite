"use client";
import { MathSolution } from "./math-solution";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, CheckCheck, LockKeyhole, Play, Target, Timer, Trophy, X, Divide } from "lucide-react";
import { Context, useLearning } from "./learning-context";
import { Badge, Empty } from "./ui";
import { formatDuration, shortDate } from "../lib/time";
import { FACTOR_REPEAT_ENCOURAGEMENT, FACTOR_REPEAT_INCREMENT, FACTOR_REPEAT_EXCELLENT, FACTOR_TOPIC, FACTOR_SKILLS, FACTOR_STAGES, stageSpeedRule, factorSpeedStep, stageEncouragement, coefficientTerm, factorBasis, factorExpression, factorRoundConfig, polynomial, stageReward, validScalar } from "../lib/factor-game";
import { MathImprovementBonus } from "./math-improvement-bonus";
import { factorExtraction } from "../lib/factor-extraction";
import { AdvancedFactorInput } from "./factor-advanced-input";
import { MathFractionText } from "./math-fraction-text";
import { repeatBonusRule } from "../lib/math-repeat-bonus";
import { CurriculumLearningView } from "./curriculum-learning";
import { EquationGame, EquationHistory, EquationTopicCard } from "./equation-learning";
import type { PublicEquationRun } from "../lib/equation-learning";
import { EQUATION_TOPIC } from "../lib/equation-game";
import { FractionGame, FractionHistory, FractionTopicCard } from "./fraction-learning";
import type { PublicFractionRun } from "../lib/fraction-learning";
import { FRACTION_TOPIC, fractionRuleCode } from "../lib/fraction-game";
import type { PublicMathRun, MathData } from "../lib/math-learning";
const timeText = (ms: number) => { const seconds = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; };
const exactTime = (ms: number) => `${timeText(ms)}.${String(Math.floor(ms % 1000)).padStart(3, "0")}`;
const runName = (run: { stage: number | null; level: number; rulesVersion?: number }) => run.stage ? `${FACTOR_STAGES[run.stage - 1].name} · ${factorRoundConfig(run.rulesVersion ?? 13,run.stage).title}` : `旧版 · 难度${run.level}`;

// 新挑战在这里注册，复用标签、独立统计、完成状态与继续入口。
const CHALLENGES = [
  { code: FACTOR_TOPIC, title: "因式分解", icon: X, state: (math: MathData) => ({ stats: math.stats, completed: math.topics[0]?.completed ?? false, active: math.active }) },
  { code: FRACTION_TOPIC, title: "分式化简", icon: Divide, state: (math: MathData) => ({ stats: math.fraction.stats, completed: math.fraction.completed, active: math.fraction.active }) },
  { code: EQUATION_TOPIC, title: "解方程与验根", icon: Target, state: (math: MathData) => ({ stats: math.equation.stats, completed: math.equation.completed, active: math.equation.active }) }
] as const;
type ChallengeCode = typeof CHALLENGES[number]["code"];
const isChallenge = (code: string | null): code is ChallengeCode => CHALLENGES.some(c => c.code === code);

export function MathLearningView() {
  const context = useLearning(), { data } = context;
  const [testing, setTesting] = useState(true);
  if (data.actor.role !== "admin") return <MathWorkspace />;
  const testContext = { ...context, data: { ...data, math: data.mathTest ?? null, mathTesting: true },
    api: (action: string, value?: unknown, refresh?: boolean) => context.api(action.startsWith("math.") ? action.replace("math.", "math.test.") : action, value, refresh) };
  return <div>
    <div className="math-admin-controls" role="group" aria-label="管理员数学模式">
      <button className={testing ? "button primary" : "button secondary"} aria-pressed={testing} onClick={() => setTesting(true)}>管理员测试</button>
      <button className={testing ? "button secondary" : "button primary"} aria-pressed={!testing} onClick={() => setTesting(false)}>查看孩子进度</button>
      {testing && <small className="muted" role="status">全部关卡可测 · 测试记录独立保存</small>}
    </div>
    <Context.Provider value={testing ? testContext : context}><MathWorkspace key={testing ? "admin-test" : "child-progress"} /></Context.Provider>
  </div>;
}

function MathWorkspace() {
  const { data } = useLearning();
  const [expanded, setExpanded] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const [visit, setVisit] = useState(0);
  useEffect(() => { try { setExpanded(localStorage.getItem(`math-curriculum-view:${(data.mathTesting ? data.actor.id : data.child?.id)}`) === "open"); } catch {} }, [(data.mathTesting ? data.actor.id : data.child?.id)]);
  if (!data.math) return <CoreMathLearningView />;
  const enterTestTopic = (code: string) => {
    const core = isChallenge(code);
    if (!core && !data.math?.curriculum.some(t => t.code === code)) return;
    setDestination(code); setVisit(v => v + 1); setExpanded(!core);
    try {
      const owner = data.actor.id;
      if (core) localStorage.removeItem(`math-curriculum-view:${owner}`);
      else localStorage.setItem(`math-curriculum-view:${owner}`, "open");
      localStorage.setItem(`${core ? "math-challenge" : "math-curriculum-topic"}:${owner}`, code);
    } catch {}
  };
  return <div className="math-library">
    <div className="math-library-toolbar">
    {data.mathTesting && <label className="math-test-picker"><strong>快速进入测试游戏</strong><select aria-label="快速进入测试游戏" value="" onChange={e => enterTestTopic(e.target.value)}>
      <option value="" disabled>选择游戏，再选择任意关卡</option>
      <optgroup label="基础挑战">{CHALLENGES.map(t => <option key={t.code} value={t.code}>{t.title} · 五关全开放</option>)}</optgroup>
      <optgroup label="更多数学专题">{data.math.curriculum.map(t => <option key={t.code} value={t.code}>{t.title} · 五关全开放</option>)}</optgroup>
    </select></label>}
    <div className="math-library-switch"><button className={expanded ? "text-button" : "button secondary"} aria-pressed={!expanded} onClick={() => { setDestination(null); setExpanded(false); try { localStorage.removeItem(`math-curriculum-view:${(data.mathTesting ? data.actor.id : data.child?.id)}`); } catch {} }}>因式分解 · 分式 · 方程</button><button className={expanded ? "button primary" : "button secondary"} aria-pressed={expanded} onClick={() => { setDestination(null); setExpanded(true); try { localStorage.setItem(`math-curriculum-view:${(data.mathTesting ? data.actor.id : data.child?.id)}`, "open"); } catch {} }}>更多数学专题 · 12个挑战</button></div>
    </div>
    {expanded ? <CurriculumLearningView key={`${destination}:${visit}`} initialTopic={destination ?? undefined} /> : <CoreMathLearningView key={`${destination}:${visit}`} initialChallenge={isChallenge(destination) ? destination : undefined} />}
  </div>;
}

function CoreMathLearningView({ initialChallenge }: { initialChallenge?: ChallengeCode } = {}) {
  const { data, api, busy, refresh } = useLearning(), math = data.math;
  const [run, setRun] = useState<PublicMathRun | null>(initialChallenge ? null : math?.active ?? null);
  const [challenge, setChallenge] = useState<ChallengeCode>(initialChallenge ?? (math?.active ? FACTOR_TOPIC : math?.fraction.active ? FRACTION_TOPIC : math?.equation.active ? EQUATION_TOPIC : FACTOR_TOPIC));
  const container = useRef<HTMLDivElement | null>(null);
  const [equationRun, setEquationRun] = useState<PublicEquationRun | null>(initialChallenge || math?.active || math?.fraction.active ? null : math?.equation.active ?? null);
  const [fractionRun, setFractionRun] = useState<PublicFractionRun | null>(initialChallenge || math?.active ? null : math?.fraction.active ?? null);
  useEffect(() => {
    const current = data.math; if (!current) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(`math-challenge:${(data.mathTesting ? data.actor.id : data.child?.id)}`); } catch {}
    const selected = initialChallenge ?? (isChallenge(saved) ? saved : current.active ? FACTOR_TOPIC : current.fraction.active ? FRACTION_TOPIC : current.equation.active ? EQUATION_TOPIC : FACTOR_TOPIC);
    setChallenge(selected); setRun(!initialChallenge && selected === FACTOR_TOPIC ? current.active : null); setFractionRun(!initialChallenge && selected === FRACTION_TOPIC ? current.fraction.active : null); setEquationRun(!initialChallenge && selected === EQUATION_TOPIC ? current.equation.active : null);
  }, [(data.mathTesting ? data.actor.id : data.child?.id), initialChallenge]);
  if (!math) return <Empty title="请先选择学习账号" text="创建孩子或自主学习账号后即可使用数学学习。" />;
  const child = data.actor.role === "child" || data.mathTesting === true, stats = math.stats;
  const selected = CHALLENGES.find(c => c.code === challenge)!, current = selected.state(math), currentStats = current.stats;
  const selectChallenge = (code: ChallengeCode) => {
    setChallenge(code);
    try { localStorage.setItem(`math-challenge:${(data.mathTesting ? data.actor.id : data.child?.id)}`, code); } catch {}
    if (container.current && container.current.getBoundingClientRect().top < 0) container.current.scrollIntoView({ block: "start" });
  };
  const tabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === "ArrowRight" ? (index + 1) % CHALLENGES.length : event.key === "ArrowLeft" ? (index + CHALLENGES.length - 1) % CHALLENGES.length : event.key === "Home" ? 0 : event.key === "End" ? CHALLENGES.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); selectChallenge(CHALLENGES[next].code); document.getElementById(`math-tab-${CHALLENGES[next].code}`)?.focus();
  };
  const amount = (stage: number, perfect = true) => formatDuration(data.rules.find(r => r.code === stageReward(stage, perfect))?.rewardSeconds ?? (perfect ? FACTOR_STAGES[stage - 1].perfectMinutes : FACTOR_STAGES[stage - 1].nearMinutes) * 60);
  const encouragement = (stage: number) => formatDuration(data.rules.find(r => r.code === stageEncouragement(stage))?.rewardSeconds ?? FACTOR_STAGES[stage - 1].encouragementMinutes * 60);
  const repeatEncouragement = formatDuration(data.rules.find(r => r.code === FACTOR_REPEAT_ENCOURAGEMENT)?.rewardSeconds ?? 900);
  const repeatExcellent = formatDuration(data.rules.find(r => r.code === FACTOR_REPEAT_EXCELLENT)?.rewardSeconds ?? 600);
  const repeatIncrement = formatDuration(data.rules.find(r => r.code === FACTOR_REPEAT_INCREMENT)?.rewardSeconds ?? 600);
  const bonusRule = data.rules.find(r => r.code === repeatBonusRule("factor"));
  const bonusRate = formatDuration(bonusRule?.active ? Math.max(0, bonusRule.rewardSeconds) : 0);
  const speedAmount = (stage: number) => formatDuration(data.rules.find(r => r.code === (challenge === FRACTION_TOPIC ? fractionRuleCode(stageSpeedRule(stage)) : stageSpeedRule(stage)))?.rewardSeconds ?? (stage >= 3 ? 600 : 300));
  const start = async (mode: string, level: number) => { try { setRun(await api("math.start", { mode, level }, false)); } catch {} };
  const startFraction = async (mode: string, level: number) => { try { setFractionRun(await api("math.fraction.start", { mode, level }, false)); } catch {} };
  const startEquation = async (mode: string, level: number) => { try { setEquationRun(await api("math.equation.start", { mode, level }, false)); } catch {} };
  const browse = async () => { setRun(null); setFractionRun(null); setEquationRun(null); await refresh(); };
  if (equationRun) return <div className="math-session"><button className="text-button" title="进行中的挑战仍会继续计时" onClick={browse}>← 返回课题列表</button><EquationGame key={equationRun.id} initial={equationRun} onClose={() => setEquationRun(null)} /></div>;
  if (fractionRun) return <div className="math-session"><button className="text-button" title="进行中的挑战仍会继续计时" onClick={browse}>← 返回课题列表</button><FractionGame key={fractionRun.id} initial={fractionRun} onClose={() => setFractionRun(null)} /></div>;
  if (run) return <div className="math-session"><button className="text-button" title="进行中的挑战仍会继续计时" onClick={browse}>← 返回课题列表</button><FactorGame key={run.id} initial={run} onClose={() => setRun(null)} /></div>;
  const topicColumn = (completed: boolean) => {
    const topics = challenge === FACTOR_TOPIC ? math.topics.filter(t => t.completed === completed) : [];
    return <section className={`panel math-topic-column ${completed ? "math-completed" : "math-pending"}`} aria-label={completed ? "已学习的数学课题" : "待学习的数学课题"}>
      {topics.map(topic => <article className="math-topic-card" key={topic.code} aria-label="因式分解">
        <div className="math-topic-title"><span className="stat-icon blue"><X size={26} /></span><div><h3>{topic.title}</h3></div></div>
        <p>{topic.description}</p><div className="math-topic-tags"><span>十字交叉为核心</span><span>完全平方与平方差</span><span>一二关50题 · 第三关40题 · 四五关25题</span><span>整数与分数系数</span></div>
        {completed && topic.completedAt && <p className="fine muted">{shortDate(topic.completedAt)} 自动完成</p>}
        <div className="math-auto-completion" aria-label="五关闯关进度"><strong>已通关 {stats.passedStages} / 5 关</strong><div className="progress-track"><span style={{ width: `${stats.passedStages / 5 * 100}%` }} /></div><p>{completed ? "五关全部通关，已自动完成课题。每关仍可继续挑战，练习提速。" : "每轮100分，满分通关；前四关分别在6分钟、8分钟、9分钟、9分30秒内满分完成后解锁下一关，五关全通后自动完成课题。"}</p></div>
        <div className="math-stage-list">{math.stages.map(stage => <section key={stage.stage} className={`math-stage-card ${stage.passed ? "passed" : stage.unlocked ? "unlocked" : "locked"}`} aria-label={stage.name}>
          <div className="math-stage-heading"><span className="math-stage-number">{stage.passed ? <CheckCheck size={22} /> : stage.unlocked ? stage.stage : <LockKeyhole size={18} />}</span><div><h4>{stage.name} · {stage.title}</h4><span>{!stage.unlocked ? "前序关卡达到目标用时后解锁" : stage.passed ? "已通关 · 可继续提速" : "可挑战"}</span></div></div>
          <p>{stage.description}。限时{stage.durationMs / 60000}分钟，每轮{stage.total}题，每题{stage.pointsPerQuestion}分。{!stage.advanced && <>十字交叉{stage.crossMin}～{stage.crossMax}题，公式{stage.total - stage.crossMax}～{stage.total - stage.crossMin}题。新开局随机出题，优先避开近期题目。</>}</p>
          {stage.previousElapsedMs === null ? <p className="math-stage-reward">首次满分前，100分：+{amount(stage.stage)}{stage.nearMinutes > 0 && 100 - stage.pointsPerQuestion >= 97 && <>；97分以上、未满分：+{amount(stage.stage, false)}</>}；达到95分、未命中更高档：+{encouragement(stage.stage)}。低于95分无奖励。仅首次100分通关时，每完整提前{stage.stage === 1 ? "1分钟" : `${factorSpeedStep(5, stage.stage) / 1000}秒`}额外 +{speedAmount(stage.stage)}。</p> : <p className="math-stage-reward">再次100分且快于上一次满分：+{formatDuration(stage.repeatRewardSeconds)}；{stage.stage === 5 ? <>满分但未提速：+{repeatEncouragement}{100 - stage.pointsPerQuestion >= 97 && <>；97分以上未满分（实际{100 - stage.pointsPerQuestion}分）：+{repeatExcellent}</>}。提速超过10秒，下一轮奖励档位增加{repeatIncrement}。</> : "未提速或未满分无奖励。"}另加提速加奖：提速秒数 × {stage.stage}关 ÷ 10，向下取整，每份{bonusRate}；每次满分提速都可获得。</p>}
          <p className="fine">上次满分：<strong>{stage.previousElapsedMs === null ? "尚无" : exactTime(stage.previousElapsedMs)}</strong> · 最佳：{stage.bestMs === null ? "—" : exactTime(stage.bestMs)}{stage.unlockTargetMs !== null && <><br />解锁下一关：100分且用时 ≤ {timeText(stage.unlockTargetMs)} · {stage.nextStageUnlocked ? "已达标 ✓" : "待达标"}</>}</p>
          <div className="math-start-actions"><button className="button secondary" disabled={busy || !child} onClick={() => start("practice", stage.stage)}><BookOpen size={16} />学习练习</button><button className="button primary" disabled={busy || !child || !stage.unlocked} onClick={() => start("challenge", stage.stage)}><Play size={16} />{stage.passed ? "再次挑战" : "开始挑战"}</button></div>
        </section>)}</div>
        {!child && <p className="fine muted">请孩子登录后开始游戏；家长可以查看闯关进度和成绩。</p>}
      </article>)}
      {challenge === FRACTION_TOPIC && math.fraction.completed === completed && <FractionTopicCard onStart={startFraction} />}
      {challenge === EQUATION_TOPIC && math.equation.completed === completed && <EquationTopicCard onStart={startEquation} />}
    </section>;
  };
  return <div className="math-learning math-tabbed" ref={container}>
    <div className="math-challenge-tabs" role="tablist" aria-label="数学挑战">{CHALLENGES.map((c, i) => {
      const status = c.state(math), Icon = c.icon;
      return <button key={c.code} id={`math-tab-${c.code}`} type="button" role="tab" aria-label={c.title} aria-selected={challenge === c.code} aria-controls={`math-panel-${c.code}`} tabIndex={challenge === c.code ? 0 : -1} onClick={() => selectChallenge(c.code)} onKeyDown={event => tabKey(event, i)}><Icon size={20} aria-hidden="true" /><strong>{c.title}</strong><span className="math-tab-progress">{status.stats.passedStages}/5</span>{status.active && <span className="math-tab-running" title="有进行中的挑战或练习" aria-label="进行中" />}</button>;
    })}</div>
    {CHALLENGES.filter(c => c.code !== challenge).map(c => <div key={c.code} role="tabpanel" hidden id={`math-panel-${c.code}`} aria-labelledby={`math-tab-${c.code}`} />)}
    <div className="math-challenge-panel" role="tabpanel" id={`math-panel-${challenge}`} aria-labelledby={`math-tab-${challenge}`} tabIndex={0}>
    {challenge === FACTOR_TOPIC && math.active && <button className="button primary full" onClick={() => setRun(math.active)}><Play size={18} />继续第 {math.active.cursor + 1} / {math.active.total} 题</button>}
    {challenge === EQUATION_TOPIC && math.equation.active && <button className="button primary full" onClick={() => setEquationRun(math.equation.active)}><Play size={18} />继续方程 · 第 {math.equation.active.cursor + 1} / 40题</button>}
    {challenge === FRACTION_TOPIC && math.fraction.active && <button className="button secondary full" onClick={() => setFractionRun(math.fraction.active)}><Play size={18} />继续分式化简 · 第 {math.fraction.active.cursor + 1} / 50题</button>}
    <div className="math-topic-board">{topicColumn(current.completed)}</div>
    <div className="math-overview" aria-label={`${selected.title}练习统计`}><div><Target size={20} /><span>累计练习<strong>{currentStats.total}<small>题</small></strong></span></div><div><CheckCheck size={20} /><span>累计正确率<strong>{currentStats.total ? Math.round(currentStats.correct / currentStats.total * 1000) / 10 : 0}<small>%</small></strong></span></div><div><Trophy size={20} /><span>最快满分挑战<strong>{currentStats.bestPerfectMs === null ? "—" : timeText(currentStats.bestPerfectMs)}</strong></span></div></div>
    <div className="math-reference-row"><details className="math-reward-strip"><summary><Trophy size={22} /><strong>五关递进 · 100 分通关</strong></summary>{challenge === EQUATION_TOPIC ? <p>方程与验根每关40题、10分钟，每题2.5分。100分通关并解锁下一关；前四关通关后可不限时练习，第五关可重复挑战。95分或97.5分只领对应基础档，只有100分通关才有提前奖。分式方程必须正确填写原式限制并剔除增根，辨析题还需判断变形依据。各课题进度和奖励独立保存。</p> : challenge === FACTOR_TOPIC ? <p>每关10分钟；一二关50题、每题2分，第三关40题、每题2.5分，四五关25题、每题4分。所有关卡可继续挑战。前四关分别在6分钟、8分钟、9分钟、9分30秒内满分完成后解锁下一关；解锁按历史最佳满分用时判断。首次满分前，未满分只领鼓励或优秀奖，100分通关才叠加提前完成奖；首次通关后，仅与上一次满分比较，失败和超时不改变基线。第一至四关满分提速奖励依次为{math.stages.slice(0, 4).map(s => formatDuration(s.repeatRewardSeconds)).join("、")}；第五关提速奖从20分钟开始，提速超过10秒则下一轮档位增加{repeatIncrement}，满分未提速奖励{repeatEncouragement}。四五关错1题为96分，没有97分以上未满分档。每轮只取一个奖励档；未满分不改变比较基线与递增次数。每次再次满分且提速，另加“提速秒数 × 关数 ÷ 10”向下取整后的份数，每份{bonusRate}；每次提速都可获得。{data.child?.selfStudy ? "达标自动入账。" : "达标自动申请，家长审核后入账。"}学习练习不计奖，超时不通关、不奖励。</p> : <p>每关50题、10分钟。前四关满分后不能重复挑战，第五关可持续挑战；未通关可反复尝试。所有关卡达到95分都有鼓励奖励，100分才通关。每题2分，95分实际至少96分、97分实际至少98分。基础奖励只取最高档；只有100分通关且提前做完，第一关每完整提前1分钟另加{speedAmount(1)}，第二关每30秒另加{speedAmount(2)}，第三、四关每30秒另加{speedAmount(3)}，第五关每10秒另加{speedAmount(5)}；不足一个时段不计。{data.child?.selfStudy ? "达标自动入账。" : "达标自动申请，家长审核后入账。"}学习练习不限时、不计奖；未达标或退出不扣分。</p>}</details>
    {challenge === FACTOR_TOPIC && <details className="panel math-guide"><summary>先学方法：十字交叉、完全平方与平方差</summary><div className="math-guide-grid"><div><h3>十字交叉是核心</h3><p>左列相乘对应首项系数，右列相乘对应末项系数，交叉相乘之和对应中间项。相同方法可用于二元式、高次换元和分数系数。</p><strong>6x² + x − 2 = (3x + 2)(2x − 1)</strong><p>分数直接输入 1/2、-3/4，等价的约分形式都认可。Enter依次切换四个输入框，再到提交按钮；Shift + Enter可在任一框直接提交。方向键或 W上／A左／S下／D右先移过框内字符，到边界后换格。</p></div><div><h3>公式辨识</h3><p>A² + 2AB + B² = (A + B)²<br />A² − 2AB + B² = (A − B)²<br />A² − B² = (A + B)(A − B)</p><p>完全平方须核对中间项。单独的平方和通常不能直接套用平方差公式。</p></div></div></details>}
    </div>
    {challenge === FACTOR_TOPIC && stats.total > 0 && <section className="panel"><div className="panel-title"><h2>分题型掌握情况</h2><span className="fine muted">近30轮 · 增加薄弱的十字交叉类型</span></div><div className="math-skill-grid">{stats.skills.map(s => <div key={s.code}><span>{s.name}</span><strong>{s.total ? `${Math.round(s.correct / s.total * 100)}%` : "待练习"}</strong><div className="progress-track"><span style={{ width: `${s.total ? s.correct / s.total * 100 : 0}%` }} /></div><small>{s.correct}/{s.total} 题正确</small></div>)}</div></section>}
    {challenge === FACTOR_TOPIC && math.recent.length > 0 && <section className="panel"><div className="panel-title"><h2>练习与挑战记录</h2></div><div className="math-history">{math.recent.map(r => <button key={r.id} className="math-history-row" onClick={async () => { try { setRun(await api("math.get", { id: r.id }, false)); } catch {} }}><span><strong>{r.mode === "challenge" ? "限时挑战" : "学习练习"} · {runName(r)}</strong><small>{shortDate(r.startedAt)} · {r.status === "expired" ? "已超时" : r.status === "abandoned" ? "已退出" : "已完成"}</small></span><strong>{r.points} 分<small>{r.correct}/{r.total} 题 · {timeText(r.elapsedMs ?? 0)}</small></strong><span>查看复盘 →</span></button>)}</div></section>}
    {challenge === EQUATION_TOPIC && <EquationHistory onView={async id => { try { setEquationRun(await api("math.equation.get", { id }, false)); } catch {} }} />}
    {challenge === FRACTION_TOPIC && <FractionHistory onView={async id => { try { setFractionRun(await api("math.fraction.get", { id }, false)); } catch {} }} />}
    </div>
  </div>;
}

function FactorGame({ initial, onClose }: { initial: PublicMathRun; onClose: () => void }) {
  const { data, api, refresh, busy } = useLearning();
  const [run, setRun] = useState(initial), [values, setValues] = useState(["", "", "", ""]), [active, setActive] = useState(0), [inputError, setInputError] = useState("");
  const [now, setNow] = useState(Date.parse(initial.serverNow)), [hint, setHint] = useState(false), [wrongOnly, setWrongOnly] = useState(true);
  const inputs = useRef<(HTMLInputElement | null)[]>([]), submitButton = useRef<HTMLButtonElement | null>(null), inFlight = useRef(false), offset = useRef(0);
  const question = run.current, preview = run.previewIndex !== run.cursor, finished = run.status !== "active", child = data.actor.role === "child" || data.mathTesting === true;
  const [extraction, setExtraction] = useState({ numerator: "1", denominator: "1" }), [loadedKey, setLoadedKey] = useState("");
  const extractionKey = `factor-extraction:v1:${data.mathTesting ? data.actor.id : data.child?.id}:${run.id}:${run.previewIndex}`;
  let extracted: ReturnType<typeof factorExtraction> | null = null, extractionError = "";
  try { if (question && !question.form?.structured) extracted = factorExtraction(question, extraction.numerator, extraction.denominator); }
  catch (error) { extractionError = error instanceof Error ? error.message : "请检查提取因子。"; }
  const basis = extracted?.basis ?? factorBasis(question?.form);
  const targets = extracted ?? question;
  const receive = async (next: PublicMathRun) => { setRun(next); offset.current = Date.parse(next.serverNow) - Date.now(); setNow(Date.parse(next.serverNow)); if (next.status !== "active") await refresh(); };
  useEffect(() => { offset.current = Date.parse(initial.serverNow) - Date.now(); const t = setInterval(() => setNow(Date.now() + offset.current), 200); return () => clearInterval(t); }, []);
  useEffect(() => { setValues(["", "", "", ""]); setActive(0); setHint(false); setInputError(""); }, [run.previewIndex]);
  useEffect(() => {
    setExtraction({ numerator: "1", denominator: "1" });
    try {
      const saved = JSON.parse(localStorage.getItem(extractionKey) ?? "null");
      if (saved && typeof saved.numerator === "string" && saved.numerator.length <= 24 && typeof saved.denominator === "string" && saved.denominator.length <= 12) {
        setExtraction({ numerator: saved.numerator, denominator: saved.denominator });
        if (Array.isArray(saved.values) && saved.values.length === 4 && saved.values.every((v: unknown) => typeof v === "string" && /^[+\-−\d/\s]{0,20}$/.test(v))) setValues(saved.values);
      }
    } catch { /* Local storage never blocks answering. */ }
    setLoadedKey(extractionKey);
  }, [extractionKey]);
  useEffect(() => {
    if (loadedKey !== extractionKey || finished) return;
    try { localStorage.setItem(extractionKey, JSON.stringify({ ...extraction, values })); } catch { /* Keep working in memory. */ }
  }, [extractionKey, loadedKey, extraction, values, finished]);
  useEffect(() => { if (!busy && !finished) inputs.current[0]?.focus(); }, [run.previewIndex, busy, finished]);
  const remaining = run.deadlineAt ? Date.parse(run.deadlineAt) - now : null;
  const timedOut = run.timedOut || !finished && remaining !== null && remaining < 0;
  const nextField = (index: number) => { if (index < 3) { setActive(index + 1); inputs.current[index + 1]?.focus(); } else { setActive(4); submitButton.current?.focus(); } };
  const moveWithDirection = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    const alias = ({ w: "ArrowUp", a: "ArrowLeft", s: "ArrowDown", d: "ArrowRight" } as Record<string, string>)[event.key.toLowerCase()];
    const key = alias ?? event.key;
    if (!key.startsWith("Arrow") || event.shiftKey && !alias || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
    const input = event.currentTarget, start = input.selectionStart ?? 0, end = input.selectionEnd ?? start;
    const backward = key === "ArrowLeft" || key === "ArrowUp";
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    // WASD 手动移动光标并阻止字母输入；左右方向键保留原生移动与选区折叠。
    if (start !== end || (backward ? start > 0 : end < input.value.length)) {
      if (alias || !horizontal) {
        event.preventDefault();
        const caret = start !== end ? backward ? start : end : backward ? start - 1 : end + 1;
        input.setSelectionRange(caret, caret);
      }
      return;
    }
    event.preventDefault();
    const neighbor = key === "ArrowLeft" ? index % 2 === 1 ? index - 1 : -1
      : key === "ArrowRight" ? index % 2 === 0 ? index + 1 : -1
      : key === "ArrowUp" ? index >= 2 ? index - 2 : -1
      : index < 2 ? index + 2 : -1;
    const target = inputs.current[neighbor];
    if (!target || target.disabled) return;
    setActive(neighbor); target.focus();
    const caret = backward ? target.value.length : 0;
    target.setSelectionRange(caret, caret);
  };
  const submit = async () => {
    if (inFlight.current || busy || !child || !question || preview) return;
    const invalid = values.findIndex(v => !validScalar(v));
    if (invalid >= 0) { setInputError("请填入有效整数或分数，例如 -3/4，分母不能为0。"); setActive(invalid); inputs.current[invalid]?.focus(); return; }
    if (!extracted) { setInputError(extractionError || "请检查提取因子。"); return; }
    let factors;
    try { factors = extracted.toOriginal(values); } catch (error) { setInputError(error instanceof Error ? error.message : "请检查系数。"); return; }
    setInputError(""); inFlight.current = true;
    try { const next = await api("math.answer", { id: run.id, index: run.cursor, factors }, false); await receive(next); if (next.cursor === run.cursor && next.status === "active") { setActive(0); inputs.current[0]?.focus(); inputs.current[0]?.select(); } }
    catch { try { await receive(await api("math.get", { id: run.id }, false)); } catch {} }
    finally { inFlight.current = false; }
  };
  const exit = async () => {
    if (finished || !child) { onClose(); await refresh(); return; }
    if (!window.confirm("退出本轮？已答题目会保留，本轮不发奖励；挑战计时不能暂停。")) return;
    try { await receive(await api("math.abandon", { id: run.id }, false)); } catch {}
  };
  const improvement = run.improvement;
  const repeatText = improvement?.repeat ? `上次满分 ${exactTime(improvement.previousElapsedMs!)}；再次满分且更快奖励${formatDuration(improvement.currentRewardSeconds)}。${run.rulesVersion >= 8 ? `另加提速秒数 × ${run.stage}关 ÷ 10，向下取整，每份${formatDuration(improvement.bonusRateSeconds)}。` : ""}${run.stage === 5 ? `满分未提速奖励${formatDuration(improvement.encouragementSeconds)}；${run.rulesVersion >= 7 && run.pointsPerQuestion <= 3 ? `97分以上未满分奖励${formatDuration(improvement.excellentSeconds)}；` : ""}提速超过10秒，下轮档位增加。` : "未提速无奖励。"}` : null;
  const rewardText = timedOut ? finished && run.cursor === run.total ? "本轮已超时，成绩已保存；即使满分也不计通关、不发奖励。" : "本轮已超时，挑战失败；可以继续做完，不计通关、不发奖励。" : repeatText ?? (run.rulesVersion >= 4 ? `${run.durationMs / 60000}分钟内达到95分有奖励，100分才通关；只有满分通关才按每完整提前${run.timeBonusStepMs / 1000}秒加奖。` : run.stage && run.rulesVersion >= 3 ? run.stage < 4 ? "100分通关才有奖励。" : "97分以上有奖励，100分才通关。" : "本轮继续按开局时的旧版奖励规则结算。");
  if (finished) {
    const submission = data.submissions.find(s => s.id === run.rewardSubmissionId), wrong = run.review.filter(a => !a.correct), visible = wrongOnly ? wrong : run.review;
    return <div className="factor-results"><button className="text-button" onClick={async () => { onClose(); await refresh(); }}>← 返回数学学习</button><section className="panel factor-result-hero"><span className="reward-icon"><Trophy size={36} /></span><span className="eyebrow blue">{runName(run)} · {run.mode === "challenge" ? "挑战结果" : "练习结果"}</span><h2>{run.progressReset ? "历史成绩 · 本关已重置为待挑战" : run.status === "expired" ? "本轮已超时，挑战失败" : run.status === "abandoned" ? "本轮已退出" : run.mode === "challenge" && run.passed ? run.stage ? "100分，闯关成功！" : `${run.total}题全对！` : "本轮完成，继续练强"}</h2><div className="factor-result-number">{run.points}<small>/ 100 分</small></div><p>首次答对 {run.correct}/{run.attempted} 题 · 完成 {run.cursor}/{run.total} 题 · 用时 {timeText(run.elapsedMs ?? 0)}</p>{run.rewardSubmissionId ? <p className="notice subtle" role="status">{formatDuration(run.rewardSeconds)} 编程时间奖励：{run.rewardCancelled ? "已按要求取消，不再入账" : submission?.status === "approved" ? "已入账" : submission?.status === "rejected" ? "家长已退回，可补充说明重新提交" : "已自动申请，等待家长审核"}。{improvement?.repeat ? run.rulesVersion >= 8 ? "本轮按重复挑战奖励结算，满分提速另计提速加奖。" : "本轮按开局时的重复挑战奖励结算。" : run.rulesVersion >= 4 ? "基础档互斥，仅100分通关可加提前完成奖。" : "只领取最高档，不叠加。"}</p> : <p className="muted">{run.mode === "practice" ? "学习练习不计奖、不解锁关卡。" : run.eligible ? "成绩已保存，对应奖励规则未启用。" : `${rewardText}未达标不扣分。`}</p>}{run.progressReset && <p className="notice subtle">这次成绩保留为历史记录；通关状态已重置，请重新挑战第四关。</p>}{run.rewardSubmissionId && !run.rewardCancelled && run.rulesVersion >= 4 && !improvement?.repeat && <p className="factor-reward-breakdown">基础奖励 {formatDuration(run.baseRewardSeconds)} + 提前完成奖励 {formatDuration(run.timeBonusSeconds)}（完整提前 {run.timeBonusUnits} × {run.timeBonusStepMs / 1000}秒）</p>}{improvement?.repeat && run.rulesVersion >= 8 && run.rewardSubmissionId && improvement.improved && <MathImprovementBonus stage={run.stage!} improvement={improvement} originalSeconds={run.baseRewardSeconds} totalSeconds={run.rewardSeconds} />}{improvement?.repeat && <p className="factor-improvement-result">上次满分 {exactTime(improvement.previousElapsedMs!)} · 本次 {exactTime(run.elapsedMs ?? 0)}。{run.passed ? improvement.improved ? `提速 ${(improvement.improvementMs! / 1000).toFixed(3)} 秒。` : "本次满分未提速。" : "本次未满分通关，不更新比较基线。"}{improvement.raisesTier && <>下次提速奖励档位：{formatDuration(improvement.nextRewardSeconds)}。</>}</p>}{run.passed && run.stage && !run.progressReset && !data.mathTesting && <p>{run.rulesVersion >= 6 ? run.stage < 5 ? `本关可继续挑战；解锁下一关需在 ${timeText(improvement!.unlockTargetMs!)} 内满分完成。本次${run.elapsedMs! <= improvement!.unlockTargetMs! ? "已达到目标" : "尚未达到目标（历史已达标的解锁保留）"}。` : "五关全部通关！第五关可以持续挑战。" : run.stage < 5 ? "旧轮次成绩已保留；下一关按历史最佳满分用时判断解锁。" : "五关全部通关！第五关可以继续挑战。"}</p>}{run.status === "expired" && run.cursor < run.total && child && <button className="button primary" disabled={busy} onClick={async () => { try { await receive(await api("math.resume", { id: run.id }, false)); } catch {} }}>继续完成剩余题目</button>}<button className="button secondary" onClick={async () => { onClose(); await refresh(); }}>返回课题，继续闯关</button></section>
      {run.review.length > 0 && <section className="panel"><div className="panel-title"><h2>解题复盘 · {wrong.length} 道错题</h2><label className="checkbox-label"><input type="checkbox" checked={wrongOnly} onChange={e => setWrongOnly(e.target.checked)} />只看错题</label></div>{visible.map(answer => <details className={`factor-review ${answer.correct ? "correct" : "wrong"}`} key={answer.index}><summary><Badge status={answer.correct ? "approved" : "rejected"}>{answer.correct ? "正确" : "需加强"}</Badge><strong>{answer.index + 1}. {polynomial(answer.problem.a, answer.problem.b, answer.problem.c, answer.problem.form)}</strong><span>展开解法</span></summary><p>首次答案：{factorExpression(answer.factors, answer.problem.form)}</p>{!answer.correct && <p>{answer.solved ? "后来已改对，首次仍记未通过。" : "本轮结束时尚未改对。"}</p>}<strong>{answer.explanation.expression}</strong>{answer.explanation.steps.map(step => <p key={step}>{step}</p>)}</details>)}{!visible.length && <p className="muted">本轮没有错题，取消“只看错题”可查看全部解法。</p>}</section>}
    </div>;
  }
  return <section className="factor-game" aria-label="因式分解游戏"><div className="factor-game-top"><button className="text-button" onClick={exit}>退出本轮</button><span>{runName(run)} · {run.mode === "challenge" ? "限时挑战" : "学习练习"}</span><strong className={remaining !== null && remaining < 60000 ? "urgent" : ""}><Timer size={18} />{remaining === null ? timeText(now - Date.parse(run.startedAt)) : timedOut ? `超时 +${timeText(-remaining)}` : timeText(remaining)}</strong></div><div className="factor-game-score"><span>第 <b>{run.previewIndex + 1}</b> / {run.total} 题</span><span>当前得分 <b>{run.points}</b> / 100</span><span>每题{run.pointsPerQuestion}分 · 首次作答计分</span></div><div className="progress-track"><span style={{ width: `${run.cursor / run.total * 100}%` }} /></div>
    {timedOut && <div className="factor-timeout-notice" role="status" aria-label="超时挑战提示">已超过{run.durationMs / 60000}分钟，挑战失败。可以继续完成全部题目，成绩会保留，但不计通关、不发奖励。</div>}
    <div className={`factor-last ${inputError || run.last && !run.last.correct ? "negative" : "positive"}`} role="status">{inputError || (run.last ? run.last.solved ? run.last.correct ? "上一题首次答对 ✓" : "已改对，首次仍记1道错题，继续下一题。" : "本题答错，请修改。多次答错只记1道错题，改对才能继续。" : "准备好，填写因式开始作答。")}</div>
    {run.questionMenu && <div className="factor-admin-jump"><strong>管理员测试 · 跳题预览</strong><label>第 <input title="输入题号后按 Enter 跳转" aria-label="跳转题号" type="number" min="1" max={run.total} key={`${run.id}:${run.previewIndex}`} defaultValue={run.previewIndex+1} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();const n=Number(e.currentTarget.value);if(Number.isInteger(n)&&n>=1&&n<=run.total)void api("math.jump",{id:run.id,index:n-1},false).then(receive).catch(()=>{});}}}/> 题</label><select aria-label="选择测试题目" value={run.previewIndex} disabled={busy} onChange={e=>void api("math.jump",{id:run.id,index:Number(e.target.value)},false).then(receive).catch(()=>{})}>{run.questionMenu.map(q=><option key={q.index} value={q.index}>{q.index+1}. {q.label}</option>)}</select>{preview&&<button className="button secondary" onClick={()=>void api("math.get",{id:run.id},false).then(receive).catch(()=>{})}>返回当前测试题</button>}<small>跳题只预览，不计分、不改变答题进度。</small></div>}
    {question && <MathSolution key={`${run.id}:${run.cursor}`} solution={run.solution} disabled={busy || !child || preview} onReveal={async()=>{await receive(await api("math.solution",{id:run.id,index:run.cursor},false));}}/>}
    {question && <div className="factor-play-layout"><div className="factor-problem">{question.form?.structured ? <AdvancedFactorInput key={`${run.id}:${run.previewIndex}`} problem={question} disabled={busy || !child} preview={preview} practice={run.mode === "practice"} onSubmit={async factors=>{await receive(await api("math.answer",{id:run.id,index:run.cursor,factors},false));}}/> : <><span className="eyebrow blue">{FACTOR_SKILLS[question.skill]}</span><h2 aria-label="待分解的多项式"><MathFractionText value={polynomial(question.a, question.b, question.c, question.form)} /></h2><p>左列相乘得首项系数，右列相乘得末项系数，交叉之和对应中间项。</p><div className="factor-extraction" aria-label="提取因子试算">
      <span className="factor-extraction-equals">原式 =</span>
      <div className="factor-extraction-inputs"><input aria-label="提取因子分子" value={extraction.numerator} maxLength={24} autoComplete="off" spellCheck={false} disabled={busy || !child || preview} onChange={e => {
        const parts = e.target.value.split("/"); setExtraction(old => ({ numerator: parts.length === 2 ? parts[0] : e.target.value, denominator: parts.length === 2 ? parts[1] : old.denominator })); setInputError("");
      }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (e.shiftKey) void submit(); else document.getElementById("factor-extraction-denominator")?.focus(); } }} />
      <input id="factor-extraction-denominator" aria-label="提取因子分母" value={extraction.denominator} maxLength={12} inputMode="text" autoComplete="off" disabled={busy || !child || preview} onChange={e => { setExtraction(old => ({ ...old, denominator: e.target.value })); setInputError(""); }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (e.shiftKey) void submit(); else inputs.current[0]?.focus(); } }} /></div>
      <span aria-hidden="true">×</span><div className="factor-extraction-residual" aria-label="提取后的多项式">{extracted ? <>(<MathFractionText value={extracted.residual} />)</> : <span className="fine">请检查前置因子</span>}</div>
      <button type="button" className="text-button" disabled={busy || !child || extraction.numerator === "1" && extraction.denominator === "1"} onClick={() => { setExtraction({ numerator: "1", denominator: "1" }); setInputError(""); }}>还原1/1</button>
    </div>
    {extractionError ? <div className="factor-extraction-error" role="status">{extractionError}</div> : basis.outside && <div className="factor-extraction-common">括号内保留公因式 <strong>{basis.outside}</strong>，下方填写其余两个因式。</div>}<form onSubmit={e => { e.preventDefault(); void submit(); }}><div className="factor-cross-board"><div className="factor-cross-labels"><span>拆首项 · 乘积 <MathFractionText value={targets!.a} /></span><span>拆末项 · 乘积 <MathFractionText value={targets!.c} /></span></div><svg className="factor-cross-lines" viewBox="0 0 400 180" preserveAspectRatio="none" aria-hidden="true"><path d="M105 38 L295 142 M295 38 L105 142" /></svg><div className="factor-cross-inputs">{["第一个因式的首项系数", "第一个因式的末项系数", "第二个因式的首项系数", "第二个因式的末项系数"].map((label, i) => <label key={label} className={active === i ? "selected" : ""}><span className="factor-input-number">{i + 1}</span><input ref={node => { inputs.current[i] = node; }} aria-label={label} inputMode="text" autoComplete="off" autoCorrect="off" spellCheck={false} value={values[i]} placeholder="系数" disabled={busy || !child || preview} onFocus={() => setActive(i)} onChange={e => { if (/^[+\-−\d/\s]{0,20}$/.test(e.target.value)) setValues(old => old.map((v, j) => j === i ? e.target.value : v)); }} onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) { if (e.shiftKey) void submit(); else nextField(i); } } else moveWithDirection(e, i); }} />{(i % 2 === 0 ? basis.u : basis.v) && <b>{i % 2 === 0 ? basis.u : basis.v}</b>}</label>)}</div></div><p className="factor-middle-target">交叉相乘再相加 = <strong><MathFractionText value={coefficientTerm(targets!.b, basis.middle)} /></strong></p><button ref={submitButton} className="button primary factor-submit" type="submit" disabled={busy || !child || preview}>{busy ? "正在判定…" : run.last && !run.last.solved ? "改正并重新提交" : "提交并进入下一题"}<small>Shift + Enter</small></button></form>
      {run.mode === "practice" && <><button className="text-button" onClick={() => setHint(!hint)}>{hint ? "收起提示" : "给我解题提示"}</button>{hint && <div className="notice subtle">{question.skill.startsWith("cross") ? `找出两组系数，使左列乘积为${targets!.a}、右列乘积为${targets!.c}，交叉之和为${targets!.b}；分数用分子/分母输入。` : question.skill === "difference_squares" ? "识别两项的平方，用(A+B)(A-B)。" : "识别首尾平方，再核对中间项是否是乘积的两倍。"}</div>}</>}
    </>}</div><aside className="factor-info" aria-label="本轮信息"><h3>{timedOut ? "继续完成本轮" : run.mode === "challenge" ? "冲刺 100 分" : "看懂，再练熟"}</h3><div className="factor-info-score"><strong>{run.points}</strong><span>当前得分 / 100</span></div><dl><div><dt>已完成</dt><dd>{run.cursor} / {run.total} 题</dd></div><div><dt>首次错题</dt><dd>{run.attempted - run.correct} 题</dd></div><div><dt>最高可得</dt><dd>{100 - (run.attempted - run.correct) * run.pointsPerQuestion} 分</dd></div></dl><p>{run.mode === "practice" ? "不限时、不计奖。答对直接继续，答错原题改正。" : rewardText}</p><p>{run.advanced ? run.methodSummary : <>本轮{run.crossMin}～{run.crossMax}题十字交叉、{run.total - run.crossMax}～{run.total - run.crossMin}题公式，题序随机。</>}</p><div className="factor-keyboard-help"><strong>全键盘操作</strong><p>{run.advanced ? "整因式输入 · G键输入根式 · Enter换格" : "输入框 ① → ② → ③ → ④ → 提交"}</p><p><kbd>Enter</kbd> 下一格 / 提交<br /><kbd>Shift + Enter</kbd> 直接提交本题<br /><kbd>Tab</kbd> 切换焦点<br /><kbd>↑ ↓ ← →</kbd> {!run.advanced && <>或 <kbd>W A S D</kbd><br />W上／A左／S下／D右，先移动字符，到边界再换格</>}<br />分数示例：<b>-3/4</b></p></div></aside></div>}
    <p className="fine muted factor-game-note">按首次答案计分，错题改对才能继续；分数等价约分、交换因式均认可。挑战计时不能暂停，超时仍可做完；刷新可继续。{run.rulesVersion < 4 && `旧轮次沿用开局时的${run.durationMs / 60000}分钟时限与奖励规则。`}</p>
  </section>;
}
