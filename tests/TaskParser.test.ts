import { parseFile, buildTaskHierarchy, getTagValue, setTagValue, getInlineFieldValue, setInlineFieldValue, setSimpleTag, stripWikilinks, parseWikilinks, taskTextColumn, hideFilterText, shownText, setTaskDate, clearTaskDate } from "../src/core/TaskParser";
import type { TextDisplay } from "../src/core/TaskParser";

describe("parseFile", () => {
  it("parses simple unchecked tasks", () => {
    const content = "- [ ] Buy milk\n- [ ] Write report";
    const tasks = parseFile("test.md", content);
    expect(tasks).toHaveLength(2);
    expect(tasks[0].text).toBe("Buy milk");
    expect(tasks[0].isCompleted).toBe(false);
    expect(tasks[0].lineNumber).toBe(0);
  });

  it("parses a note with Windows line endings, leaving no \r on a line", () => {
    const tasks = parseFile("test.md", "- [ ] Buy milk #gtd/today\r\n- [x] Write report\r\n");
    expect(tasks.map((t) => t.text)).toEqual(["Buy milk", "Write report"]);
    expect(tasks.map((t) => t.rawLine)).toEqual(["- [ ] Buy milk #gtd/today", "- [x] Write report"]);
    expect(tasks[1].lineNumber).toBe(1);
  });

  it("parses completed tasks", () => {
    const content = "- [x] Done task\n- [X] Also done";
    const tasks = parseFile("test.md", content);
    expect(tasks).toHaveLength(2);
    expect(tasks[0].isCompleted).toBe(true);
    expect(tasks[1].isCompleted).toBe(true);
  });

  it("parses in-progress, forwarded and scheduled tasks as open", () => {
    const content = "- [/] Started\n- [>] Forwarded\n- [<] Scheduled";
    const tasks = parseFile("test.md", content);
    expect(tasks).toHaveLength(3);
    expect(tasks.every((t) => !t.isCompleted)).toBe(true);
  });

  it("parses cancelled tasks as completed", () => {
    const tasks = parseFile("test.md", "- [-] Dropped");
    expect(tasks).toHaveLength(1);
    expect(tasks[0].isCompleted).toBe(true);
  });

  it("ignores checkbox symbols it doesn't know", () => {
    expect(parseFile("test.md", "- [l] Location\n- [?] Question")).toHaveLength(0);
  });

  it("ignores non-task lines", () => {
    const content = "# Header\nSome paragraph\n- [ ] Real task\n- Not a task";
    const tasks = parseFile("test.md", content);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe("Real task");
  });

  it("extracts due date", () => {
    const content = "- [ ] Task with date 📅 2026-02-18";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].dueDate).not.toBeNull();
    expect(tasks[0].dueDate!.getFullYear()).toBe(2026);
    expect(tasks[0].dueDate!.getMonth()).toBe(1); // 0-indexed
    expect(tasks[0].dueDate!.getDate()).toBe(18);
  });

  it("strips metadata from text", () => {
    const content = "- [ ] Buy milk 📅 2026-02-18 #gtd/today [horizon:: today]";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].text).toBe("Buy milk");
  });

  it("strips a trailing block reference marker from text", () => {
    const content = "- [ ] Buy milk #gtd/today ^abc123";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].text).toBe("Buy milk");
  });

  it("extracts tags", () => {
    const content = "- [ ] Task #someday #project/alpha";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].tags).toContain("someday");
    expect(tasks[0].tags).toContain("project/alpha");
  });

  it("extracts inline field", () => {
    const content = "- [ ] Task [horizon:: next-week]";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].inlineField).toBe("next-week");
  });

  it("handles numbered lists", () => {
    const content = "1. [ ] Numbered task";
    const tasks = parseFile("test.md", content);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe("Numbered task");
  });

  it("preserves rawLine exactly", () => {
    const line = "  - [ ] Indented task 📅 2026-03-01";
    const tasks = parseFile("test.md", line);
    expect(tasks[0].rawLine).toBe(line);
  });
});

describe("getTagValue / setTagValue", () => {
  it("reads a gtd tag", () => {
    expect(getTagValue("- [ ] Task #gtd/today", "gtd")).toBe("today");
    expect(getTagValue("- [ ] Task #gtd/next-week", "gtd")).toBe("next-week");
    expect(getTagValue("- [ ] Task without tag", "gtd")).toBeNull();
  });

  it("sets a gtd tag on a line without one", () => {
    const result = setTagValue("- [ ] Task", "gtd", "today");
    expect(result).toContain("#gtd/today");
  });

  it("replaces an existing gtd tag", () => {
    const result = setTagValue("- [ ] Task #gtd/today", "gtd", "next-week");
    expect(result).not.toContain("#gtd/today");
    expect(result).toContain("#gtd/next-week");
  });

  it("removes a gtd tag when value is null", () => {
    const result = setTagValue("- [ ] Task #gtd/today", "gtd", null);
    expect(result).not.toContain("#gtd");
  });

  it("inserts a new tag before a trailing block reference marker", () => {
    const result = setTagValue("- [ ] Task ^abc123", "gtd", "today");
    expect(result).toBe("- [ ] Task #gtd/today ^abc123");
  });

  it("keeps the block reference marker at the end when replacing an existing tag", () => {
    const result = setTagValue("- [ ] Task #gtd/today ^abc123", "gtd", "next-week");
    expect(result).toBe("- [ ] Task #gtd/next-week ^abc123");
  });

  it("preserves the block reference marker when removing a tag", () => {
    const result = setTagValue("- [ ] Task #gtd/today ^abc123", "gtd", null);
    expect(result).toBe("- [ ] Task ^abc123");
  });
});

describe("getInlineFieldValue / setInlineFieldValue", () => {
  it("reads an inline field", () => {
    expect(getInlineFieldValue("- [ ] Task [horizon:: today]", "horizon")).toBe("today");
    expect(getInlineFieldValue("- [ ] Task", "horizon")).toBeNull();
  });

  it("sets an inline field on a line without one", () => {
    const result = setInlineFieldValue("- [ ] Task", "horizon", "next-week");
    expect(result).toContain("[horizon:: next-week]");
  });

  it("replaces an existing inline field", () => {
    const result = setInlineFieldValue("- [ ] Task [horizon:: today]", "horizon", "someday");
    expect(result).not.toContain("today");
    expect(result).toContain("[horizon:: someday]");
  });

  it("removes an inline field when value is null", () => {
    const result = setInlineFieldValue("- [ ] Task [horizon:: today]", "horizon", null);
    expect(result).not.toContain("[horizon::");
  });

  it("inserts a new field before a trailing block reference marker", () => {
    const result = setInlineFieldValue("- [ ] Task ^abc123", "horizon", "today");
    expect(result).toBe("- [ ] Task [horizon:: today] ^abc123");
  });

  // Tasks reads its fields from the end of the line, and stops at a field of ours.
  it("writes the field before Tasks' emoji fields", () => {
    expect(setInlineFieldValue("- [ ] Pay rent 📅 2027-06-01 ⏫", "gtd", "today"))
      .toBe("- [ ] Pay rent [gtd:: today] 📅 2027-06-01 ⏫");
  });

  it("writes the field before Tasks' Dataview fields", () => {
    expect(setInlineFieldValue("- [ ] Pay rent  [due:: 2027-06-01]  [priority:: high]", "gtd", "today"))
      .toBe("- [ ] Pay rent [gtd:: today] [due:: 2027-06-01]  [priority:: high]");
  });

  it("moves a field that stands after Tasks' fields to before them", () => {
    expect(setInlineFieldValue("- [ ] Pay rent 📅 2027-06-01 [gtd:: today]", "gtd", "someday"))
      .toBe("- [ ] Pay rent [gtd:: someday] 📅 2027-06-01");
  });

  it("leaves tags and a block reference after Tasks' fields where they are", () => {
    expect(setInlineFieldValue("- [ ] Pay rent #home 📅 2027-06-01 #bills ^abc123", "gtd", "today"))
      .toBe("- [ ] Pay rent #home [gtd:: today] 📅 2027-06-01 #bills ^abc123");
  });

  it("removes a field that stands before Tasks' fields", () => {
    expect(setInlineFieldValue("- [ ] Pay rent [gtd:: today] 📅 2027-06-01", "gtd", null))
      .toBe("- [ ] Pay rent 📅 2027-06-01");
  });
});

describe("indentLevel and buildTaskHierarchy", () => {
  it("assigns indentLevel 0 to top-level tasks", () => {
    const tasks = parseFile("test.md", "- [ ] Top level\n- [ ] Another top");
    expect(tasks[0].indentLevel).toBe(0);
    expect(tasks[1].indentLevel).toBe(0);
  });

  it("assigns indentLevel 1 to tasks indented with 2 spaces", () => {
    const tasks = parseFile("test.md", "- [ ] Parent\n  - [ ] Child");
    expect(tasks[0].indentLevel).toBe(0);
    expect(tasks[1].indentLevel).toBe(1);
  });

  it("assigns indentLevel 1 to tasks indented with a tab", () => {
    const tasks = parseFile("test.md", "- [ ] Parent\n\t- [ ] Child");
    expect(tasks[1].indentLevel).toBe(1);
  });

  it("assigns indentLevel 2 to grandchild tasks", () => {
    const tasks = parseFile("test.md", "- [ ] Root\n  - [ ] Child\n    - [ ] Grandchild");
    expect(tasks[0].indentLevel).toBe(0);
    expect(tasks[1].indentLevel).toBe(1);
    expect(tasks[2].indentLevel).toBe(2);
  });

  it("links parent and child IDs for a single parent-child pair", () => {
    const tasks = parseFile("test.md", "- [ ] Parent\n  - [ ] Child");
    expect(tasks[0].parentId).toBeNull();
    expect(tasks[0].childIds).toContain(tasks[1].id);
    expect(tasks[1].parentId).toBe(tasks[0].id);
    expect(tasks[1].childIds).toHaveLength(0);
  });

  it("links grandchild through the chain", () => {
    const tasks = parseFile("test.md", "- [ ] Root\n  - [ ] Child\n    - [ ] Grandchild");
    expect(tasks[1].parentId).toBe(tasks[0].id);
    expect(tasks[2].parentId).toBe(tasks[1].id);
    expect(tasks[0].childIds).toContain(tasks[1].id);
    expect(tasks[1].childIds).toContain(tasks[2].id);
  });

  it("handles multiple top-level tasks each with their own child", () => {
    const content = "- [ ] Parent A\n  - [ ] Child A\n- [ ] Parent B\n  - [ ] Child B";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].childIds).toContain(tasks[1].id);
    expect(tasks[1].parentId).toBe(tasks[0].id);
    expect(tasks[2].childIds).toContain(tasks[3].id);
    expect(tasks[3].parentId).toBe(tasks[2].id);
    expect(tasks[0].parentId).toBeNull();
    expect(tasks[2].parentId).toBeNull();
  });

  it("top-level tasks have no parentId even after a subtask block", () => {
    const content = "- [ ] Parent\n  - [ ] Child\n- [ ] Sibling";
    const tasks = parseFile("test.md", content);
    // 'Sibling' is at depth 0, not a child of Parent
    expect(tasks[2].parentId).toBeNull();
    expect(tasks[0].childIds).not.toContain(tasks[2].id);
  });

  it("task indented under a plain bullet point gets no parentId", () => {
    // Task A is at level 0, then a plain bullet at level 0, then Task B indented under that bullet.
    // Task B must NOT inherit Task A as parent.
    const content = "- [ ] Task A\n- bullet\n  - [ ] Task B";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].text).toBe("Task A");
    expect(tasks[1].text).toBe("Task B");
    expect(tasks[1].parentId).toBeNull();
    expect(tasks[0].childIds).toHaveLength(0);
  });

  it("task-under-task still works when both are under a bullet", () => {
    // Both tasks are under a bullet, but Task B is nested under Task A.
    const content = "- bullet\n  - [ ] Task A\n    - [ ] Task B";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].text).toBe("Task A");
    expect(tasks[1].text).toBe("Task B");
    expect(tasks[0].parentId).toBeNull();
    expect(tasks[1].parentId).toBe(tasks[0].id);
  });

  it("task nested under a bullet that is itself under a task inherits that task as parent", () => {
    // task → bullet (child of task) → sub-task: bullet is transparent, sub-task inherits task
    const content = "- [ ] Parent\n  - bullet\n    - [ ] Child";
    const tasks = parseFile("test.md", content);
    expect(tasks[0].text).toBe("Parent");
    expect(tasks[1].text).toBe("Child");
    expect(tasks[1].parentId).toBe(tasks[0].id);
    expect(tasks[0].childIds).toContain(tasks[1].id);
  });

  it("sibling bullet still severs unrelated task parenthood", () => {
    // task → sibling bullet (same level) → indented task: sibling bullet pops task, no parent
    const content = "- [ ] Unrelated\n- bullet\n  - [ ] Task B";
    const tasks = parseFile("test.md", content);
    expect(tasks[1].parentId).toBeNull();
    expect(tasks[0].childIds).toHaveLength(0);
  });

  it("buildTaskHierarchy works across multiple files", () => {
    const t1 = {
      id: "a1", filePath: "a.md", lineNumber: 0, indentLevel: 0,
      rawLine: "- [ ] A root", text: "A root", displayText: "A root", isCompleted: false,
      completedAt: null, dueDate: null,
      priority: null, recurrence: null, scheduledDate: null, startDate: null,
      createdDate: null, cancelledDate: null, onCompletion: null, tasksId: null, dependsOn: [], blockId: null,
      tags: [], inlineField: null,
      parentId: null, childIds: [],
    };
    const t2 = {
      id: "a2", filePath: "a.md", lineNumber: 1, indentLevel: 1,
      rawLine: "  - [ ] A child", text: "A child", displayText: "A child", isCompleted: false,
      completedAt: null, dueDate: null,
      priority: null, recurrence: null, scheduledDate: null, startDate: null,
      createdDate: null, cancelledDate: null, onCompletion: null, tasksId: null, dependsOn: [], blockId: null,
      tags: [], inlineField: null,
      parentId: null, childIds: [],
    };
    const t3 = {
      id: "b1", filePath: "b.md", lineNumber: 0, indentLevel: 0,
      rawLine: "- [ ] B root", text: "B root", displayText: "B root", isCompleted: false,
      completedAt: null, dueDate: null,
      priority: null, recurrence: null, scheduledDate: null, startDate: null,
      createdDate: null, cancelledDate: null, onCompletion: null, tasksId: null, dependsOn: [], blockId: null,
      tags: [], inlineField: null,
      parentId: null, childIds: [],
    };
    buildTaskHierarchy([t1, t2, t3]);
    expect(t2.parentId).toBe("a1");
    expect(t1.childIds).toContain("a2");
    expect(t3.parentId).toBeNull();
  });
});

describe("setSimpleTag", () => {
  it("adds a tag", () => {
    const result = setSimpleTag("- [ ] Task", "someday", true);
    expect(result).toContain("#someday");
  });

  it("removes a tag", () => {
    const result = setSimpleTag("- [ ] Task #someday", "someday", false);
    expect(result).not.toContain("#someday");
  });

  it("does not duplicate an existing tag", () => {
    const result = setSimpleTag("- [ ] Task #someday", "someday", true);
    const count = (result.match(/#someday/g) ?? []).length;
    expect(count).toBe(1);
  });

  it("inserts a new tag before a trailing block reference marker", () => {
    const result = setSimpleTag("- [ ] Task ^abc123", "someday", true);
    expect(result).toBe("- [ ] Task #someday ^abc123");
  });
});

describe("stripWikilinks", () => {
  it("strips plain wikilinks", () => {
    expect(stripWikilinks("Buy [[hardware-store]] supplies")).toBe("Buy hardware-store supplies");
  });
  it("strips aliased wikilinks", () => {
    expect(stripWikilinks("See [[long page|short]]")).toBe("See short");
  });
});

describe("parseWikilinks", () => {
  it("returns single text segment for plain text", () => {
    expect(parseWikilinks("Buy milk")).toEqual([{ type: "text", content: "Buy milk" }]);
  });
  it("parses plain wikilink into wikilink segment", () => {
    expect(parseWikilinks("Buy [[hardware-store]] supplies")).toEqual([
      { type: "text", content: "Buy " },
      { type: "wikilink", content: "hardware-store", target: "hardware-store", external: false },
      { type: "text", content: " supplies" },
    ]);
  });
  it("uses alias for aliased wikilinks", () => {
    expect(parseWikilinks("See [[long page|short]] here")).toEqual([
      { type: "text", content: "See " },
      { type: "wikilink", content: "short", target: "long page", external: false },
      { type: "text", content: " here" },
    ]);
  });
  it("returns empty array for empty string", () => {
    expect(parseWikilinks("")).toEqual([]);
  });
  it("parses a tag into a tag segment", () => {
    expect(parseWikilinks("Check #Workflow/review today")).toEqual([
      { type: "text", content: "Check " },
      { type: "tag", content: "#Workflow/review" },
      { type: "text", content: " today" },
    ]);
  });
  it("takes a tag in any alphabet whole", () => {
    for (const tag of ["#café", "#Büro/oben", "#работа", "#日本", "#2026-plan"]) {
      expect(parseWikilinks(`Go ${tag}, now`)).toEqual([
        { type: "text", content: "Go " },
        { type: "tag", content: tag },
        { type: "text", content: ", now" },
      ]);
    }
  });
  it("leaves a number-only #12 and a # inside a word as text", () => {
    expect(parseWikilinks("Fix #12, then C#sharp")).toEqual([{ type: "text", content: "Fix #12, then C#sharp" }]);
  });
  it("leaves a # inside a link to the link", () => {
    expect(parseWikilinks("[[Note#Heading]]").map((s) => s.type)).toEqual(["wikilink"]);
    expect(parseWikilinks("https://example.com/#frag").map((s) => s.type)).toEqual(["url"]);
  });
});

describe("parseWikilinks link targets", () => {
  it("keeps the heading in a wikilink's target", () => {
    expect(parseWikilinks("[[Plan#Risks]]")).toEqual([
      { type: "wikilink", content: "Plan#Risks", target: "Plan#Risks", external: false },
    ]);
  });
  it("keeps the URL of a markdown link", () => {
    expect(parseWikilinks("Read [the docs](https://example.com/guide)")).toEqual([
      { type: "text", content: "Read " },
      { type: "mdlink", content: "the docs", target: "https://example.com/guide", external: true },
    ]);
  });
  it("gives each of several links its own target", () => {
    expect(parseWikilinks("[one](https://a.example) then [two](https://b.example) and [[Three]]")).toEqual([
      { type: "mdlink", content: "one", target: "https://a.example", external: true },
      { type: "text", content: " then " },
      { type: "mdlink", content: "two", target: "https://b.example", external: true },
      { type: "text", content: " and " },
      { type: "wikilink", content: "Three", target: "Three", external: false },
    ]);
  });
  it("treats a markdown link without a scheme as a note path", () => {
    expect(parseWikilinks("[plan](Projects/Some%20Note.md)")).toEqual([
      { type: "mdlink", content: "plan", target: "Projects/Some Note.md", external: false },
    ]);
  });
  it("unwraps an angle-bracketed markdown link destination", () => {
    expect(parseWikilinks("[plan](<Some Note.md>)")).toEqual([
      { type: "mdlink", content: "plan", target: "Some Note.md", external: false },
    ]);
  });
  it("treats non-http schemes as external", () => {
    expect(parseWikilinks("[mail](mailto:a@example.com)")).toEqual([
      { type: "mdlink", content: "mail", target: "mailto:a@example.com", external: true },
    ]);
  });
  it("leaves a markdown link with an empty destination unlinked", () => {
    expect(parseWikilinks("[later]()")).toEqual([{ type: "mdlink", content: "later" }]);
  });
  it("links a bare URL", () => {
    expect(parseWikilinks("Watch https://example.com/video today")).toEqual([
      { type: "text", content: "Watch " },
      { type: "url", content: "https://example.com/video", target: "https://example.com/video", external: true },
      { type: "text", content: " today" },
    ]);
  });
  it("leaves sentence punctuation out of a bare URL", () => {
    expect(parseWikilinks("See https://example.com/a, then https://example.com/b.")).toEqual([
      { type: "text", content: "See " },
      { type: "url", content: "https://example.com/a", target: "https://example.com/a", external: true },
      { type: "text", content: ", then " },
      { type: "url", content: "https://example.com/b", target: "https://example.com/b", external: true },
      { type: "text", content: "." },
    ]);
  });
  it("leaves an enclosing parenthesis out of a bare URL", () => {
    expect(parseWikilinks("(see https://example.com/a)")).toEqual([
      { type: "text", content: "(see " },
      { type: "url", content: "https://example.com/a", target: "https://example.com/a", external: true },
      { type: "text", content: ")" },
    ]);
  });
  it("keeps a bare URL's own balanced parentheses", () => {
    const url = "https://en.wikipedia.org/wiki/Mercury_(planet)";
    expect(parseWikilinks(url)).toEqual([{ type: "url", content: url, target: url, external: true }]);
  });
  it("does not read underscores inside a bare URL as italics", () => {
    const url = "https://example.com/_drafts_/a_b";
    expect(parseWikilinks(`Open ${url}`)).toEqual([
      { type: "text", content: "Open " },
      { type: "url", content: url, target: url, external: true },
    ]);
  });
  it("leaves a URL inside backticks as code", () => {
    expect(parseWikilinks("Run `curl https://example.com`")).toEqual([
      { type: "text", content: "Run " },
      { type: "code", content: "curl https://example.com" },
    ]);
  });
});

describe("a # inside a link", () => {
  const only = (line: string) => parseFile("test.md", line)[0];

  it("stays in a wikilink as its heading", () => {
    const task = only("- [ ] Review [[Plan#3. Risks]]");
    expect(task.text).toBe("Review [[Plan#3. Risks]]");
    expect(task.tags).toEqual([]);
  });
  it("stays in a bare URL as its fragment", () => {
    const task = only("- [ ] Read https://example.com/page#section today");
    expect(task.text).toBe("Read https://example.com/page#section today");
    expect(task.tags).toEqual([]);
  });
  it("stays in a markdown link's destination", () => {
    const task = only("- [ ] Read [docs](https://example.com/a#b)");
    expect(task.text).toBe("Read [docs](https://example.com/a#b)");
    expect(task.tags).toEqual([]);
  });
  it("does not shield a real tag elsewhere on the line", () => {
    const task = only("- [ ] #work See [[Note#Heading]] and https://example.com/a#b #gtd/today");
    expect(task.text).toBe("See [[Note#Heading]] and https://example.com/a#b");
    expect(task.tags).toEqual(["work", "gtd/today"]);
  });
});

describe("edge cases", () => {
  it("parseFile returns empty array for empty content", () => {
    expect(parseFile("test.md", "")).toHaveLength(0);
  });

  it("parseFile returns empty array for file with no tasks", () => {
    expect(parseFile("test.md", "# Heading\nJust text\n- No checkbox")).toHaveLength(0);
  });

  it("parses tasks with * list marker", () => {
    const tasks = parseFile("test.md", "* [ ] Star task");
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe("Star task");
  });

  it("parses tasks with + list marker", () => {
    const tasks = parseFile("test.md", "+ [ ] Plus task");
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe("Plus task");
  });

  it("parses tasks with 1) numbering style", () => {
    const tasks = parseFile("test.md", "1) [ ] Paren task");
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe("Paren task");
  });

  it("stripMetadata removes recurrence emoji", () => {
    const tasks = parseFile("test.md", "- [ ] Weekly review 🔁 every week");
    expect(tasks[0].text).toBe("Weekly review");
  });

  it("stripMetadata removes priority emojis", () => {
    const tasks = parseFile("test.md", "- [ ] Urgent task ⏫");
    expect(tasks[0].text).toBe("Urgent task");
  });

  it("extractInlineField returns first field if multiple exist", () => {
    const tasks = parseFile("test.md", "- [ ] Task [project:: alpha] [gtd:: today]");
    expect(tasks[0].inlineField).toBe("alpha");
  });

  it("getTagValue and setTagValue handle regex special chars in prefix", () => {
    expect(getTagValue("- [ ] Task #foo.bar/today", "foo.bar")).toBe("today");
    const result = setTagValue("- [ ] Task", "foo+bar", "today");
    expect(result).toContain("#foo+bar/today");
  });

  it("getInlineFieldValue handles regex special chars in key", () => {
    expect(getInlineFieldValue("- [ ] Task [a.b:: today]", "a.b")).toBe("today");
  });

  it("setInlineFieldValue handles regex special chars in key", () => {
    const result = setInlineFieldValue("- [ ] Task", "a+b", "today");
    expect(result).toContain("[a+b:: today]");
  });

  it("setSimpleTag handles regex special chars in tag", () => {
    const result = setSimpleTag("- [ ] Task", "some.tag", true);
    expect(result).toContain("#some.tag");
    const removed = setSimpleTag(result, "some.tag", false);
    expect(removed).not.toContain("#some.tag");
  });
});

describe("stripMetadata via parseFile", () => {
  const textOf = (line: string) => parseFile("test.md", line)[0].text;

  it("strips scheduled and start dates, which the old regexes left visible", () => {
    expect(textOf("- [ ] Pay rent 🛫 2026-10-11")).toBe("Pay rent");
    expect(textOf("- [ ] Pay rent ⏳ 2026-10-11")).toBe("Pay rent");
  });

  it("strips highest priority, which the old regex omitted", () => {
    expect(textOf("- [ ] Urgent 🔺")).toBe("Urgent");
  });

  it("strips id and depends-on markers", () => {
    expect(textOf("- [ ] Ship it 🆔 ab12 ⛔ cd34")).toBe("Ship it");
  });

  it("strips created and cancelled dates", () => {
    expect(textOf("- [ ] Old task ➕ 2026-01-01 ❌ 2026-02-02")).toBe("Old task");
  });

  it("strips every field on the TODO repro line", () => {
    expect(
      textOf("- [ ] Test 2 ⏫ 🔁 every week 🏁 delete 🛫 2026-10-11 ⏳ 2026-10-11")
    ).toBe("Test 2");
  });

  it("leaves a rejected marker visible", () => {
    expect(textOf("- [ ] Pay rent 📅 soon")).toBe("Pay rent 📅 soon");
  });

  it("merges Tasks spans with tag, inline-field and block-ref spans", () => {
    expect(
      textOf("- [ ] Buy milk 📅 2026-02-18 ⏫ #gtd/today [horizon:: today] ^abc123")
    ).toBe("Buy milk");
  });

  it("keeps text that sits between two metadata tokens", () => {
    expect(textOf("- [ ] Call ⏫ Bob 📅 2026-02-18")).toBe("Call Bob");
  });

  it("does not corrupt trailing text when a tag is nested inside a recurrence span", () => {
    // The 🔁 free-text span runs from the marker up to the next marker (📅), so it
    // strictly contains the #urgent tag span. A due-date span follows, with " Bob"
    // surviving after it. If overlapping spans aren't merged before back-to-front
    // removal, cutting the inner tag span shifts everything after it left, so the
    // outer recurrence span's stale end index (computed pre-shift) overshoots into
    // the surviving trailing text.
    expect(
      textOf("- [ ] Call 🔁 every #urgent week 📅 2026-01-01 Bob")
    ).toBe("Call Bob");
  });
});

describe("displayText", () => {
  const parsed = (line: string) => parseFile("test.md", line)[0];

  it("keeps tags where they are written", () => {
    expect(parsed("- [ ] Check #Workflow today").displayText).toBe("Check #Workflow today");
  });

  it("cuts Tasks fields, inline fields and the block ref, but not tags", () => {
    expect(
      parsed("- [ ] Buy milk 📅 2026-02-18 ⏫ #shop #gtd/today [horizon:: today] ^abc123").displayText
    ).toBe("Buy milk #shop #gtd/today");
  });

  it("leaves the identity text without tags", () => {
    const task = parsed("- [ ] Check #Workflow today");
    expect(task.text).toBe("Check today");
  });

  it("keeps a # inside a link as part of the link", () => {
    expect(parsed("- [ ] Read [[Note#Heading]] #reading").displayText).toBe("Read [[Note#Heading]] #reading");
  });

  it("shows a non-English tag whole, and leaves the identity text as saved order keys have it", () => {
    const task = parsed("- [ ] Meet #café #12");
    expect(task.text).toBe("Meet é");
    expect(task.displayText).toBe("Meet #café #12");
  });

  it("keeps the tags written after a repeat rule or an on-completion action", () => {
    const shown = (line: string) => parsed(`- [ ] Call ${line}`).displayText;
    expect(shown("🔁 every week #home")).toBe("Call #home");
    expect(shown("🏁 delete #home")).toBe("Call #home");
    expect(shown("🔁 every week #home #работа 📅 2026-01-01")).toBe("Call #home #работа");
    expect(shown("🔁 every week #home [horizon:: today] #shop ^abc123")).toBe("Call #home #shop");
  });

  it("leaves the identity text and the rule as they were for a tag after a repeat rule", () => {
    const task = parsed("- [ ] Call 🔁 every week #home");
    expect(task.text).toBe("Call");
    expect(task.recurrence).toBe("every week");
  });

  it("drops a tag that sits inside a recurrence value, as the value goes", () => {
    expect(parsed("- [ ] Call 🔁 every #urgent week 📅 2026-01-01 Bob").displayText).toBe("Call Bob");
  });
});

describe("TaskRecord Tasks-plugin fields", () => {
  it("populates every new field", () => {
    const line =
      "- [ ] Test 2 ⏫ 🔁 every week 🏁 delete 🛫 2026-10-11 ⏳ 2026-10-12 ➕ 2026-01-01 ^abc123";
    const task = parseFile("test.md", line)[0];
    expect(task.priority).toBe("high");
    expect(task.recurrence).toBe("every week");
    expect(task.onCompletion).toBe("delete");
    expect(task.startDate!.getDate()).toBe(11);
    expect(task.scheduledDate!.getDate()).toBe(12);
    expect(task.createdDate!.getMonth()).toBe(0);
    expect(task.cancelledDate).toBeNull();
    expect(task.blockId).toBe("abc123");
  });

  it("leaves every new field null on a bare task", () => {
    const task = parseFile("test.md", "- [ ] Buy milk")[0];
    expect(task.priority).toBeNull();
    expect(task.recurrence).toBeNull();
    expect(task.scheduledDate).toBeNull();
    expect(task.startDate).toBeNull();
    expect(task.createdDate).toBeNull();
    expect(task.cancelledDate).toBeNull();
    expect(task.onCompletion).toBeNull();
    expect(task.blockId).toBeNull();
  });

  it("keeps this plugin's own bucket tag out of a recurrence rule", () => {
    const task = parseFile("test.md", "- [ ] Foo 🔁 every week #gtd/today")[0];
    expect(task.recurrence).toBe("every week");
    expect(task.text).toBe("Foo");
  });

  it("keeps an inline field out of a recurrence rule", () => {
    const task = parseFile("test.md", "- [ ] Foo 🔁 every week [horizon:: today]")[0];
    expect(task.recurrence).toBe("every week");
    expect(task.text).toBe("Foo");
  });

  it("keeps this plugin's own bucket tag out of an on-completion action", () => {
    const task = parseFile("test.md", "- [ ] Foo 🏁 delete #gtd/today")[0];
    expect(task.onCompletion).toBe("delete");
    expect(task.text).toBe("Foo");
  });

  it("rejects a free-text marker whose whole value was another module's syntax", () => {
    // Nothing is left after the tag is excluded, so the marker is rejected by
    // the existing empty-value rule: no span, so 🔁 stays visible in the text.
    const task = parseFile("test.md", "- [ ] Foo 🔁 #gtd/today")[0];
    expect(task.recurrence).toBeNull();
    expect(task.text).toBe("Foo 🔁");
  });

  it("keeps a trailing block reference out of a recurrence rule", () => {
    const task = parseFile("test.md", "- [ ] Foo 🔁 every week ^abc123")[0];
    expect(task.recurrence).toBe("every week");
    expect(task.blockId).toBe("abc123");
  });

  it("still populates dueDate and completedAt", () => {
    const task = parseFile("test.md", "- [x] Done thing 📅 2026-02-18 ✅ 2026-02-19")[0];
    expect(task.dueDate!.getDate()).toBe(18);
    expect(task.completedAt!.getDate()).toBe(19);
  });
});

describe("taskTextColumn", () => {
  it("points just past the checkbox and its space", () => {
    expect(taskTextColumn("- [ ] Buy milk")).toBe(6);
    expect(taskTextColumn("    - [x] Done")).toBe(10);
    expect(taskTextColumn("1. [/] Numbered")).toBe(7);
  });

  it("stops at the checkbox when nothing follows it", () => {
    expect(taskTextColumn("- [ ]")).toBe(5);
  });

  it("is 0 for a line that isn't a task", () => {
    expect(taskTextColumn("Just a paragraph")).toBe(0);
  });
});

describe("parseFile with a task filter", () => {
  const filter = (strings: string[], extra: { includeSubtasks?: boolean } = {}) => ({
    strings,
    includeSubtasks: false,
    ...extra,
  });
  const texts = (content: string, f: ReturnType<typeof filter>) =>
    parseFile("test.md", content, f).map((t) => t.text);

  it("keeps only the checkboxes that contain the filter string", () => {
    expect(texts("- [ ] Buy milk #task\n- [ ] Pack socks", filter(["#task"]))).toEqual(["Buy milk"]);
  });

  it("matches as a plain substring, inside longer tags and words too", () => {
    const content = "- [ ] One #tasks\n- [ ] Two #task/work\n- [ ] Three #other";
    expect(texts(content, filter(["#task"]))).toEqual(["One", "Two"]);
    expect(texts("- [ ] Learn to multitask", filter(["task"]))).toEqual(["Learn to multitask"]);
  });

  it("is case-sensitive", () => {
    expect(texts("- [ ] Buy milk #Task", filter(["#task"]))).toEqual([]);
  });

  it("keeps a checkbox that contains any one of several strings", () => {
    const content = "- [ ] One #task\n- [ ] Two TODO\n- [ ] Three";
    expect(texts(content, filter(["#task", "TODO"]))).toEqual(["One", "Two TODO"]);
  });

  it("keeps every checkbox when the list is empty", () => {
    expect(texts("- [ ] One\n- [ ] Two", filter([]))).toEqual(["One", "Two"]);
  });

  it("looks only at the text after the checkbox", () => {
    expect(texts("- [ ] Plain", filter(["[ ]"]))).toEqual([]);
    expect(texts("  - [ ] Indented", filter(["  -"]))).toEqual([]);
  });

  it("treats a filtered-out checkbox as a plain bullet for parenthood", () => {
    const tasks = parseFile("test.md", "- [ ] Packing list\n  - [ ] Passport #task", filter(["#task"]));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].parentId).toBeNull();
  });

  it("attaches a matching task to its nearest kept ancestor", () => {
    const content = "- [ ] Trip #task\n  - [ ] Packing list\n    - [ ] Passport #task";
    const tasks = parseFile("test.md", content, filter(["#task"]));
    expect(tasks.map((t) => t.text)).toEqual(["Trip", "Passport"]);
    expect(tasks[1].parentId).toBe(tasks[0].id);
    expect(tasks[0].childIds).toEqual([tasks[1].id]);
  });

  describe("with subtasks included", () => {
    const withSubtasks = (strings: string[]) => filter(strings, { includeSubtasks: true });

    it("keeps the subtasks of a matching task at any depth", () => {
      const content = "- [ ] Trip #task\n  - [ ] Book flights\n    - [ ] Compare prices\n- [ ] Pack socks";
      const tasks = parseFile("test.md", content, withSubtasks(["#task"]));
      expect(tasks.map((t) => t.text)).toEqual(["Trip", "Book flights", "Compare prices"]);
      expect(tasks[1].parentId).toBe(tasks[0].id);
      expect(tasks[2].parentId).toBe(tasks[1].id);
      expect(tasks[0].childIds).toEqual([tasks[1].id]);
    });

    it("keeps a subtask that sits under a plain bullet of a matching task", () => {
      const content = "- [ ] Trip #task\n  - notes\n    - [ ] Book flights";
      expect(texts(content, withSubtasks(["#task"]))).toEqual(["Trip", "Book flights"]);
    });

    it("drops the subtasks of a checkbox that was itself filtered out", () => {
      const content = "- [ ] Packing list\n  - [ ] Passport\n- [ ] Trip #task";
      expect(texts(content, withSubtasks(["#task"]))).toEqual(["Trip"]);
    });
  });
});

describe("shownText", () => {
  const task = (line: string) => parseFile("test.md", line)[0];
  const show: TextDisplay = { showTags: true, hiddenStrings: [], tagPrefix: "gtd" };

  it("shows tags in place", () => {
    expect(shownText(task("- [ ] Check #Workflow today"), show)).toBe("Check #Workflow today");
  });

  it("shows today's tag-free text while Show tags is off", () => {
    expect(shownText(task("- [ ] Check #Workflow today"), { ...show, showTags: false })).toBe("Check today");
  });

  it("hides every tag under the bucket tag prefix", () => {
    expect(shownText(task("- [ ] Buy milk #shop #gtd/today #GTD/later"), show)).toBe("Buy milk #shop");
  });

  it("keeps a tag that only starts like the prefix", () => {
    expect(shownText(task("- [ ] Plan #gtdx #gtd"), show)).toBe("Plan #gtdx #gtd");
  });

  it("hides a bucket tag written after a repeat rule, but not the tag before it", () => {
    expect(shownText(task("- [ ] Call 🔁 every week #home #gtd/today"), show)).toBe("Call #home");
  });

  it("hides a global filter tag only while the filter is hidden", () => {
    const line = task("- [ ] Trip #task #travel");
    expect(shownText(line, { ...show, hiddenStrings: ["#task"] })).toBe("Trip #travel");
    expect(shownText(line, show)).toBe("Trip #task #travel");
  });

  it("matches a global filter tag by case, as the filter itself does", () => {
    expect(shownText(task("- [ ] Trip #task #Task"), { ...show, hiddenStrings: ["#task"] })).toBe("Trip #Task");
  });

  it("hides non-English tags whole while Show tags is off", () => {
    const line = task("- [ ] Café #café, #Büro heute #работа");
    expect(shownText(line, { ...show, showTags: false })).toBe("Café , heute");
  });

  it("keeps what is not a tag while Show tags is off", () => {
    const off = { ...show, showTags: false };
    expect(shownText(task("- [ ] Fix #12 in C#sharp"), off)).toBe("Fix #12 in C#sharp");
    expect(shownText(task("- [ ] Read [[Note#Heading]] and `a #b`"), off)).toBe("Read [[Note#Heading]] and `a #b`");
  });

  it("hides a bucket tag whole, whatever its alphabet and whatever stands before it", () => {
    expect(shownText(task("- [ ] Buy milk #büro/später"), { ...show, tagPrefix: "büro" })).toBe("Buy milk");
    expect(shownText(task("- [ ] Buy milk,#gtd/today"), show)).toBe("Buy milk,");
    expect(shownText(task("- [ ] Buy milk,#gtd/today"), { ...show, showTags: false })).toBe("Buy milk,");
  });

  it("hides a non-English global filter tag, but not a longer tag that starts with it", () => {
    const hidden = { ...show, hiddenStrings: ["#caf", "#работа"] };
    expect(shownText(task("- [ ] Trip #café #работа"), hidden)).toBe("Trip #café");
  });

  it("hides a number-only global filter", () => {
    expect(shownText(task("- [ ] Trip #12 #travel"), { ...show, hiddenStrings: ["#12"] })).toBe("Trip #travel");
  });

  it("still hides a global filter that is not a tag", () => {
    expect(shownText(task("- [ ] TODO Trip #travel"), { ...show, hiddenStrings: ["TODO"] })).toBe("Trip #travel");
  });
});

describe("hideFilterText", () => {
  it("cuts the filter string where it stands as a separate word", () => {
    expect(hideFilterText("TODO Buy milk", ["TODO"])).toBe("Buy milk");
  });

  it("cuts every standalone occurrence", () => {
    expect(hideFilterText("TODO call TODO TODO Bob", ["TODO"])).toBe("call Bob");
  });

  it("leaves the string alone inside a longer word", () => {
    expect(hideFilterText("Finish multitask task", ["task"])).toBe("Finish multitask");
  });

  it("cuts each of several filter strings", () => {
    expect(hideFilterText("TODO Call Bob @work", ["TODO", "@work"])).toBe("Call Bob");
  });

  it("treats the string literally, not as a pattern", () => {
    expect(hideFilterText("a.c abc", ["a.c"])).toBe("abc");
  });

  it("skips a tag-shaped string, since tags never reach the text", () => {
    expect(hideFilterText("Reply about #task", ["#task"])).toBe("Reply about #task");
  });

  it("returns the text as it is when there is nothing to hide", () => {
    expect(hideFilterText("Buy  milk", [])).toBe("Buy  milk");
    expect(hideFilterText("Buy  milk", ["TODO"])).toBe("Buy  milk");
  });
});

describe("parseFile — Dataview-format Tasks fields", () => {
  it("removes round-bracket fields from the text, as square ones already are", () => {
    const task = parseFile("test.md", "- [ ] Pay rent (due:: 2026-10-20) [priority:: high]")[0];
    expect(task.text).toBe("Pay rent");
    expect(task.dueDate!.getDate()).toBe(20);
    expect(task.priority).toBe("high");
  });

  it("keeps a rejected round-bracket field visible", () => {
    const task = parseFile("test.md", "- [ ] Pay rent (due:: soon)")[0];
    expect(task.text).toBe("Pay rent (due:: soon)");
    expect(task.dueDate).toBeNull();
  });

  it("removes the Dataview field an emoji outranks", () => {
    const task = parseFile("test.md", "- [ ] Pay rent 📅 2026-10-20 (due:: 2026-10-01)")[0];
    expect(task.text).toBe("Pay rent");
    expect(task.dueDate!.getDate()).toBe(20);
  });

  it("keeps this plugin's own bucket tag and field out of a repeat value", () => {
    const task = parseFile("test.md", "- [ ] Foo [repeat:: every week] #gtd/today [gtd:: today]")[0];
    expect(task.recurrence).toBe("every week");
    expect(task.text).toBe("Foo");
  });

  it("does not read the bucket field as a Tasks field when their keys collide", () => {
    const filter = { strings: [], includeSubtasks: false, bucketField: "repeat" };
    const task = parseFile("test.md", "- [ ] Foo [repeat:: today]", filter)[0];
    expect(task.recurrence).toBeNull();
  });
});

describe("parseFile — commas between Dataview fields", () => {
  it("leaves no comma behind in the text", () => {
    expect(parseFile("t.md", "- [ ] Pay rent [due:: 2026-10-20], [priority:: high]")[0].text).toBe("Pay rent");
  });
});

describe("parseFile — a variation selector after an emoji", () => {
  it("leaves no selector behind in the text", () => {
    expect(parseFile("t.md", "- [ ] Pay rent 📅\uFE0F 2026-10-20")[0].text).toBe("Pay rent");
  });
});

describe("parseFile — Tasks dependencies", () => {
  it("reads the Tasks id and its dependencies", () => {
    const [t] = parseFile("a.md", "- [ ] Ship 🆔 ship1 ⛔ docs2, qa_3");
    expect(t.tasksId).toBe("ship1");
    expect(t.dependsOn).toEqual(["docs2", "qa_3"]);
  });

  it("reads them from Dataview fields too", () => {
    const [t] = parseFile("a.md", "- [ ] Ship [id:: ship1] [dependsOn:: docs2]");
    expect(t.tasksId).toBe("ship1");
    expect(t.dependsOn).toEqual(["docs2"]);
  });

  it("keeps only the first of several ids", () => {
    expect(parseFile("a.md", "- [ ] Ship 🆔 a, b")[0].tasksId).toBe("a");
  });

  it("splits a Dataview dependsOn list", () => {
    expect(parseFile("a.md", "- [ ] Ship [dependsOn:: a, b]")[0].dependsOn).toEqual(["a", "b"]);
  });

  it("leaves them empty when absent", () => {
    const [t] = parseFile("a.md", "- [ ] Ship");
    expect(t.tasksId).toBeNull();
    expect(t.dependsOn).toEqual([]);
  });
});

describe("setTaskDate", () => {
  const D = "2026-10-25";

  it("rewrites an emoji due date in place", () => {
    expect(setTaskDate("- [ ] a 📅 2026-10-10", "due", D)).toBe("- [ ] a 📅 2026-10-25");
  });

  it.each(["📆", "🗓", "📅️"])("keeps the %s spelling of due", (marker) => {
    expect(setTaskDate(`- [ ] a ${marker} 2026-10-10`, "due", D)).toBe(`- [ ] a ${marker} 2026-10-25`);
  });

  it("keeps the ⌛ spelling of scheduled", () => {
    expect(setTaskDate("- [ ] a ⌛ 2026-10-10", "scheduled", D)).toBe("- [ ] a ⌛ 2026-10-25");
  });

  it("rewrites a Dataview field in its own brackets", () => {
    expect(setTaskDate("- [ ] a [due:: 2026-10-10]", "due", D)).toBe("- [ ] a [due:: 2026-10-25]");
    expect(setTaskDate("- [ ] a (due:: 2026-10-10)", "due", D)).toBe("- [ ] a (due:: 2026-10-25)");
  });

  it("rewrites only the occurrence the parser reads", () => {
    expect(setTaskDate("- [ ] a 📅 2026-10-10 📅 2026-10-11", "due", D)).toBe("- [ ] a 📅 2026-10-25 📅 2026-10-11");
    expect(setTaskDate("- [ ] a [due:: 2026-10-11] 📅 2026-10-10", "due", D)).toBe(
      "- [ ] a [due:: 2026-10-11] 📅 2026-10-25"
    );
  });

  it("adds a missing date after the line's Tasks fields", () => {
    expect(setTaskDate("- [ ] a 📅 2026-10-10", "scheduled", D)).toBe("- [ ] a 📅 2026-10-10 ⏳ 2026-10-25");
  });

  it("adds a Dataview field to a line whose fields are all Dataview", () => {
    expect(setTaskDate("- [ ] a [priority:: high]", "due", D)).toBe("- [ ] a [priority:: high] [due:: 2026-10-25]");
  });

  it("adds a date before a block reference", () => {
    expect(setTaskDate("- [ ] a ^abc", "due", D)).toBe("- [ ] a 📅 2026-10-25 ^abc");
  });

  it("keeps a block reference last after a trailing recurrence", () => {
    expect(setTaskDate("- [ ] a 🔁 every week ^abc", "due", D)).toBe("- [ ] a 🔁 every week 📅 2026-10-25 ^abc");
  });

  it("leaves the bucket field alone in inline-field mode", () => {
    expect(setTaskDate("- [ ] a [gtd:: today] 📅 2026-10-10", "due", D, "gtd")).toBe(
      "- [ ] a [gtd:: today] 📅 2026-10-25"
    );
    expect(setTaskDate("- [ ] a [gtd:: today]", "due", D, "gtd")).toBe("- [ ] a [gtd:: today] 📅 2026-10-25");
  });

  it("reads back as the new date", () => {
    const [t] = parseFile("a.md", setTaskDate("- [ ] a [priority:: high] ⌛ 2026-10-10", "scheduled", D));
    expect(t.scheduledDate).toEqual(new Date(2026, 9, 25));
  });
});

describe("Tasks markers inside links and code spans", () => {
  it("ignores a date inside a wikilink", () => {
    const [t] = parseFile("a.md", "- [ ] see [[Note 📅 2026-10-10]] 📅 2026-10-20");
    expect(t.dueDate).toEqual(new Date(2026, 9, 20));
    expect(t.text).toBe("see [[Note 📅 2026-10-10]]");
  });

  it("ignores a date inside a markdown link", () => {
    const [t] = parseFile("a.md", "- [ ] see [Note 📅 2026-10-10](https://example.com) ⏳ 2026-10-20");
    expect(t.dueDate).toBeNull();
    expect(t.scheduledDate).toEqual(new Date(2026, 9, 20));
  });

  it("ignores a date inside a code span", () => {
    const [t] = parseFile("a.md", "- [ ] write `📅 2026-10-10` in the docs");
    expect(t.dueDate).toBeNull();
    expect(t.text).toBe("write `📅 2026-10-10` in the docs");
  });

  it("ignores a Dataview field inside a code span", () => {
    const [t] = parseFile("a.md", "- [ ] write `[due:: 2026-10-10]` in the docs");
    expect(t.dueDate).toBeNull();
  });

  it("changes the real date, not the one in a link", () => {
    expect(setTaskDate("- [ ] see [[Note 📅 2026-10-10]] 📅 2026-10-20", "due", "2026-10-25")).toBe(
      "- [ ] see [[Note 📅 2026-10-10]] 📅 2026-10-25"
    );
  });

  it("adds a date rather than touch one in a code span", () => {
    expect(setTaskDate("- [ ] write `📅 2026-10-10` in the docs", "due", "2026-10-25")).toBe(
      "- [ ] write `📅 2026-10-10` in the docs 📅 2026-10-25"
    );
  });

  it("puts the bucket field before the real fields, not before a link", () => {
    expect(setInlineFieldValue("- [ ] see [[Note 📅 2026-10-10]] 📅 2026-10-20", "gtd", "today")).toBe(
      "- [ ] see [[Note 📅 2026-10-10]] [gtd:: today] 📅 2026-10-20"
    );
  });
});

describe("clearTaskDate", () => {
  it("removes an emoji due date", () => {
    expect(clearTaskDate("- [ ] a 📅 2026-11-12 🔼", "due")).toBe("- [ ] a 🔼");
  });
  it("removes a Dataview scheduled date", () => {
    expect(clearTaskDate("- [ ] a [scheduled:: 2026-11-12]", "scheduled")).toBe("- [ ] a");
  });
  it("leaves a line without the field alone", () => {
    expect(clearTaskDate("- [ ] a ⏳ 2026-11-12", "due")).toBe("- [ ] a ⏳ 2026-11-12");
  });
  it("keeps a block reference", () => {
    expect(clearTaskDate("- [ ] a 📅 2026-11-12 ^id", "due")).toBe("- [ ] a ^id");
  });
});
