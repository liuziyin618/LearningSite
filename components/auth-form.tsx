"use client";
import Link from "next/link";
import { useState } from "react";
import { BookOpen, Code2, Eye, EyeOff, Clock3, Check, LoaderCircle } from "lucide-react";
export default function AuthForm({ register = false }: { register?: boolean }) {
  const [show, setShow] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  return <main className="auth-page">
    <section className="auth-story"><Link href="/login" className="brand"><span className="brand-icon"><Clock3 size={24} /></span><span>学习时光<small>FAMILY LEARNING</small></span></Link><div className="auth-story-main"><span className="eyebrow">一点努力，一点成长</span><h1>把学习的积累，<br />变成热爱的时光。</h1><p>数学进步、记住一个新词、坚持每日复习。<br />每一次努力，都值得被认真记录。</p><div className="auth-flow"><span><BookOpen size={23} />完成学习</span><span className="flow-line" /><span><Check size={23} />家长确认</span><span className="flow-line" /><span><Code2 size={23} />编程时光</span></div></div><span className="auth-footer">属于我们家的成长记录</span></section>
    <section className="auth-form-panel"><div className="auth-form-wrap"><div className="mobile-brand brand"><span className="brand-icon"><Clock3 size={22} /></span>学习时光</div><span className="eyebrow blue">{register ? "加入我们的家庭" : "欢迎回来"}</span><h2>{register ? "创建家长账号" : "开启今天的学习"}</h2><p className="muted">{register ? "使用管理员提供的一次性邀请码加入。" : "使用你的家庭账号登录学习站。"}</p>
      <form method="post" action={register ? "/api/register" : "/api/session"} onSubmit={async e => { e.preventDefault(); setBusy(true); setError(""); const f = new FormData(e.currentTarget); try { const body = { username: f.get("username"), password: f.get("password"), remember: f.get("remember") === "on", ...(register ? { token: f.get("token"), name: f.get("name") } : {}) }; const response = await fetch(register ? "/api/register" : "/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); window.location.href = register ? "/login?registered=1" : "/"; } catch (err) { setError(err instanceof Error ? err.message : "请求失败，请重试"); } finally { setBusy(false); } }}>
        {register && <><label>家长邀请码<input name="token" required autoComplete="off" placeholder="粘贴管理员提供的邀请码" /></label><label>称呼<input name="name" required maxLength={30} autoComplete="name" placeholder="例如：妈妈" /></label></>}
        <label>用户名<input name="username" required autoComplete="username" autoCapitalize="none" maxLength={50} placeholder="输入用户名" /></label>
        <label>密码<div className="password-input"><input name="password" type={show ? "text" : "password"} required minLength={register ? 8 : 1} maxLength={128} autoComplete={register ? "new-password" : "current-password"} placeholder={register ? "至少 8 位" : "输入密码"} /><button type="button" className="icon-button" aria-label={show ? "隐藏密码" : "显示密码"} onClick={() => setShow(!show)}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button></div></label>
        {!register && <label className="checkbox-label"><input name="remember" type="checkbox" defaultChecked />保持登录 30 天</label>}
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button primary full" disabled={busy}>{busy && <LoaderCircle size={18} className="spin" />}{busy ? "请稍候…" : register ? "创建家长账号" : "登录学习站"}</button>
      </form><p className="auth-note">{register ? <>已有账号？<Link href="/login">返回登录</Link></> : <>收到家长邀请码？<Link href="/register">加入家庭</Link></>}</p>{!register && <p className="fine muted">浏览器可以记住用户名和密码，<br />账号由家庭管理员创建。</p>}
    </div></section>
  </main>;
}
