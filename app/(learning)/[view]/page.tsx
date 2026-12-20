import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canOpenLearningView, isLearningView } from "@/lib/learning-navigation";

export default async function Page({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (view === "home" || (view !== "statistics" && !isLearningView(view))) notFound();
  const user = await requireUser();
  if (view === "statistics") {
    if (user.role === "child") notFound();
    redirect("/words");
  }
  if (!isLearningView(view) || !canOpenLearningView(view, user.role)) notFound();
  return null;
}
