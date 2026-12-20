export class NotesError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export function ownerHeaders() {
  return { "x-oi-child": document.querySelector<HTMLElement>("[data-oi-child]")?.dataset.oiChild ?? "" };
}
export async function notesApi<T>(path = "", body?: unknown): Promise<T> {
  const response = await fetch(
    "/api/oi-notes" + path,
    body === undefined
      ? { cache: "no-store", headers: ownerHeaders() }
      : {
          method: "POST",
          headers: { ...ownerHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json();
  if (!response.ok) throw new NotesError(result.error || "暂时无法完成操作", response.status);
  return result;
}
export function noteAct<T = any>(action: string, data: unknown) {
  return notesApi<T>("", { action, data });
}
