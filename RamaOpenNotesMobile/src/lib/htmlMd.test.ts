import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToMarkdown, htmlToMarkdownWithImages } from "./htmlMd.ts";

test("rich HTML conversion preserves text styles and task-list state", () => {
  assert.equal(
    htmlToMarkdown('<h2>Heading</h2><p><b>bold</b>, <u>underlined</u> and <s>done</s></p><ul data-type="checkbox"><li checked>finished</li><li>next</li></ul>'),
    "## Heading\n\n**bold**, ++underlined++ and ~~done~~\n\n- [x] finished\n- [ ] next",
  );
});

test("rich editor conversion keeps a trailing space while the user is typing", () => {
  assert.equal(htmlToMarkdown("<p>hello </p>", { preserveEdgeWhitespace: true }), "hello ");
  assert.equal(htmlToMarkdown("<p>hello </p>"), "hello");
});

test("rich editor highlight spans persist as portable Markdown marks", () => {
  assert.equal(
    htmlToMarkdown('<p>Remember <span style="background-color: rgb(96, 165, 250)">this detail</span> tomorrow</p>'),
    "Remember ==this detail== tomorrow",
  );
  assert.equal(
    htmlToMarkdown('<p><mark>important</mark> and <span style="color: #2563eb">ordinary</span></p>'),
    "==important== and ordinary",
  );
});

test("legacy note HTML converts to Markdown and ignores an empty editor heading", () => {
  assert.equal(
    htmlToMarkdown("<h1></h1><p>It was a <strong>great</strong> day</p>"),
    "It was a **great** day",
  );
});

test("rich editor conversion keeps code blocks as Markdown fences", () => {
  assert.equal(
    htmlToMarkdown("<codeblock><p>const value = 1;</p><p>return value;</p></codeblock>"),
    "```\nconst value = 1;\nreturn value;\n```",
  );
});

test("rich editor conversion preserves inline image order and surrounding text", () => {
  assert.deepEqual(
    htmlToMarkdownWithImages(
      '<p>Before</p><p><img src="file:///photo.jpg"/></p><p><strong>After</strong></p>',
      ["file:///photo.jpg"],
    ),
    {
      body: "Before\n\n**After**",
      positions: [{ imageIndex: 0, offset: 8 }],
    },
  );
});
