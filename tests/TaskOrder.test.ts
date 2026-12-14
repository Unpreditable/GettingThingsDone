import {
  replacedRecurrences,
  computeOrderKeys,
  computeLegacyOrderKeys,
  applyManualOrder,
  mapToOrderEntries,
  purgeOrderEntry,
  entryId,
  isOrderEntry,
  wasCompletionWitnessed,
  isRecurring,
} from "../src/core/TaskOrder";
import type { OrderEntry } from "../src/core/TaskOrder";
import { parseFile } from "../src/core/TaskParser";
import type { TaskRecord } from "../src/core/TaskParser";

function makeTask(overrides: Partial<TaskRecord>): TaskRecord {
  return {
    id: "1",
    filePath: "test.md",
    lineNumber: 0,
    rawLine: "- [ ] Test task",
    text: "Test task",
    isCompleted: false,
    completedAt: null,
    dueDate: null,
    priority: null,
    recurrence: null,
    scheduledDate: null,
    startDate: null,
    createdDate: null,
    cancelledDate: null,
    onCompletion: null,
    tasksId: null,
    dependsOn: [],
    blockId: null,
    tags: [],
    inlineField: null,
    indentLevel: 0,
    parentId: null,
    childIds: [],
    ...overrides,
    displayText: overrides.displayText ?? overrides.text ?? "Test task",
  };
}

describe("computeOrderKeys", () => {
  it("gives the same entry for a task whose lineNumber shifts but text/filePath stay the same", () => {
    const before = makeTask({ id: "a", lineNumber: 2, text: "Buy milk" });
    const after = makeTask({ id: "a-shifted", lineNumber: 5, text: "Buy milk" });

    expect(computeOrderKeys([before], "due-only").get("a")).toEqual(
      computeOrderKeys([after], "due-only").get("a-shifted")
    );
  });

  it("gives different keys to two tasks with identical text in the same file, by occurrence order", () => {
    const first = makeTask({ id: "a", lineNumber: 0, text: "Buy milk" });
    const second = makeTask({ id: "b", lineNumber: 3, text: "Buy milk" });

    const keys = computeOrderKeys([first, second], "due-only");

    expect(keys.get("a")!.key).not.toBe(keys.get("b")!.key);
  });

  it("gives same-text tasks in different files the SAME key but different file fields", () => {
    // The file path deliberately no longer enters the hash — that is what
    // makes a rename an in-place `file` rewrite instead of a rehash.
    const a = makeTask({ id: "a", filePath: "one.md", text: "Buy milk" });
    const b = makeTask({ id: "b", filePath: "two.md", text: "Buy milk" });

    const keys = computeOrderKeys([a, b], "due-only");

    expect(keys.get("a")!.key).toBe(keys.get("b")!.key);
    expect(keys.get("a")!.file).toBe("one.md");
    expect(keys.get("b")!.file).toBe("two.md");
    expect(entryId(keys.get("a")!)).not.toBe(entryId(keys.get("b")!));
  });

  it("counts occurrences per file, not globally", () => {
    const a = makeTask({ id: "a", filePath: "one.md", lineNumber: 0, text: "Foo" });
    const b = makeTask({ id: "b", filePath: "two.md", lineNumber: 0, text: "Foo" });
    const c = makeTask({ id: "c", filePath: "two.md", lineNumber: 1, text: "Foo" });

    const keys = computeOrderKeys([a, b, c], "due-only");

    expect(keys.get("a")!.key).toBe(keys.get("b")!.key);
    expect(keys.get("c")!.key).not.toBe(keys.get("b")!.key);
  });

  it("distinguishes same-text tasks by due date instead of falling back to line-order occurrence", () => {
    const withDate = makeTask({ id: "a", lineNumber: 0, text: "Foo", dueDate: new Date("2026-08-01") });
    const noDate = makeTask({ id: "b", lineNumber: 1, text: "Foo" });

    const savedForB = computeOrderKeys([noDate, withDate], "due-only").get("b")!;

    const withDateShifted = makeTask({ id: "a", lineNumber: 0, text: "Foo", dueDate: new Date("2026-08-01") });
    const noDateShifted = makeTask({ id: "b", lineNumber: 5, text: "Foo" });
    const keysAfter = computeOrderKeys([withDateShifted, noDateShifted], "due-only");

    expect(keysAfter.get("b")).toEqual(savedForB);
    expect(keysAfter.get("a")).not.toEqual(savedForB);
  });

  it("keeps the same entry across a tag change (bucket assignment in inline-tag mode is stored as a tag)", () => {
    const before = makeTask({ id: "a", text: "Foo", tags: ["gtd/today"] });
    const after = makeTask({ id: "a", text: "Foo", tags: ["gtd/someday"] });

    expect(computeOrderKeys([before], "due-only").get("a")).toEqual(computeOrderKeys([after], "due-only").get("a"));
  });

  it("keeps the same entry across an inline field change (bucket assignment in inline-field mode)", () => {
    const before = makeTask({ id: "a", text: "Foo", inlineField: "today" });
    const after = makeTask({ id: "a", text: "Foo", inlineField: "someday" });

    expect(computeOrderKeys([before], "due-only").get("a")).toEqual(computeOrderKeys([after], "due-only").get("a"));
  });

  it("keeps the same entry across a completion toggle (isCompleted/completedAt excluded)", () => {
    const open = makeTask({ id: "a", text: "Foo", isCompleted: false, completedAt: null });
    const done = makeTask({ id: "a", text: "Foo", isCompleted: true, completedAt: new Date("2026-07-22") });

    expect(computeOrderKeys([open], "due-only").get("a")).toEqual(computeOrderKeys([done], "due-only").get("a"));
  });
});

describe("computeLegacyOrderKeys", () => {
  it("folds the file path into the hash, so same-text tasks in different files differ", () => {
    const a = makeTask({ id: "a", filePath: "one.md", text: "Buy milk" });
    const b = makeTask({ id: "b", filePath: "two.md", text: "Buy milk" });

    const keys = computeLegacyOrderKeys([a, b]);

    expect(keys.get("a")).not.toBe(keys.get("b"));
  });

  it("returns flat strings, not entries", () => {
    const a = makeTask({ id: "a", text: "Buy milk" });
    expect(typeof computeLegacyOrderKeys([a]).get("a")).toBe("string");
  });

  it("uses the same occurrence counting as computeOrderKeys", () => {
    const first = makeTask({ id: "a", lineNumber: 0, text: "Foo" });
    const second = makeTask({ id: "b", lineNumber: 1, text: "Foo" });

    const legacy = computeLegacyOrderKeys([first, second]);
    const current = computeOrderKeys([first, second], "due-only");

    expect(legacy.get("a")!.endsWith(":0")).toBe(true);
    expect(legacy.get("b")!.endsWith(":1")).toBe(true);
    expect(current.get("a")!.key.endsWith(":0")).toBe(true);
    expect(current.get("b")!.key.endsWith(":1")).toBe(true);
  });
});

describe("entryId / sameEntry / isOrderEntry", () => {
  it("builds an id from file and key", () => {
    expect(entryId({ file: "notes/a.md", key: "123:0" })).toBe("notes/a.md::123:0");
  });

  it("accepts a structured entry and rejects a legacy flat string", () => {
    expect(isOrderEntry({ file: "a.md", key: "1:0" })).toBe(true);
    expect(isOrderEntry("123456:0")).toBe(false);
    expect(isOrderEntry(null)).toBe(false);
    expect(isOrderEntry({ file: "a.md" })).toBe(false);
  });
});

describe("applyManualOrder", () => {
  it("reorders tasks to match savedOrder", () => {
    const a = makeTask({ id: "a", text: "A" });
    const b = makeTask({ id: "b", text: "B" });
    const c = makeTask({ id: "c", text: "C" });
    const entries = computeOrderKeys([a, b, c], "due-only");
    const savedOrder = [entries.get("c")!, entries.get("a")!, entries.get("b")!];

    const result = applyManualOrder([a, b, c], entries, savedOrder, "due-only");

    expect(result.map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("appends tasks with no saved entry at the end, in original order", () => {
    const a = makeTask({ id: "a", text: "A" });
    const b = makeTask({ id: "b", text: "B" });
    const c = makeTask({ id: "c", text: "C" });
    const entries = computeOrderKeys([a, b, c], "due-only");

    const result = applyManualOrder([a, b, c], entries, [entries.get("b")!], "due-only");

    expect(result.map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("ignores stale entries that no longer match any task", () => {
    const a = makeTask({ id: "a", text: "A" });
    const entries = computeOrderKeys([a], "due-only");
    const savedOrder = [{ file: "gone.md", key: "stale:0" }, entries.get("a")!];

    expect(applyManualOrder([a], entries, savedOrder, "due-only").map((t) => t.id)).toEqual(["a"]);
  });

  it("does not match an entry whose key is right but whose file is wrong", () => {
    const a = makeTask({ id: "a", filePath: "one.md", text: "A" });
    const entries = computeOrderKeys([a], "due-only");
    const wrongFile = { file: "two.md", key: entries.get("a")!.key };

    expect(applyManualOrder([a], entries, [wrongFile], "due-only").map((t) => t.id)).toEqual(["a"]);
  });

  it("skips legacy flat-string entries without throwing (pre-migration data.json)", () => {
    const a = makeTask({ id: "a", text: "A" });
    const b = makeTask({ id: "b", text: "B" });
    const entries = computeOrderKeys([a, b], "due-only");
    const legacy = "1234:0" as unknown as OrderEntry;

    const result = applyManualOrder([a, b], entries, [legacy, entries.get("b")!], "due-only");

    expect(result.map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("mapToOrderEntries", () => {
  it("resolves task ids to their entries", () => {
    const a = makeTask({ id: "a", text: "A" });
    const b = makeTask({ id: "b", text: "B" });
    const entries = computeOrderKeys([a, b], "due-only");

    expect(mapToOrderEntries(["b", "a"], entries)).toEqual([entries.get("b"), entries.get("a")]);
  });

  it("drops ids that don't resolve to an entry", () => {
    const a = makeTask({ id: "a", text: "A" });
    const entries = computeOrderKeys([a], "due-only");

    expect(mapToOrderEntries(["a", "unknown-id"], entries)).toEqual([entries.get("a")]);
  });
});

describe("purgeOrderEntry", () => {
  const entryA = { file: "a.md", key: "kA:0" };
  const entryB = { file: "a.md", key: "kB:0" };
  const entryC = { file: "b.md", key: "kA:0" };

  it("removes an entry from every bucket that has it", () => {
    const taskOrder = {
      today: [entryA, entryB],
      "this-week": [entryC, entryA],
      someday: [entryB],
    };

    const { taskOrder: result, changed } = purgeOrderEntry(taskOrder, entryA);

    expect(changed).toBe(true);
    expect(result).toEqual({
      today: [entryB],
      "this-week": [entryC],
      someday: [entryB],
    });
  });

  it("does not remove a same-key entry that belongs to a different file", () => {
    const { taskOrder: result } = purgeOrderEntry({ today: [entryC] }, entryA);
    expect(result.today).toEqual([entryC]);
  });

  it("reports changed: false and leaves buckets untouched when the entry isn't found anywhere", () => {
    const taskOrder = { today: [entryA, entryB] };

    const { taskOrder: result, changed } = purgeOrderEntry(taskOrder, { file: "z.md", key: "kZ:0" });

    expect(changed).toBe(false);
    expect(result).toEqual({ today: [entryA, entryB] });
  });

  it("does not mutate the input record", () => {
    const taskOrder = { today: [entryA, entryB] };
    purgeOrderEntry(taskOrder, entryA);
    expect(taskOrder).toEqual({ today: [entryA, entryB] });
  });
});

describe("wasCompletionWitnessed", () => {
  const entry = { file: "a.md", key: "k:0" };
  const MIDNIGHT = new Date("2026-08-02T00:00:00").getTime();

  it("is true for a record from today", () => {
    expect(wasCompletionWitnessed(entry, { "a.md::k:0": MIDNIGHT + 1000 }, MIDNIGHT)).toBe(true);
  });

  it("is false with no record — a reload drops them all, so nothing completed shows", () => {
    expect(wasCompletionWitnessed(entry, {}, MIDNIGHT)).toBe(false);
  });

  it("is false for a record from before midnight (session left running overnight)", () => {
    expect(wasCompletionWitnessed(entry, { "a.md::k:0": MIDNIGHT - 1000 }, MIDNIGHT)).toBe(false);
  });

  it("is false when the task has no entry to look up", () => {
    expect(wasCompletionWitnessed(undefined, { "a.md::k:0": MIDNIGHT + 1 }, MIDNIGHT)).toBe(false);
  });

  it("ignores the ✅ date entirely — it records the day, not the session", () => {
    // Same entry, same map: the presence of a completedAt on the task cannot
    // change the answer, because the task isn't even consulted.
    expect(wasCompletionWitnessed(entry, {}, MIDNIGHT)).toBe(false);
  });
});

describe("disambiguator back-compatibility", () => {
  it("hashes a task with no Tasks fields to its pre-change key", () => {
    // Captured from the pre-change implementation: hash("Buy milk|") + ":0".
    // This literal is the whole guarantee that existing users keep their saved
    // manual order — if it changes, every stored order entry is orphaned.
    const tasks = parseFile("notes.md", "- [ ] Buy milk");
    const keys = computeOrderKeys(tasks, "due-only");
    expect(keys.get(tasks[0].id)).toEqual({ file: "notes.md", key: "4046230919:0" });
  });

  it("distinguishes two identical-text tasks by priority", () => {
    const tasks = parseFile("notes.md", "- [ ] Call Bob 🔺\n- [ ] Call Bob ⏫");
    const keys = computeOrderKeys(tasks, "due-only");
    const a = keys.get(tasks[0].id)!;
    const b = keys.get(tasks[1].id)!;
    expect(a.key).not.toBe(b.key);
    // Both are the FIRST occurrence of their own disambiguator. Were priority
    // absent from the hash they would share one, and be :0 and :1 instead —
    // which is why this assertion, not the inequality above, is what pins it.
    expect(a.key).toMatch(/:0$/);
    expect(b.key).toMatch(/:0$/);
  });

  it("distinguishes two identical-text tasks by recurrence", () => {
    const tasks = parseFile("notes.md", "- [ ] Review 🔁 every week\n- [ ] Review 🔁 every month");
    const keys = computeOrderKeys(tasks, "due-only");
    const a = keys.get(tasks[0].id)!;
    const b = keys.get(tasks[1].id)!;
    expect(a.key).not.toBe(b.key);
    expect(a.key).toMatch(/:0$/);
    expect(b.key).toMatch(/:0$/);
  });

  it("gives a recurring task the same order key regardless of its bucket tag", () => {
    // moveTaskToBucket rewrites exactly this tag. If it can reach the
    // recurrence value, every cross-bucket move orphans the saved order.
    const a = parseFile("n.md", "- [ ] Water plants 🔁 every week #gtd/today");
    const b = parseFile("n.md", "- [ ] Water plants 🔁 every week #gtd/week");
    expect(computeOrderKeys(a, "due-only").get(a[0].id)!.key)
      .toBe(computeOrderKeys(b, "due-only").get(b[0].id)!.key);
  });

  it("gives a recurring task the same order key regardless of its inline field", () => {
    // The inline-field storage mode writes [horizon:: <bucket>] in the same
    // end-of-line position, so it reaches the recurrence value the same way.
    const a = parseFile("n.md", "- [ ] Water plants 🔁 every week [horizon:: today]");
    const b = parseFile("n.md", "- [ ] Water plants 🔁 every week [horizon:: week]");
    expect(computeOrderKeys(a, "due-only").get(a[0].id)!.key)
      .toBe(computeOrderKeys(b, "due-only").get(b[0].id)!.key);
  });

  it("does not confuse a priority value with a recurrence rule of the same text", () => {
    const tasks = parseFile("notes.md", "- [ ] T 🔁 high\n- [ ] T ⏫");
    const keys = computeOrderKeys(tasks, "due-only");
    const a = keys.get(tasks[0].id)!;
    const b = keys.get(tasks[1].id)!;
    expect(a.key).not.toBe(b.key);
    expect(a.key).toMatch(/:0$/);
    expect(b.key).toMatch(/:0$/);
  });

  it("still falls back to occurrence index for genuinely identical tasks", () => {
    const tasks = parseFile("notes.md", "- [ ] Same 🔺\n- [ ] Same 🔺");
    const keys = computeOrderKeys(tasks, "due-only");
    expect(keys.get(tasks[0].id)!.key).toMatch(/:0$/);
    expect(keys.get(tasks[1].id)!.key).toMatch(/:1$/);
  });
});

describe("isRecurring", () => {
  it("detects a Tasks recurrence rule on the line", () => {
    expect(
      isRecurring(
        makeTask({
          rawLine: "- [x] Water plants 🔁 every week ✅ 2026-08-02",
          recurrence: "every week",
        })
      )
    ).toBe(true);
  });

  it("is false for an ordinary task", () => {
    expect(isRecurring(makeTask({ rawLine: "- [x] Water plants ✅ 2026-08-02" }))).toBe(false);
  });

  it("is true when the task has a recurrence rule", () => {
    const task = parseFile("test.md", "- [ ] Weekly review 🔁 every week")[0];
    expect(isRecurring(task)).toBe(true);
  });

  it("is false when a bare 🔁 has no rule after it", () => {
    // The scanner rejects an empty free-text value, so this is not a
    // recurrence — where the old rawLine.includes("🔁") test said it was.
    const task = parseFile("test.md", "- [ ] Explain the 🔁")[0];
    expect(isRecurring(task)).toBe(false);
  });
});

describe("replacedRecurrences", () => {
  it("names a completed recurrence whose next occurrence is open in the same file", () => {
    const tasks = parseFile(
      "a.md",
      "- [ ] Water 🔁 every week 📅 2026-08-09\n- [x] Water 🔁 every week 📅 2026-08-02 ✅ 2026-08-02\n"
    );
    expect([...replacedRecurrences(tasks)]).toEqual([tasks[1].id]);
  });

  it("leaves out a completed recurrence nothing replaced, or one replaced only in another file", () => {
    const here = parseFile("a.md", "- [x] Water [repeat:: every week] ✅ 2026-08-02\n");
    const there = parseFile("b.md", "- [ ] Water [repeat:: every week]\n");
    expect(replacedRecurrences([...here, ...there]).size).toBe(0);
  });

  it("leaves out a completed task without a recurrence, even beside an open twin", () => {
    const tasks = parseFile("a.md", "- [ ] Water\n- [x] Water ✅ 2026-08-02\n");
    expect(replacedRecurrences(tasks).size).toBe(0);
  });
});
