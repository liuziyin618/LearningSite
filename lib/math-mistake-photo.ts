import sharp from "sharp";
import { maxPhotoLength } from "@/lib/math-mistake-content";
import { UserError } from "@/lib/errors";

export async function normalizeMathPhoto(photo: string) {
  const match = /^data:image\/(?:jpeg|png|webp);base64,([a-z0-9+/=]+)$/i.exec(photo);
  if (photo.length > maxPhotoLength || !match) throw new UserError("请上传 JPEG、PNG 或 WebP 照片");
  try {
    const image = sharp(Buffer.from(match[1], "base64"), { limitInputPixels: 20_000_000 });
    const { format } = await image.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp") throw new Error("Unsupported input");
    return await image.rotate().resize({ width: 2100, height: 2100, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" }).jpeg({ quality: 86 }).toBuffer();
  } catch {
    throw new UserError("无法读取这张照片，请重新拍摄或选择图片");
  }
}
