import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { DEFAULT_RULES } from "../lib/rules";
import { passwordSchema } from "../lib/password";
import { seedContent } from "@site/seed";

export async function seed(prisma = new PrismaClient()) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("请配置至少 32 位的 SESSION_SECRET");
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  if (!admin) {
    const username = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD;
    if (!username || !password || password.length < 8) throw new Error("首次启动必须配置 ADMIN_EMAIL 与至少 8 位的 ADMIN_PASSWORD");
    passwordSchema.parse(password);
    const passwordHash = await hash(password, 12);
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7142901)`;
      if (!await tx.user.findFirst({ where: { role: "admin" } })) await tx.user.create({ data: { username, passwordHash, name: process.env.ADMIN_NAME || "管理员", role: "admin" } });
    });
  }
  for (const rule of DEFAULT_RULES) await prisma.rule.upsert({ where: { code: rule.code }, update: {}, create: { ...rule, inputKind: ["math_preview", "toilet_saved", "coding_spend"].includes(rule.code) ? "minutes" : "special" } });
  await seedContent(prisma);
}
if (process.argv[1]?.endsWith("seed.ts")) { const prisma = new PrismaClient(); seed(prisma).then(() => console.log("家庭学习站初始化完成")).catch(e => { console.error(e.message); process.exitCode=1; }).finally(() => prisma.$disconnect()); }
