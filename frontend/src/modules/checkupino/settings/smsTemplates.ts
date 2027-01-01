import { checkupinoTransport } from "../api/transport";
import { z } from "../forms";

export const smsTemplatePath = "/api/admin/sms-templates";
export const smsPurposes = ["patient_otp"] as const;
export type SmsPurpose = (typeof smsPurposes)[number];
export const smsPatternMax = 2147483647;
const patternId = z.number().int().min(1).max(smsPatternMax).nullable();
const rowSchema = z.object({
  purpose: z.enum(smsPurposes),
  pattern_id: patternId,
  source: z.enum(["site", "legacy_environment", "unset"]),
}).strict();
const snapshotSchema = z.object({
  patterns: z.array(rowSchema).length(smsPurposes.length),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type SmsTemplateSnapshot = z.infer<typeof snapshotSchema>;
export type SmsTemplateValue = { purpose: SmsPurpose; pattern_id: number | null };

export const canManageSmsTemplates = (roles: readonly string[], hospitalSite: boolean) =>
  hospitalSite ? roles.includes("admin") && !roles.includes("root-admin") : roles.includes("root-admin");

export function parsePatternDraft(text: string): number | null | undefined {
  const normalized = text.trim().replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
  if (normalized === "") return null;
  if (!/^[1-9][0-9]{0,9}$/.test(normalized)) return undefined;
  const id = Number(normalized);
  return id <= smsPatternMax ? id : undefined;
}

export function adaptSmsTemplateSnapshot(wire: unknown, hospitalSite: boolean): SmsTemplateSnapshot {
  const snapshot = z.object({ success: z.literal(true), data: snapshotSchema }).parse(wire).data;
  const used = new Set<number>();
  for (const [index, row] of snapshot.patterns.entries()) {
    if (row.purpose !== smsPurposes[index] ||
      (row.source === "unset" && row.pattern_id !== null) ||
      (row.source === "legacy_environment" && (hospitalSite || row.purpose !== "patient_otp" || row.pattern_id === null)) ||
      (row.pattern_id !== null && used.has(row.pattern_id))) throw new Error("SMS template contract rejected.");
    if (row.pattern_id !== null) used.add(row.pattern_id);
  }
  return snapshot;
}

export async function readSmsTemplates(hospitalSite: boolean, signal: AbortSignal) {
  const response = await checkupinoTransport.request<unknown>({ path: smsTemplatePath, method: "GET", signal });
  return adaptSmsTemplateSnapshot(response.data, hospitalSite);
}

export const writeSmsTemplates = (
  hospitalSite: boolean,
  baseline: SmsTemplateSnapshot,
  patterns: readonly SmsTemplateValue[],
) => async (path: string, method: "POST" | "PUT" | "DELETE", body: unknown, signal: AbortSignal) => {
  if (path !== smsTemplatePath || method !== "PUT" ||
    JSON.stringify(body) !== JSON.stringify({ revision: baseline.revision, patterns, confirmed: true }))
    throw new Error("SMS template write scope rejected.");
  const response = await checkupinoTransport.request<unknown>({ path, method, body, signal });
  const saved = adaptSmsTemplateSnapshot(response.data, hospitalSite);
  if (saved.patterns.some((row, index) => row.source !== "site" || row.purpose !== patterns[index]?.purpose ||
    row.pattern_id !== patterns[index]?.pattern_id)) throw new Error("SMS template write receipt rejected.");
  return response;
};
