"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Trophy } from "lucide-react";
import "./math-mistakes.css";

const MathChallenges = dynamic(() => import("./math-learning").then(module => module.MathLearningView), {
  loading: () => <p className="mm-muted" role="status">正在打开数学挑战…</p>
});
const MathMistakes = dynamic(() => import("./math-mistakes").then(module => module.MathMistakes), {
  loading: () => <p className="mm-muted" role="status">正在打开数学错题…</p>
});

export function MathLearningNavigation({ layout }: { layout: (navigation: ReactNode, content: ReactNode) => ReactNode }) {
  const [mistakes, setMistakes] = useState(false);
  const [visited, setVisited] = useState(false);

  useEffect(() => {
    function sync() {
      const open = location.hash === "#mistakes";
      setMistakes(open);
      if (open) setVisited(true);
    }
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function select(open: boolean) {
    setMistakes(open);
    if (open) setVisited(true);
    history.replaceState(history.state, "", `${location.pathname}${location.search}${open ? "#mistakes" : ""}`);
  }

  return layout(
    <nav className="math-area-nav" aria-label="数学学习分区">
      <button type="button" aria-pressed={!mistakes} onClick={() => select(false)}><Trophy size={20} />数学挑战</button>
      <button type="button" aria-pressed={mistakes} onClick={() => select(true)}><BookOpen size={20} />数学错题</button>
    </nav>, <>
      <div className="math-challenge-pane" hidden={mistakes}><MathChallenges /></div>
      {visited && <div hidden={!mistakes}><MathMistakes visible={mistakes} /></div>}
    </>
  );
}
