import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeImageUrl, isSafeLinkUrl } from "./safeUrl.ts";

test("safe links accept supported web, email, and telephone destinations", () => {
  for (const value of [
    "https://example.com/path?q=one%20two",
    "http://example.org",
    "mailto:notes@example.com?subject=Hello",
    "tel:+1-202-555-0100",
    "TEL:(202)555.0100;ext=42",
  ]) assert.equal(isSafeLinkUrl(value), true, value);
});

test("unsafe schemes and malformed destinations are rejected", () => {
  for (const value of [
    "javascript:alert(1)", "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd", "content://provider/item/1", "//example.com/path",
    "https://", "https://user:password@example.com/", "https://exa mple.com/",
    "mailto:not-an-address", "tel:javascript:alert(1)",
    "https://example.com/\njavascript:alert(1)", " https://example.com",
  ]) assert.equal(isSafeLinkUrl(value), false, value);
});

test("link validation rejects non-string values and oversized URLs at runtime", () => {
  assert.equal(isSafeLinkUrl(null as unknown as string), false);
  assert.equal(isSafeLinkUrl("https://example.com/" + "a".repeat(2_100)), false);
});

test("image sources accept supported data, remote, and local URI forms", () => {
  for (const value of [
    "data:image/png;base64,iVBORw0KGgo=", "https://example.com/image.png",
    "file:///data/user/0/app/image.png", "content://media/external/images/media/1",
    "/var/mobile/Containers/Data/image.png",
  ]) assert.equal(isSafeImageUrl(value), true, value);
});

test("image sources reject executable data, unsafe schemes, and protocol-relative paths", () => {
  for (const value of [
    "data:text/html;base64,PHNjcmlwdD4=", "data:image/svg+xml;base64,PHN2Zz4=",
    "javascript:alert(1)", "//attacker.example/image.png",
    "file://attacker.example/private.png", "content://", "https://example.com/\nimage.png",
  ]) assert.equal(isSafeImageUrl(value), false, value);
});
