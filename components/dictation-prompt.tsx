"use client";
import { Speak } from "./ui";
import { useLearning } from "./learning-context";

export function DictationPrompt({ word }: { word: { term: string; meaning?: string; grammar?: string; phoneticUK: string; phoneticUS: string; example: string } }) {
  const { notify } = useLearning();
  const examples = word.example.split(/\r?\n/).map(line => line.split("｜")[0].trim()).filter(Boolean);
  return <div className="spelling-prompt"><h3>听发音，写出英文单词</h3>
    <div className="phonetics"><span>英 {word.phoneticUK || "音标待补充"}</span><span>美 {word.phoneticUS || "音标待补充"}</span></div>
    <div className="dictation-word-audio"><Speak term={word.term} word={word} accent="UK" concealTerm label="听英式发音" onError={s => notify(s, true)} /><Speak term={word.term} word={word} accent="US" concealTerm label="听美式发音" onError={s => notify(s, true)} /></div>
    {examples.length > 0 && <div className="dictation-examples"><span>例句朗读（设备语音）</span><div>{examples.map((example, i) => <Speak key={`${i}-${example}`} term={example} accent="UK" sentence concealTerm label={`听例句 ${i + 1}`} onError={s => notify(s, true)} />)}</div></div>}
  </div>;
}
