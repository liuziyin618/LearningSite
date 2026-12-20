import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MathPaperGradeButton } from "@/components/math-paper-grading";
import { MathQuestionBody, MathQuestionText } from "@/components/math-question-text";
import { UserError } from "@/lib/errors";
import { mathMistakeAccess } from "@/lib/math-mistake-access";
import { getMathMistakeForPrint, getMathPaper } from "@/lib/math-mistake-store";
import { mathPrintAgent } from "@/lib/math-print-agent";
import { mathImageUrl } from "@/lib/math-mistake-types";
import { PrintMathPaper } from "./print-button";
import "./print.css";
import "@/components/math-mistakes.css";

export const metadata = { title: "打印数学试卷 · 学习时光", robots: { index: false, follow: false } };

export default async function MathPrintPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ childId?: string; answers?: string; question?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (typeof query.childId !== "string" || id.length > 100) notFound();
  let access;
  try {
    access = await mathMistakeAccess(query.childId);
  } catch (error) {
    if (error instanceof UserError) {
      if (error.status === 401) redirect("/login");
      notFound();
    }
    throw error;
  }
  const question = query.question === "1";
  const answers = !question && query.answers === "1";
  if (answers && !access.canManage) notFound();
  const document = question ? await getMathMistakeForPrint(access.learner.id, id, false) : await getMathPaper(access.learner.id, id, access.canManage);
  if (!document) notFound();
  const paper = "items" in document ? document : null;
  const items = "items" in document ? document.items : [document];
  const title = "items" in document ? document.title : document.question.title || "数学错题";
  const direct = access.canManage && Boolean(await mathPrintAgent());

  return <main className="mp-page">
    <nav className="mp-controls" aria-label="试卷打印">
      <Link href="/math#mistakes" className="button secondary">返回数学错题</Link>
      <PrintMathPaper direct={direct} id={id} childId={access.learner.id} question={question} answers={answers} />
    </nav>
    {!answers && paper && access.canManage && <p id="paper-grading" className="mp-screen-only mp-grade-hint">纸卷做完后，点击每题旁的「判卷」。</p>}
    <article className="mp-sheet">
      <header className="mp-heading"><h1>{title}{answers ? " · 参考答案" : ""}</h1>{paper && <p>共 {items.length} 题</p>}
        {!answers && paper && <div className="mp-fields"><span>姓名 __________________</span><span>日期 __________________</span></div>}
      </header>
      <ol className="mp-questions">
        {items.map((item, index) => <li className="mp-question" key={item.id}>
          <strong className="mp-number">{index + 1}.</strong>
          <div className="mp-question-content">
            {answers ? <>
              {item.question.answer ? <MathQuestionText text={item.question.answer} /> : <p>参考答案待补充</p>}
              {item.question.solution && <MathQuestionText text={item.question.solution} />}
            </> : <>
              <MathQuestionBody question={item.question} className="mp-diagram" image={item.imageId && mathImageUrl(access.learner.id, item.imageId)} />
              {access.canManage && paper && <MathPaperGradeButton childId={access.learner.id} paperId={paper.id} itemId={item.id}
                index={index + 1} testedAt={paper.testedAt} updatedAt={paper.updatedAt} outcome={paper.items[index].outcome} review={paper.items[index].review} />}
              {item.question.kind !== "选择题" && item.question.kind !== "填空题" && <div className="mp-writing-space" aria-hidden="true" />}
            </>}
          </div>
        </li>)}
      </ol>
    </article>
  </main>;
}
