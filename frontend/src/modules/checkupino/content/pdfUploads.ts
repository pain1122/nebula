import { z } from "../forms";
import { checkupinoTransport } from "../api/transport";
import type { ArticleLanguage } from "./audience";

export const pdfUploadSchema = z
  .object({
    id: z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/),
    language: z.enum(["en", "fa", "ar"]),
    title: z.string().min(1).max(200),
    size_bytes: z
      .number()
      .int()
      .min(5)
      .max(50 * 1024 * 1024),
    checksum_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export async function stageArticlePdf(file: File, language: ArticleLanguage, signal: AbortSignal) {
  const form = new FormData();
  form.set("file", file);
  form.set("language", language);
  const response = await checkupinoTransport.request({
    path: "/api/admin/article-pdf-uploads",
    method: "POST",
    body: form,
    signal,
  });
  const result = z
    .object({ success: z.literal(true), data: pdfUploadSchema })
    .parse(response.data).data;
  if (result.language !== language || result.size_bytes !== file.size)
    throw new Error("PDF attachment result did not match.");
  return result;
}
