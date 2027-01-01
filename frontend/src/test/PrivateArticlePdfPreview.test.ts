import { afterEach, describe, expect, it, vi } from "vitest";
import { webcrypto, createHash } from "node:crypto";
import {
  fetchPrivatePdf,
  validPrivatePdfBinding,
} from "../pages/Administration/content/PatientDraftPreview";
const bytes = new TextEncoder().encode("%PDF-synthetic preview");
const binding = {
  articleId: "01k7g3sjhb0000000000000001",
  versionId: "01k7g3sjhb0000000000000002",
  attachment: {
    id: "01k7g3sjhb0000000000000003",
    language: "fa" as const,
    title: "Private PDF",
    size_bytes: bytes.length,
    checksum_sha256: createHash("sha256").update(bytes).digest("hex"),
  },
};
const response = (payload = bytes) =>
  new Response(payload, {
    headers: { "Content-Type": "application/pdf", "Content-Length": String(payload.length) },
  });
afterEach(() => vi.unstubAllGlobals());
describe("private staff PDF preview", () => {
  it("fetches exact working article/version/language with private read options and verifies bytes", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchPrivatePdf(binding, "fa", new AbortController().signal);
    expect(result.title).toBe(binding.attachment.title);
    expect(Array.from(result.bytes)).toEqual(Array.from(bytes));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        "/api/admin/articles/" +
          binding.articleId +
          "/pdf-uploads/" +
          binding.attachment.id +
          "/preview?version_id=" +
          binding.versionId +
          "&language=fa",
      ),
      expect.objectContaining({ credentials: "include", cache: "no-store", redirect: "error" }),
    );
  });
  it("fails closed on wrong language, malformed identifiers, or tampered bytes", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const tampered = bytes.slice();
    tampered[tampered.length - 1] ^= 1;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response(tampered));
    vi.stubGlobal("fetch", fetchMock);
    expect(validPrivatePdfBinding(binding, "en")).toBe(false);
    expect(validPrivatePdfBinding({ ...binding, articleId: "../wrong" }, "fa")).toBe(false);
    await expect(fetchPrivatePdf(binding, "en", new AbortController().signal)).rejects.toThrow(
      "Invalid private preview binding",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(fetchPrivatePdf(binding, "fa", new AbortController().signal)).rejects.toThrow(
      "checksum mismatch",
    );
  });
});
