import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import katex from "katex";
import { z } from "zod";

const run = promisify(execFile);
const host = process.env.MATH_PRINT_BIND;
const peer = process.env.MATH_PRINT_PEER;
const port = Number(process.env.MATH_PRINT_PORT ?? "18765");
const secret = process.env.MATH_PRINT_TOKEN;
if (!host || !peer || !/^[a-f0-9]{64}$/i.test(secret ?? "")) throw new Error("缺少打印代理监听地址、对端地址或密钥");
const authorization = Buffer.from("Bearer " + secret);
const limit = 36_000_000;
const cupsEnvironment = { ...process.env, LC_ALL: "C" };
const validQueue = /^[\w.-]{1,127}$/;
const jobSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(150),
  items: z.array(z.object({
    statement: z.string().max(12000), solution: z.string().max(12000), kind: z.string().max(10),
    image: z.string().max(3_600_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(), imageStatement: z.boolean(),
  })).min(1).max(30),
});
const require = createRequire(import.meta.url);
const katexDirectory = dirname(require.resolve("katex/dist/katex.min.css"));
const katexStyle = readFileSync(join(katexDirectory, "katex.min.css"), "utf8")
  .replace(/url\((fonts\/[\w.-]+)\)/g, (_, relative) => relative.endsWith(".woff2")
    ? 'url(data:font/woff2;base64,' + readFileSync(join(katexDirectory, relative)).toString("base64") + ')' : 'url(data:,)');
const paperStyle = [
  "@page{size:A4;margin:13mm 14mm 15mm}",
  'body{font:12pt/1.6 "Noto Sans CJK SC",sans-serif;color:#161616;margin:0}',
  "h1{font-size:17pt;line-height:1.4;margin:0 0 5mm}ol{padding:0;margin:0}",
  "li{display:grid;grid-template-columns:8mm minmax(0,1fr);break-inside:avoid;margin-bottom:5mm}",
  ".question{white-space:pre-wrap;overflow-wrap:anywhere}",
  "img{display:block;max-width:100%;max-height:75mm;object-fit:contain;object-position:left;margin:2mm 0}",
  "img.body{max-height:210mm;height:auto}.space{height:15mm}",
].join("");
const formula = /(?<!\\)(\$\$[\s\S]+?(?<!\\)\$\$|\$[^\n$]+?(?<!\\)\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;
const escape = (value) => value.replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;",
}[char]));

function text(value) {
  return value.split(formula).map((part, index) => {
    if (index % 2 === 0) return escape(part);
    const displayMode = part.startsWith("$$") || part.startsWith("\\[");
    const size = part.startsWith("$$") || part.startsWith("\\") ? 2 : 1;
    return katex.renderToString(part.slice(size, -size), {
      displayMode, trust: false, throwOnError: false, maxExpand: 300, maxSize: 12,
    });
  }).join("");
}

async function choosePrinter() {
  const configured = process.env.MATH_PRINT_QUEUE?.trim();
  const argv = configured ? ["-a", configured] : ["-a"];
  if (configured && !validQueue.test(configured)) return null;
  const { stdout } = await run("lpstat", argv, {env: cupsEnvironment, timeout: 3000}).catch(() => ({stdout:""}));
  const available = stdout.split("\n").flatMap(line => {
    const match = line.match(/^([\w.-]+) accepting requests\b/);
    return match ? [match[1]] : [];
  });
  if (configured) return available.includes(configured) ? configured : null;
  if (available.length <= 1) return available[0] ?? null;
  const defaults = await run("lpstat", ["-d"], {env: cupsEnvironment, timeout: 3000}).catch(() => ({stdout:""}));
  const name = defaults.stdout.match(/^system default destination:\s*([\w.-]+)/m)?.[1];
  return available.includes(name) ? name : null;
}

async function render(job) {
  const browser = await chromium.launch({ executablePath: process.env.MATH_PRINT_CHROME || undefined, timeout: 10000,
    args: ["--disable-background-networking"] });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    await context.route("**/*", route => route.abort());
    const page = await context.newPage();
    const questions = job.items.map((q, index) => '<li><b>' + (index + 1) + '.</b><section>'
      + (q.imageStatement && q.image ? "" : '<div class="question">' + text(q.statement) + '</div>')
      + (q.image ? '<img class="' + (q.imageStatement ? 'body' : '') + '" src="data:image/jpeg;base64,' + q.image + '">' : '')
      + (q.solution ? '<div class="question">' + text(q.solution) + '</div>' : '')
      + (!q.solution && !job.title.endsWith(" · 参考答案") && !["选择题", "填空题"].includes(q.kind) ? '<div class="space"></div>' : '')
      + '</section></li>').join("");
    await page.setContent('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>' + katexStyle + paperStyle
      + '</style><h1>' + escape(job.title) + '</h1><ol>' + questions + '</ol></html>', {waitUntil:"load", timeout:15000});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.pdf({preferCSSPageSize:true, printBackground:true, timeout:15000});
  } finally { await browser.close(); }
}

function spool(queue, bytes) {
  return new Promise((resolve, reject) => {
    const localSubmit = process.env.MATH_PRINT_LP;
    const child = spawn(localSubmit || "lp", ["-d",queue,"-n","1","-o","media=A4","-t","LearningSite Math","-"], {env:cupsEnvironment});
    const deadline = setTimeout(() => child.kill(localSubmit ? "SIGTERM" : "SIGKILL"), localSubmit ? 30000 : 8000).unref();
    let output = "";
    child.stdout.setEncoding("utf8").on("data", part => { output += part; });
    child.stderr.resume();
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", code => {
      clearTimeout(deadline);
      const job = output.match(/^request id is ([\w.-]+-\d+)\b/m)?.[1];
      if (code === 0 && job) resolve(job);
      else reject(new Error("CUPS 未返回任务编号"));
    });
    child.stdin.end(bytes);
  });
}
const submitted = new Map();
let busy = false;

function send(response, status, body) {
  response.writeHead(status, {"Content-Type":"application/json", "Cache-Control":"no-store"});
  response.end(JSON.stringify(body));
}
const server = createServer({requestTimeout:45000, headersTimeout:8000}, async (request,response) => {
  const key = Buffer.from(request.headers.authorization ?? "");
  if (request.socket.remoteAddress !== peer || key.length !== authorization.length || !timingSafeEqual(key,authorization)) {
    send(response,403,{error:"forbidden"});
    return;
  }
  if (request.url === "/health" && request.method === "GET") {
    send(response,200,{ready:!!await choosePrinter()});
    return;
  }
  if (request.url !== "/print" || request.method !== "POST") { send(response,404,{error:"not found"}); return; }
  const length = Number(request.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length < 1 || length > limit) { send(response,413,{error:"invalid size"}); return; }
  if (busy) { send(response,409,{error:"busy"}); return; }
  busy = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > limit) { send(response,413,{error:"job too large"}); return; }
      chunks.push(chunk);
    }
    let parsed;
    try { parsed = jobSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch {}
    if (!parsed?.success) { send(response,400,{error:"invalid print job"}); return; }
    const job = parsed.data;
    for (const [id, value] of submitted) if (Date.now() - value.time > 600_000) submitted.delete(id);
    const prior = submitted.get(job.id);
    if (prior) { send(response,200,{job:prior.job}); return; }
    const queue = await choosePrinter();
    if (!queue) { send(response,503,{error:"no printer"}); return; }
    const bytes = await render(job);
    const result = await spool(queue, bytes);
    submitted.set(job.id,{job:result,time:Date.now()});
    send(response,201,{job:result});
  } catch (error) {
    console.error("Print job failed", error instanceof Error ? error.message : String(error));
    if (!response.headersSent) send(response,502,{error:"print failed"});
  } finally { busy=false; }
});
server.listen(port,host,() => console.log("Print agent ready"));
