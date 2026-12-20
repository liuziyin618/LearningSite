import { trialRootFactors, TRIAL_ROOT_PLAN, TRIAL_ROOT_LEVELS, type TrialRootDifficulty } from "./factor-trial-root";
import type { FactorProblem, FactorForm, Factors } from "./factor-game";
import { algebraProduct, formatAlgebra, parseAlgebra, algebraMultiply, algebraEqual, validLinearFactor } from "./factor-symbolic";
export const ADVANCED_KINDS = {
  "trial-root": "试根与降次", bridge: "小系数衔接", radical: "根式与公式", "common-expression": "提取括号公因式", nested: "连续两次分解",
  "simplify-factor": "先约分再分解", "combined-simplify": "约分与综合分解"
} as const;
export type StructuredFactor = { kind: keyof typeof ADVANCED_KINDS; expression: string; denominator?: string; restrictions?: string[]; slots: 2 | 3 | 4; trialDifficulty?: TrialRootDifficulty };
export const advancedKindLabel = (p: StructuredFactor) => ADVANCED_KINDS[p.kind] + (p.kind === "trial-root" && p.trialDifficulty ? ` · ${TRIAL_ROOT_LEVELS[p.trialDifficulty]}` : "");
export function correctStructured(p: StructuredFactor, factors: Factors) {
  try {
    if (!factors.slice(0,p.slots).every(validLinearFactor) || !factors.slice(p.slots).every(f=>algebraEqual(parseAlgebra(String(f)),parseAlgebra("1")))) return false;
    const result = algebraProduct(factors.slice(0,p.slots));
    return algebraEqual(p.denominator ? algebraMultiply(result,parseAlgebra(p.denominator)) : result,parseAlgebra(p.expression));
  } catch { return false; }
}
export function advancedSteps(p: StructuredFactor) {
  if (p.kind === "trial-root") return ["先试±1等小整数；非首一式还要按有理根定理试分数根。", "若P(r)=0，就提出对应的一次因式并降次；再对商式继续试根或用二次式公式分解。", "重根要重复提取；最后写成所有一次因式的乘积。分数根保留分数形式，避免小数误差。"];
  return [
    ...(p.denominator ? [`先记录原式限制：${p.restrictions?.join("，")}。`, "分解分子和分母，只能约去相乘的公共因式，不能约去相加的项。", "约分后继续分解；约去的因式仍须满足原式限制。"] : []),
    p.kind === "common-expression" || p.kind === "combined-simplify" ? "先把重复出现的整个括号作为公因式提出，再分解余下的二次式。" : p.kind === "nested" ? "先令 t=x²，分解关于t的二次式；代回x²后，对每个平方差继续分解。" : p.kind === "radical" ? "把常数写成根式的平方，结合平方差、完全平方或十字交叉；根式乘积须化简。" : "先检查公因式，再用十字交叉或平方公式。",
    `结果应为${p.slots}个一次因式的乘积，因式顺序可交换。`
  ];
}
export function generateAdvancedRound(stage: number, random: () => number, avoid: ReadonlySet<string>, total = 40, mixed = false, version = 15): FactorProblem[] {
  const plan: [keyof typeof ADVANCED_KINDS, number][] = version >= 17 && stage === 5 ? [["radical",5],["common-expression",5],["nested",7],["trial-root",8]] : version >= 16 ? stage === 4 ? [["bridge",2],["radical",7],["common-expression",9],["nested",7]] : [["radical",8],["common-expression",8],["nested",9]] : total === 25 ? stage === 4
    ? [["bridge",2],["radical",5],["common-expression",7],["nested",6],["simplify-factor",5]]
    : [["common-expression",4],["radical",4],["nested",5],["simplify-factor",7],["combined-simplify",5]] : stage === 4
    ? [["bridge",8],["radical",10],["common-expression",12],["nested",10]]
    : [["common-expression",6],["radical",6],["nested",8],["simplify-factor",12],["combined-simplify",8]];
  const int=(a:number,b:number)=>a+Math.floor(random()*(b-a+1)), signed=()=>int(1,5)*(random()<.5?-1:1);
  const linear=(n:number)=>`x${n<0?"-":"+"}${Math.abs(n)}`;
  const surds=[2,3,5,6,7,10,11,13], pickRoot=()=>surds[int(0,stage===4?3:5)];
  const result: FactorProblem[]=[], seen=new Set<string>();
  for(const[kind,count]of plan) for(let i=0;i<count;i++) {
    let found=false;
    for(let attempt=0;attempt<4000;attempt++) {
      const a=signed(),b=signed(),c=signed();
      let fs:string[],expression:string,denominator:string|undefined,restrictions:string[]|undefined;
      const trialDifficulty = kind === "trial-root" ? TRIAL_ROOT_PLAN[i] : undefined;
      if (kind === "trial-root") { const chosen = trialRootFactors(trialDifficulty!, i % 2, random); if (!chosen) continue; fs = chosen; expression = formatAlgebra(algebraProduct(fs)); }
      else if(kind==="bridge") { fs=[`${int(1,3)}x${a<0?"-":"+"}${Math.abs(a)}`,linear(b)]; expression=formatAlgebra(algebraProduct(fs)); }
      else if(kind==="radical") {
        const r=pickRoot(), s=stage===4?r:pickRoot();
        fs=[`x+${int(1,2)}√${r}`,`x${random()<.5?"-":"+"}${int(1,2)}√${s}`];
        expression=formatAlgebra(algebraProduct(fs));
      } else if(kind==="nested") {
        let u=int(1,8),v=int(1,8); if(u===v)continue;
        const p=stage===4?String(u):`√${surds[u-1]}`,q=stage===4?String(v):`√${surds[v-1]}`;
        fs=[`x-${p}`,`x+${p}`,`x-${q}`,`x+${q}`]; expression=formatAlgebra(algebraProduct(fs));
      } else if(kind==="common-expression") {
        const common=random()<.3?`x${c<0?"-":"+"}${Math.abs(c)}y`:linear(c);
        fs=[common,linear(a),linear(b)];
        expression=`x²(${common})${a+b ? ` ${a+b<0?"−":"+"} ${Math.abs(a+b)===1?"":Math.abs(a+b)}x(${common})` : ""} ${a*b<0?"−":"+"} ${Math.abs(a*b)}(${common})`;
      } else {
        const rad=pickRoot();
        const simpleA=stage===4?int(1,3):a, simpleB=stage===4?-simpleA:b;
        fs=kind==="simplify-factor"?[linear(simpleA),linear(simpleB)]:[linear(a),`x-√${rad}`,`x+√${rad}`];
        const cancelled=kind==="simplify-factor"?[linear(stage===4?int(1,3)*(c<0?-1:1):c)]:[linear(c),linear(int(6,9))];
        denominator=formatAlgebra(algebraProduct(cancelled));
        expression=formatAlgebra(algebraProduct([...fs,...cancelled]));
        restrictions=[...new Set(cancelled.map(f=>`x≠${-Number(f.slice(1))}`))];
      }
      const structured:StructuredFactor={kind,expression,slots:fs.length as 2|3|4,...(denominator?{denominator,restrictions}:{}), ...(trialDifficulty ? {trialDifficulty} : {})};
      const key=denominator?`(${expression}) / (${denominator})`:expression;
      if(seen.has(key)||(attempt<600&&avoid.has(key)))continue;
      const factors=[...fs,...Array(4-fs.length).fill("1")] as Factors;
      const form:FactorForm={kind:"quadratic",power:1,secondVariable:false,commonCoefficient:1,commonX:0,commonY:0,structured};
      const problem:FactorProblem={id:`advanced-${stage}-${result.length}-${int(100000,999999)}`,a:0,b:0,c:0,skill:kind==="trial-root"?"trial_root":kind==="nested"?"difference_squares":"cross_nonmonic",form,factors};
      if(!correctStructured(structured,factors))throw Error("高级题目校验失败："+JSON.stringify({structured,factors}));
      result.push(problem);seen.add(key);found=true;break;
    }
    if(!found)throw Error("未能生成足够的不同题目，请重试");
  }
  if (!mixed) return result;
  // Random sampling with a feasibility check: retain exact coverage, never put
  // equal kinds next to each other, and do not rely on retrying random shuffles.
  const buckets = plan.map(([kind])=>result.filter(p=>p.form!.structured!.kind===kind));
  const ordered:FactorProblem[]=[];let last=-1;
  while(ordered.length<result.length){
    const remaining=result.length-ordered.length-1;
    const candidates=buckets.map((bucket,i)=>i).filter(i=>i!==last&&buckets[i].length>0&&buckets.every((bucket,j)=>bucket.length-(j===i?1:0)<= (j===i?Math.floor(remaining/2):Math.ceil(remaining/2))));
    if(!candidates.length)throw Error("题型顺序无法交错");
    const weights=candidates.reduce((sum,i)=>sum+buckets[i].length,0);let pick=random()*weights;
    const chosen=candidates.find(i=>(pick-=buckets[i].length)<0)??candidates[candidates.length-1];
    const bucket=buckets[chosen], index=Math.floor(random()*bucket.length);
    ordered.push(bucket.splice(index,1)[0]);last=chosen;
  }
  return ordered;
}
