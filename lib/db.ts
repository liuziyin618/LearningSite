import { PrismaClient, Prisma } from "@prisma/client";
const globalDb = globalThis as unknown as { db?: PrismaClient };
export const db = globalDb.db ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalDb.db = db;
export type Tx = Prisma.TransactionClient;
export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await db.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 }); }
    catch (err) { if (err instanceof Prisma.PrismaClientKnownRequestError && i < 3 && (err.code === "P2034" || err.code === "P2002" && Array.isArray(err.meta?.target) && (err.meta?.modelName === "HomeworkTask" && err.meta.target.includes("templateKey") || err.meta?.modelName === "MathRun" && err.meta.target.includes("childId")))) continue; throw err; }
  }
}
