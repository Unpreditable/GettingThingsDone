import { readCollapsed, toggleCollapsed } from "../src/core/CollapsedBuckets";

describe("readCollapsed", () => {
  it("reads back a saved list", () => {
    expect(readCollapsed(["someday", "to-review"])).toEqual(["someday", "to-review"]);
  });

  it("reads nothing saved yet as no bucket collapsed", () => {
    expect(readCollapsed(null)).toEqual([]);
  });

  it("reads anything but a list as no bucket collapsed", () => {
    expect(readCollapsed("someday")).toEqual([]);
    expect(readCollapsed({ someday: true })).toEqual([]);
  });

  it("skips entries that are not bucket IDs", () => {
    expect(readCollapsed(["someday", 3, null, "today"])).toEqual(["someday", "today"]);
  });
});

describe("toggleCollapsed", () => {
  const buckets = ["to-review", "today", "someday"];

  it("collapses an expanded bucket", () => {
    expect(toggleCollapsed([], "someday", buckets)).toEqual(["someday"]);
  });

  it("expands a collapsed bucket", () => {
    expect(toggleCollapsed(["today", "someday"], "someday", buckets)).toEqual(["today"]);
  });

  it("drops buckets that no longer exist", () => {
    expect(toggleCollapsed(["deleted", "today"], "someday", buckets)).toEqual(["today", "someday"]);
  });
});
