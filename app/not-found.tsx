import Link from "next/link";
export default function NotFound() { return <main className="error-page"><h1>这个页面暂时无法访问</h1><p>页面可能不存在，或当前账号没有访问权限。</p><Link href="/" className="button primary">回到学习首页</Link></main>; }
