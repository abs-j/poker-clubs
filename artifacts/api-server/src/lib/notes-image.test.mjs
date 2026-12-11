import assert from "node:assert/strict";
import test from "node:test";
import { MAX_IMAGE_CHARS, validateNotesImage } from "./notes-image.ts";

const png = Buffer.from("not really a png").toString("base64");

test("a picture is accepted as base64 or a data URL, and anything else is refused", () => {
  assert.deepEqual(validateNotesImage({ data: png, mediaType: "image/png" }), { value: { data: png, mediaType: "image/png" } });
  assert.deepEqual(validateNotesImage({ data: `data:image/jpeg;base64,${png}`, mediaType: "image/jpeg" }), { value: { data: png, mediaType: "image/jpeg" } });
  assert.match(validateNotesImage({ data: png, mediaType: "application/pdf" }).error, /PNG, JPEG/);
  assert.match(validateNotesImage({ data: "<script>", mediaType: "image/png" }).error, /couldn't be read/);
  assert.match(validateNotesImage({ data: "A".repeat(MAX_IMAGE_CHARS + 4), mediaType: "image/png" }).error, /too large/);
  assert.match(validateNotesImage(undefined).error, /PNG, JPEG/);
});
