"use client";
import { RotateCcw } from "lucide-react";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="error-page"><div className="brand-icon">时</div><h1>暂时无法打开学习站</h1><p>连接暂时中断，已保存的学习记录不会丢失。</p><button className="button primary" onClick={reset}><RotateCcw size={18} />重新连接</button></main>;
}
