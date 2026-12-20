"use client";
import { useRef, useState, useLayoutEffect, type KeyboardEvent } from "react";
import type { FactorPublicProblem, Factors } from "../lib/factor-game";
import { validLinearFactor } from "../lib/factor-symbolic";
import { factorTrial, type FactorTrialState, type FactorTrialOrder } from "../lib/factor-cancellation";
import { advancedKindLabel, advancedSteps } from "../lib/factor-advanced";
import { trialPolynomialRoot } from "../lib/factor-trial-root";
import { MathFractionText } from "./math-fraction-text";

function isRootKey(event: KeyboardEvent<HTMLInputElement>) {
  return !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
    && event.key.toLowerCase() === "g";
}

export function AdvancedFactorInput({problem,disabled,preview,onSubmit,practice}:{problem:FactorPublicProblem;disabled:boolean;preview:boolean;onSubmit:(f:Factors)=>Promise<void>;practice:boolean}) {
  const p=problem.form!.structured!, [values,setValues]=useState<string[]>(Array(p.slots).fill("")), [error,setError]=useState(""), [trial,setTrial]=useState("1/1"), [hint,setHint]=useState(false), [cancellation,setCancellation]=useState("1/1"), [order,setOrder]=useState<FactorTrialOrder>("cancel-first");
  const [rootInput,setRootInput]=useState(""), [rootCheck,setRootCheck]=useState<ReturnType<typeof trialPolynomialRoot>|null>(null), [rootError,setRootError]=useState("");
  const inputs=useRef<(HTMLInputElement|null)[]>([]), active=useRef(0), submit=useRef<HTMLButtonElement|null>(null), sending=useRef(false);
  const trialInput = useRef<HTMLInputElement>(null), cancellationInput = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<{ input: HTMLInputElement; position: number } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingCaret.current;
    if (!pending) return;
    pendingCaret.current = null;
    pending.input.setSelectionRange(pending.position, pending.position);
  }, [values, trial, cancellation]);

  function insertRoot(input: HTMLInputElement | null, change: (value: string) => void) {
    if (!input || input.disabled) return;
    const { value, maxLength } = input;
    const start = input.selectionStart ?? value.length, end = input.selectionEnd ?? start;
    const next = value.slice(0, start) + "√" + value.slice(end);
    if (maxLength >= 0 && next.length > maxLength) return;
    input.focus();
    if (next === value) input.setSelectionRange(start + 1, start + 1);
    else {
      pendingCaret.current = { input, position: start + 1 };
      change(next);
    }
  }

  function updateTrial(value: string) {
    setTrial(value);
    setRootCheck(null);
    setRootError("");
  }

  function trialField(which: "cancel" | "extract", label: string) {
    const isExtract = which === "extract";
    const ref = isExtract ? trialInput : cancellationInput;
    const change = isExtract ? updateTrial : setCancellation;
    const name = isExtract ? "试提因子" : "约分因子";
    return <div className="factor-trial-field" key={which}>
      <label>{label}<input
        ref={ref}
        aria-label={isExtract ? "试提公因式" : name}
        value={isExtract ? trial : cancellation}
        maxLength={80}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        onChange={e => change(e.target.value)}
        onKeyDown={e => {
          if (isRootKey(e)) {
            e.preventDefault();
            insertRoot(e.currentTarget, change);
          }
        }}
      /></label>
      <button type="button" className="button secondary factor-trial-root-key" aria-label={`向${name}插入根号`}
        title="插入根号（G）" disabled={disabled} onMouseDown={e => e.preventDefault()}
        onClick={() => insertRoot(ref.current, change)}>√</button>
    </div>;
  }
  const workflow=factorTrial({numerator:p.expression,denominator:p.denominator??"1",extraction:trial,...(p.denominator?{cancellation}:{}),order});
  const checkRoot=()=>{
    // Like trial extraction, root testing is local scratch work. Admin previews
    // may use it without answering, advancing the round or recording a score.
    if(disabled||workflow.error)return;
    try{const result=trialPolynomialRoot(workflow.result.numerator,rootInput);setRootCheck(result);setRootError("");if(result.isRoot)setTrial(workflow.result.outside==="1"?result.factor:`(${trial})(${result.factor})`);}catch(e){setRootCheck(null);setRootError(e instanceof Error?e.message:"请检查试根数");}
  };
  const cancelInput = trialField("cancel", `${order === "cancel-first" ? "①" : "②"} 约分因子`);
  const extractInput = trialField("extract", (p.denominator ? (order === "extract-first" ? "①" : "②") + " " : "") + "试提因子");
  const swap=<button key="swap" type="button" className="factor-order-swap" aria-label="交换约分与试提顺序" aria-pressed={order==="extract-first"} title={order==="cancel-first"?"切换为先试提，再约分":"切换为先约分，再试提"} disabled={disabled} onClick={()=>setOrder(o=>o==="cancel-first"?"extract-first":"cancel-first")}>⇄</button>;
  const expression=(state:FactorTrialState)=><>{state.outside!=="1"&&<><MathFractionText value={`(${state.outside})`}/><span> × </span></>}{state.denominator!=="1"?<span className="factor-algebra-fraction"><span><MathFractionText value={state.numerator}/></span><span><MathFractionText value={state.denominator}/></span></span>:<span>(<MathFractionText value={state.numerator}/>)</span>}</>;
  const changeAnswer = (index: number, value: string) => setValues(old => old.map((previous, i) => i === index ? value : previous));
  const insertAnswerRoot = (index: number) => insertRoot(inputs.current[index], value => changeAnswer(index, value));
  const send=async()=>{if(disabled||preview||sending.current)return;const invalid=values.findIndex(v=>!validLinearFactor(v));if(invalid>=0){setError("每格填写一个完整的一次因式，例如 x-√2、2x+1 或 x+y。请继续分解二次因式。");inputs.current[invalid]?.focus();return;}setError("");sending.current=true;try{await onSubmit([...values,...Array(4-p.slots).fill("1")] as Factors);}catch(e){setError(e instanceof Error?e.message:"提交失败，请重试。");}finally{sending.current=false;}};
  const key=(e:KeyboardEvent<HTMLInputElement>,i:number)=>{if(e.nativeEvent.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;if(isRootKey(e)){e.preventDefault();insertAnswerRoot(i);}else if(e.key==="Enter"){e.preventDefault();if(e.repeat)return;if(e.shiftKey)void send();else if(i+1<p.slots)inputs.current[i+1]?.focus();else submit.current?.focus();}};
  return <div className="factor-advanced"><span className="eyebrow blue">{advancedKindLabel(p)}</span><h2 aria-label="待分解的多项式">{p.denominator?<span className="factor-algebra-fraction"><span><MathFractionText value={p.expression}/></span><span><MathFractionText value={p.denominator}/></span></span>:<MathFractionText value={p.expression}/>}</h2>{p.restrictions&&<p className="factor-domain"><strong>原式限制：</strong>{p.restrictions.join("，")}（约分后仍保留）</p>}
    <p>分解为 {p.slots} 个一次因式。每格填写整个因式，顺序可交换。</p>
    {p.kind==="trial-root"&&<div className="factor-root-trial" aria-label="试根工具"><div className="factor-root-trial-controls"><label>试根 x =<input aria-label="试根数" value={rootInput} maxLength={24} disabled={disabled} placeholder="如 -1、1/2" autoComplete="off" onChange={e=>{setRootInput(e.target.value);setRootCheck(null);setRootError("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();checkRoot();}}}/></label><button type="button" className="button secondary" disabled={disabled||!rootInput.trim()||Boolean(workflow.error)} onClick={checkRoot}>验证并提取</button><span>检验当前剩余式；等于0时自动提取一次因式，可继续试下一个根。</span></div><div aria-live="polite">{rootError&&<p className="factor-extraction-error" role="alert">{rootError}</p>}{rootCheck&&<p className={rootCheck.isRoot?"positive":"muted"}><MathFractionText value={`代入 ${rootCheck.candidate}，结果为 ${rootCheck.value}`}/>{rootCheck.isRoot?<>，已提出因式 <MathFractionText value={`(${rootCheck.factor})`}/>，降次结果见下方。</>:"，不是当前剩余式的根，请换一个数再试。"}</p>}</div></div>}
    <div className="factor-advanced-trial"><div className="factor-trial-controls">{p.denominator?(order==="cancel-first"?[cancelInput,swap,extractInput]:[extractInput,swap,cancelInput]):extractInput}</div><div className="factor-trial-output">
      {p.denominator&&<p className="factor-trial-order" aria-live="polite">{order==="cancel-first"?"先约分 → 再提公因子":"先提公因子 → 再约分"}</p>}
      {p.denominator&&workflow.steps[0]&&(workflow.steps.some(s=>s.changed)||workflow.error)&&<div className="factor-trial-intermediate" aria-label="第一步结果"><small>第1步 · {workflow.steps[0].kind==="cancel"?"约分后":"提取后"}</small><div>{expression(workflow.steps[0].state)}</div></div>}
      <div className="factor-trial-residual" aria-label="试提后的式子">{workflow.error?<small role="status">第{workflow.error.step}步{workflow.error.kind==="cancel"?"约分":"试提"}：{workflow.error.message}</small>:<><small className="factor-trial-equals">原式 = </small>{expression(workflow.result)}</>}</div>
    </div><button type="button" className="text-button" disabled={disabled} onClick={()=>updateTrial("1/1")}>还原1/1</button>{p.denominator&&<button type="button" className="text-button" disabled={disabled} onClick={()=>setCancellation("1/1")}>还原约分</button>}</div>{p.denominator&&<p className="factor-cancellation-note">点击 ⇄ 交换运算顺序，两个因子的值保留；约分只作用于当前剩余分式，原式取值限制保留。</p>}

    <form onSubmit={e=>{e.preventDefault();void send();}}><div className="factor-whole-factors">{values.map((v,i)=><label key={i}><span>因式 {i+1}</span><div><b>(</b><input ref={n=>{inputs.current[i]=n;}} aria-label={`完整因式${i+1}`} value={v} disabled={disabled||preview} maxLength={80} placeholder="如 x-√2" autoComplete="off" spellCheck={false} onFocus={()=>{active.current=i;}} onChange={e=>changeAnswer(i,e.target.value)} onKeyDown={e=>key(e,i)}/><b>)</b></div></label>)}</div><div className="factor-root-help"><button type="button" className="button secondary" disabled={disabled||preview} onMouseDown={e=>e.preventDefault()} onClick={()=>insertAnswerRoot(active.current)}>√ 根式</button><span>G 输入 √；支持 √2、sqrt(2)、x/2。Enter 下一格，Shift + Enter 提交。</span></div>{error&&<p className="factor-extraction-error" role="alert">{error}</p>}<button ref={submit} type="submit" className="button primary factor-submit" disabled={disabled||preview}>{preview?"题目预览中，请返回当前测试题作答":"提交并进入下一题"}</button></form>
    {practice&&<><button className="text-button" onClick={()=>setHint(!hint)}>解题提示</button>{hint&&<div className="notice subtle">{advancedSteps(p).map(s=><p key={s}>{s}</p>)}</div>}</>}
  </div>;
}
