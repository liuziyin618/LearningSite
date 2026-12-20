import { z } from "zod";
export const passwordSchema = z.string().min(8,"密码至少 8 位").max(72,"密码最多 72 字节").refine(s => Buffer.byteLength(s,"utf8") <= 72,"密码最多 72 字节，中文字符通常占 3 字节");
