# 学习时光

面向家庭的学习管理网站，支持家长和孩子分账号使用。

- **英语** · 单词卡片、听写、间隔复习和范文背诵
- **数学** · 闯关练习、错题管理、相似题生成和组卷打印
- **OI** · 知识点管理、待学习队列和学习笔记
- **家庭管理** · 作业跟踪、任务审核、奖励与每周结算

## 本地运行

准备 Node.js 24、npm 和一个空的 PostgreSQL 数据库。在项目根目录创建 `.env`，填入以下配置。

```dotenv
DATABASE_URL=
SESSION_SECRET=
ADMIN_EMAIL=
ADMIN_PASSWORD=
```

`DATABASE_URL` 填写数据库连接串，`SESSION_SECRET` 使用至少 32 个字符的随机值。首次初始化时，`ADMIN_EMAIL` 用作管理员登录名，`ADMIN_PASSWORD` 至少 8 个字符。

```bash
npm ci
npm run setup
npm run dev
```

打开 [本地网站](http://localhost:3000)，用管理员账号登录，在「家庭管理」中添加家长和孩子。

## 数据与可选功能

- 仓库不含个人数据、预置词库或 OI 课表。启用高考词条前，需逐词核验英美音标和录音。
- 数学错题的 AI 识别与相似题生成需配置 `DEEPSEEK_API_URL` 和 `DEEPSEEK_API_KEY`。未配置时可手动录题。
- 请勿提交 `.env`、密钥或个人学习资料。
