import { printConfig } from "@site/server";
import { UserError } from "@/lib/errors";
import { hasImageStatement, type MathQuestion } from "@/lib/math-mistake-content";
import { db } from "@/lib/db";

export async function mathPrintAgent() {
  const configured = await printConfig();
  return configured?.url && configured.token && /^[a-f0-9]{64}$/i.test(configured.token)
    ? { url: configured.url, token: configured.token } : null;
}

export async function sendMathPrint(
  agent: { url: string; token: string }, childId: string, requestId: string, title: string,
  items: { question: MathQuestion; imageId: string | null }[], answers: boolean
) {
  const imageIds = answers ? [] : [...new Set(items.flatMap(({ imageId }) => imageId ? [imageId] : []))];
  const images = imageIds.length ? await db.mathMistakeImage.findMany({
    where: { id: { in: imageIds }, childId }, select: { id: true, jpeg: true }
  }) : [];
  if (images.length !== imageIds.length) throw new UserError("题图正在更新，请重新打开打印预览", 409);
  const imageBytes = images.reduce((total, { jpeg }) => total + jpeg.byteLength, 0);
  if (imageBytes > 26_000_000) throw new UserError("试卷配图较多，请分卷或使用浏览器打印", 413);
  const byId = new Map(images.map(({ id, jpeg }) => [id, Buffer.from(jpeg).toString("base64")]));
  const payload = {
    id: requestId,
    title,
    items: items.map(({ question, imageId }) => ({
      statement: answers ? question.answer || "参考答案待补充" : question.statement,
      solution: answers ? question.solution : "",
      kind: question.kind,
      image: imageId ? byId.get(imageId) : undefined,
      imageStatement: !answers && hasImageStatement(question),
    })),
  };
  let response: Response;
  try {
    response = await fetch(new URL("/print", agent.url), {
      method: "POST",
      headers: {Authorization: "Bearer " + agent.token, "Content-Type": "application/json"},
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(40_000),
    });
  } catch {
    throw new UserError("联系不到家中打印主机。请确认主机在线，或使用浏览器打印", 502);
  }
  if (response.status === 503) throw new UserError("家中主机上没有可用的打印队列，可使用浏览器打印", 503);
  if (response.status === 409) throw new UserError("家中打印主机正在处理任务，请稍后再试", 409);
  if (!response.ok) throw new UserError("家中打印主机未确认提交，请先检查打印队列", 502);
  const data = await response.json().catch(() => null);
  if (!data || typeof data.job !== "string") throw new UserError("家中打印主机未返回任务编号，请检查打印队列", 502);
  return { job: data.job };
}
