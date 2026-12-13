import { describe, it, expect } from "vitest";
import { extractJson } from "../../../src/utils/json.js";

describe("extractJson", () => {
  it("returns a top-level array wrapped in prose whole, not its first object", () => {
    const text = 'Here are the items: [{"id": 1}, {"id": 2}] Let me know if you need more.';
    expect(JSON.parse(extractJson(text))).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("returns an array of scalars wrapped in prose", () => {
    expect(JSON.parse(extractJson('The tags are: ["a", "b"].'))).toEqual(["a", "b"]);
  });

  it("keeps an object that holds an array", () => {
    const text = 'Result: {"tags": ["a", "b"]} done';
    expect(JSON.parse(extractJson(text))).toEqual({ tags: ["a", "b"] });
  });

  it("prefers the object when a bracketed note comes before it", () => {
    const text = 'See note [1]. Data: {"ok": true}';
    expect(JSON.parse(extractJson(text))).toEqual({ ok: true });
  });

  it("still reads fenced JSON and bare JSON", () => {
    expect(JSON.parse(extractJson('```json\n{"a": 1}\n```'))).toEqual({ a: 1 });
    expect(JSON.parse(extractJson("[1, 2]"))).toEqual([1, 2]);
  });
});
