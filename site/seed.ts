import type { PrismaClient, Prisma } from "@prisma/client";

const topics: Prisma.OiKnowledgePointCreateManyInput[] = [];

export async function seedContent(prisma: PrismaClient) {
  if (topics.length) await prisma.oiKnowledgePoint.createMany({ data: topics, skipDuplicates: true });
}
