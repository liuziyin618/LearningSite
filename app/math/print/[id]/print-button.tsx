"use client";

import { Printer } from "lucide-react";
import { useRef, useState } from "react";

export function PrintMathPaper({ direct, id, childId, question, answers }: {
  direct: boolean; id: string; childId: string; question: boolean; answers: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const requestId = useRef("");
  async function send() {
    if (busy) return;
    setBusy(true); setResult("");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const response = await fetch("/api/math-mistakes/print?childId=" + encodeURIComponent(childId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, requestId: requestId.current, question, answers }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "打印任务提交失败");
      setResult("已进入打印队列 · " + data.job);
      requestId.current = "";
    } catch (error) {
      setResult(error instanceof Error ? error.message : "打印任务提交失败");
    } finally { setBusy(false); }
  }
  return <><button className="button primary" type="button" onClick={async () => {
    await document.fonts.ready;
    await Promise.allSettled(Array.from(document.images).map(image => image.decode()));
    window.print();
  }}><Printer size={18} />浏览器打印</button>
    {direct && <button className="button secondary" type="button" onClick={() => void send()} disabled={busy}>
      <Printer size={18} />{busy ? "正在提交…" : "发送到家中打印机"}
    </button>}
    {result && <span role="status">{result}</span>}
  </>;
}
