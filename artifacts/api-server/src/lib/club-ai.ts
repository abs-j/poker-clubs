import { eq } from "drizzle-orm";
import { clubs, db } from "@workspace/db";
import { cleanModelId } from "./ai-notes";
import { DEFAULT_AI_MODEL, siteAiConfig, type AiConfig } from "./ai-client";
import { openSecret, sealSecret } from "./secret-box";

export { DEFAULT_AI_MODEL };

/** keySet: the club saved its own key. siteKey: the site provides one, used when the club has none. */
export type ClubAiStatus = { enabled: boolean; model: string; keySet: boolean; siteKey: boolean };

async function row(clubId: number) {
  const [found] = await db.select({ model: clubs.aiModel, cipher: clubs.aiKeyCipher }).from(clubs).where(eq(clubs.id, clubId)).limit(1);
  return found;
}

/** What the settings page may show. The key itself never leaves the server. */
export async function getClubAiStatus(clubId: number): Promise<ClubAiStatus> {
  const found = await row(clubId);
  const keySet = Boolean(found?.cipher && openSecret(found.cipher));
  const site = siteAiConfig();
  return { enabled: keySet || Boolean(site), model: found?.model || site?.model || DEFAULT_AI_MODEL, keySet, siteKey: Boolean(site) };
}

/** The one key and model every AI feature uses: the club's own, else the site's, else null (AI off). */
export async function getClubAiConfig(clubId: number): Promise<AiConfig | null> {
  const found = await row(clubId);
  const apiKey = found?.cipher ? openSecret(found.cipher) : null;
  if (apiKey) return { apiKey, model: found?.model || DEFAULT_AI_MODEL, source: "club" };
  const site = siteAiConfig();
  return site ? { ...site, model: found?.model || site.model } : null;
}

export async function updateClubAi(clubId: number, input: { model?: unknown; apiKey?: unknown; clearKey?: unknown }): Promise<ClubAiStatus | { error: string }> {
  const patch: { aiModel?: string | null; aiKeyCipher?: string | null } = {};
  if (input.model !== undefined) {
    const model = cleanModelId(input.model);
    if (!model) return { error: "Enter a model id like vendor/model-name." };
    patch.aiModel = model;
  }
  if (input.clearKey === true) patch.aiKeyCipher = null;
  else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    const key = input.apiKey.trim();
    if (key.length > 300 || /\s/.test(key)) return { error: "That doesn't look like an API key." };
    try {
      patch.aiKeyCipher = sealSecret(key);
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Couldn't store the key." };
    }
  }
  if (Object.keys(patch).length > 0) await db.update(clubs).set(patch).where(eq(clubs.id, clubId));
  return getClubAiStatus(clubId);
}
