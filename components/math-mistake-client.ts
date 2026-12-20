import { maxPhotoLength } from "@/lib/math-mistake-content";
import type { MathMistakeSave } from "@/lib/math-mistake-types";
import { ZONE } from "@/lib/time";

export type MathRequest = <T>(path?: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
export class MathDuplicateError extends Error {
  constructor(message: string, readonly match: Extract<MathMistakeSave, { duplicates: unknown }>) { super(message); }
}

export async function requestMathMistake<T>(childId: string, path = "", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/math-mistakes${path}?childId=${encodeURIComponent(childId)}`, {
    method: body === undefined ? "GET" : "POST", signal, cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 409 && Array.isArray(result?.duplicates)) throw new MathDuplicateError(result.error, result);
    throw new Error(result?.error ?? "请求失败，请重试");
  }
  return result as T;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "操作没有完成，请重试";
}

export type PhotoCrop = { left: number; top: number; right: number; bottom: number };
export const fullPhoto: PhotoCrop = { left: 0, top: 0, right: 1, bottom: 1 };

export function mathPhotoUrl(file: File) {
  if (!file.type.startsWith("image/") && !/\.(heic|heif|jpg|jpeg|png|webp)$/i.test(file.name)) throw new Error("请选择一张图片");
  return URL.createObjectURL(file);
}

export function encodeMathPhoto(image: HTMLImageElement, crop = fullPhoto) {
  const left = Math.floor(crop.left * image.naturalWidth);
  const top = Math.floor(crop.top * image.naturalHeight);
  const width = Math.ceil(crop.right * image.naturalWidth) - left;
  const height = Math.ceil(crop.bottom * image.naturalHeight) - top;
  const scale = Math.min(1, 2100 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("照片处理失败");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  for (const quality of [.88, .75, .60, .45]) {
    const photo = canvas.toDataURL("image/jpeg", quality);
    if (photo.length <= maxPhotoLength) return photo;
  }
  throw new Error("照片太大，请对准单道题重拍");
}

export async function prepareMathPhoto(file: File) {
  const url = mathPhotoUrl(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error("浏览器无法打开这张照片，请拍照或选择 JPEG、PNG 图片"); });
    return encodeMathPhoto(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const shortMathDate = (value: string) => new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
}).format(new Date(value));

export const fullMathDate = (value: string) => new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short"
}).format(new Date(value));

const entryTimeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});
export const mathEntryTime = (value: string) => entryTimeFormat.format(new Date(value));

export function beijingInputDate(value = new Date().toISOString()) {
  return new Date(new Date(value).getTime() + 8 * 3600_000).toISOString().slice(0, 16);
}

export function parseBeijingInput(value: string) {
  if (!value) throw new Error("请填写北京时间");
  return new Date(`${value}:00+08:00`).toISOString();
}
