// The one AI connection every AI feature uses (reading notes and photos, importing history, Club Buzz).
// A club's own OpenRouter key comes first; without one, an optional site-wide OPENROUTER_API_KEY is used.
// One daily allowance per club is shared by every feature, so cost stays bounded whatever is used.

export class AiError extends Error {}

export type AiConfig = { apiKey: string; model: string; source: "club" | "site" };

export type AiContent = string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;

export type AiRequest = {
  system: string;
  content: AiContent;
  maxTokens?: number;
  /** Ask for a JSON object back. The answer is still checked by the caller. */
  json?: boolean;
  temperature?: number;
  timeoutMs?: number;
};

/** A fast, cheap vision-capable default an admin can change. */
export const DEFAULT_AI_MODEL = "google/gemini-2.5-flash-lite";

/** The site-wide key and model, when the site owner set them. */
export function siteAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: env.AI_MODEL?.trim() || DEFAULT_AI_MODEL, source: "site" };
}

export async function aiChat(request: AiRequest, config: AiConfig, fetcher: typeof fetch = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "X-Title": "Poker Clubs" },
      body: JSON.stringify({
        model: config.model,
        max_tokens: request.maxTokens ?? 1500,
        temperature: request.temperature ?? 0,
        ...(request.json ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.content },
        ],
      }),
      signal: AbortSignal.timeout(request.timeoutMs ?? 60_000),
    });
  } catch {
    throw new AiError("The AI couldn't be reached. Try again in a moment.");
  }
  const whose = config.source === "club" ? "this club's" : "the site's";
  if (response.status === 401 || response.status === 403) throw new AiError(`OpenRouter rejected ${whose} key. An admin can update it in club settings.`);
  if (response.status === 402) throw new AiError(`The OpenRouter account behind ${whose} key is out of credit.`);
  if (response.status === 429) throw new AiError("OpenRouter is rate limiting this key. Try again in a minute.");
  if (!response.ok) throw new AiError("The AI couldn't answer right now. Try again in a moment.");
  const body = (await response.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: unknown } }> };
  const text = body.choices?.[0]?.message?.content;
  return typeof text === "string" ? text.trim() : "";
}

/** Pulls the first JSON object out of a model's answer, allowing for ```json fences or a stray sentence. */
export function parseJsonAnswer(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? text;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Calls per club per day, across every AI feature. Kept in memory: a restart resets it, which errs generous. */
export const AI_CALLS_PER_CLUB_PER_DAY = 80;
const usage = new Map<number, { day: string; count: number }>();

export function takeAiCall(clubId: number, cost = 1, limit = AI_CALLS_PER_CLUB_PER_DAY, now = new Date()): boolean {
  const day = now.toISOString().slice(0, 10);
  const entry = usage.get(clubId);
  const count = entry?.day === day ? entry.count : 0;
  if (count + cost > limit) return false;
  usage.set(clubId, { day, count: count + cost });
  return true;
}
