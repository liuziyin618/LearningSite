export function booksFor(user: { wordSource: string; parentId: string | null; sourceParentId: string | null }) {
  if (user.wordSource === "ielts") return ["ielts"];
  if (user.wordSource === "grammar") return ["grammar"];
  if (user.wordSource === "parent") return user.sourceParentId ? [`parent:${user.sourceParentId}`] : ["grammar"];
  return ["grammar", ...(user.parentId ? [`parent:${user.parentId}`] : [])];
}
