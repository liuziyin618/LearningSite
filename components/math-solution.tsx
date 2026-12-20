"use client";
import { useRef, useState } from "react";
import type { MathSolution as Solution } from "../lib/math-solution";
import { Modal } from "./ui";
import { MathFractionText } from "./math-fraction-text";

export function MathSolution({ solution, disabled, onReveal }: { solution: Solution | null; disabled: boolean; onReveal: () => Promise<void> }) {
  const [open,setOpen]=useState(Boolean(solution)),[count,setCount]=useState(1),[loading,setLoading]=useState(false);
  const requesting=useRef(false);
  async function reveal(){
    if(disabled||requesting.current)return;
    if(solution){setOpen(true);return;}
    requesting.current=true;setLoading(true);
    try{await onReveal();setCount(1);setOpen(true);}catch{}finally{requesting.current=false;setLoading(false);}
  }
  return <div className="math-solution-entry">
    <button type="button" className="button secondary" disabled={disabled||loading} onClick={()=>void reveal()}>{loading?"正在记录并获取解答…":solution?"再次查看解答（本题已计错）":"查看解答（本题计错）"}</button>
    <span>{solution?"本题已记为错题；看懂后自行填写答案继续。":"想不出来时可查看思路与答案；点击后本题按答错计分。"}</span>
    {open&&solution&&<Modal wide title={`第${solution.index+1}题 · 思路与解答`} onClose={()=>setOpen(false)} footer={<button type="button" className="button primary" onClick={()=>setOpen(false)}>返回本题，练习作答</button>}>
      <div className="math-solution-content"><p className="math-solution-scoring">本题已记为错题，改对后仍不补分。本轮计时继续。</p>
        <div className="math-solution-question"><MathFractionText value={solution.question}/></div>
        <ol className="math-solution-steps">{solution.steps.slice(0,count).map((step,i)=><li key={i}><MathFractionText value={step}/></li>)}</ol>
        {count<solution.steps.length?<div className="math-solution-navigation"><button type="button" className="button primary" onClick={()=>setCount(c=>c+1)}>下一步（{count}/{solution.steps.length}）</button><button type="button" className="text-button" onClick={()=>setCount(solution.steps.length)}>展开全部步骤与答案</button></div>:<div className="math-solution-answer"><strong>最终答案</strong><p><MathFractionText value={solution.answer}/></p></div>}
      </div>
    </Modal>}
  </div>;
}
