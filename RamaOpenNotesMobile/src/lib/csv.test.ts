import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv.ts";

test("parses simple comma-separated values and CRLF rows", () => {
  assert.deepEqual(parseCsv("name,age\r\nAda,36\r\nLin,29"), [
    ["name", "age"],
    ["Ada", "36"],
    ["Lin", "29"],
  ]);
});

test("preserves commas and escaped quotes inside quoted fields", () => {
  assert.deepEqual(parseCsv('name,quote\r\nAda,"hello, ""world"""'), [
    ["name", "quote"],
    ["Ada", 'hello, "world"'],
  ]);
});

test("preserves newlines embedded in quoted cells", () => {
  assert.deepEqual(parseCsv('id,notes\n1,"first line\nsecond line"\n2,done'), [
    ["id", "notes"],
    ["1", "first line\nsecond line"],
    ["2", "done"],
  ]);
});

test("removes a UTF-8 BOM and preserves trailing empty cells", () => {
  assert.deepEqual(parseCsv("\uFEFFa,b,\n1,2,"), [
    ["a", "b", ""],
    ["1", "2", ""],
  ]);
});

test("does not create a phantom record after a trailing newline", () => {
  assert.deepEqual(parseCsv("a,b\n1,2\n"), [["a", "b"], ["1", "2"]]);
});

test("returns no rows for an empty document and ignores blank records", () => {
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("\r\n\n"), []);
});

test("rejects unterminated or malformed quoted fields", () => {
  assert.throws(() => parseCsv('name,notes\nAda,"not closed'), /Unterminated/);
  assert.throws(() => parseCsv('name,notes\nAda,"closed"x'), /Unexpected character/);
});
