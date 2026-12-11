// Checks a screenshot or photo of notes sent by the browser. Reading it is done by ai-notes.ts with the
// club's AI key; the text is parsed like pasted notes and shown for checking before anything is saved.
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];
/** Base64 characters. The site shrinks pictures to a 1600px JPEG first, which is far smaller. */
export const MAX_IMAGE_CHARS = 1_800_000;

export type NotesImage = { data: string; mediaType: ImageType };

/** Checks what the browser sent and returns it cleaned, or the first thing wrong. */
export function validateNotesImage(body: unknown): { value: NotesImage } | { error: string } {
  const input = (body ?? {}) as Record<string, unknown>;
  const mediaType = (IMAGE_TYPES as readonly string[]).find((type) => type === input.mediaType) as ImageType | undefined;
  if (!mediaType) return { error: "Use a PNG, JPEG, GIF or WebP picture." };
  const data = typeof input.data === "string" ? input.data.replace(/^data:[^,]*,/, "").trim() : "";
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { error: "That picture couldn't be read. Try another one." };
  if (data.length > MAX_IMAGE_CHARS) return { error: "That picture is too large. Crop it or use a smaller screenshot." };
  return { value: { data, mediaType } };
}
