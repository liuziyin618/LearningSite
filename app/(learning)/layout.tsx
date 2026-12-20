import LearningApp from "@/components/learning-app";
import { requireUser } from "@/lib/auth";
import { getSnapshot } from "@/lib/service";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default async function LearningLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <LearningApp initial={await getSnapshot(user)}>{children}</LearningApp>;
}
