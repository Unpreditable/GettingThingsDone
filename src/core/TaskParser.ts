import {
  scanTasksMetadata,
  foldTasksFields,
} from "../integrations/TasksPluginParser";
import type { TokenSpan, TaskPriority } from "../integrations/TasksPluginParser";
import type { DateField } from "./DateMenu";
export type { TaskPriority };

export interface TaskRecord {
  /** Unique-ish identifier: hash of filePath + lineNumber + text. */
  id: string;
  filePath: string;
  lineNumber: number; // 0-indexed
  /** Full original line, used for exact write-back matching. */
  rawLine: string;
  /** Task text with all metadata stripped. */
  text: string;
  isCompleted: boolean;
  completedAt: Date | null;
  dueDate: Date | null;
  /** Tasks-plugin priority level (🔺⏫🔼🔽⏬). Null if unset. */
  priority: TaskPriority | null;
  /** Tasks-plugin recurrence rule text, e.g. "every week". */
  recurrence: string | null;
  scheduledDate: Date | null;
  startDate: Date | null;
  createdDate: Date | null;
  cancelledDate: Date | null;
  /** Tasks-plugin on-completion action, e.g. "delete". */
  onCompletion: string | null;
  /** Tasks-plugin 🆔 value. Not to be confused with `id`, this plugin's own. */
  tasksId: string | null;
  /** Tasks-plugin ⛔ ids: the 🆔 values of the tasks this one waits on. */
  dependsOn: string[];
  /** Trailing Obsidian block reference, without the leading ^. */
  blockId: string | null;
  /** All tags found on this task line (without #). */
  tags: string[];
  /**
   * The text as shown: `text` with its tags left where they are written.
   * Display only — `text` stays the task's identity.
   */
  displayText: string;
  /** Value of inline field, e.g. 'today' for [horizon:: today]. Null if absent. */
  inlineField: string | null;
  /** Indentation depth: 0 = top-level, 1 = child, 2 = grandchild, etc. */
  indentLevel: number;
  /** ID of the parent TaskRecord, or null if this is a top-level task. */
  parentId: string | null;
  /** IDs of direct child TaskRecords. */
  childIds: string[];
}

/**
 * Checkbox symbols read as tasks: open are space, Tasks' default in-progress
 * (/), and the forwarded (>) and scheduled (<) that themes draw icons for;
 * closed are done (x, X) and cancelled (-). Any other symbol is not a task.
 */
const TASK_REGEX = /^(\s*[-*+]|\s*\d+[.)]) \[([ xX/><-])\] (.*)$/;
export const CLOSED_SYMBOLS = "xX-";
/** The checkbox of a task line, with the list marker before it. */
export const CHECKBOX_REGEX = /^(\s*(?:[-*+]|\d+[.)]) )\[(.)\]/;

/** The character inside a task line's checkbox, e.g. "/" for `- [/] …`. */
export function statusSymbol(rawLine: string): string {
  return rawLine.match(CHECKBOX_REGEX)?.[2] ?? " ";
}

/** The column where a task line's text begins, just past `- [ ] `; 0 if it isn't a task. */
export function taskTextColumn(line: string): number {
  const match = line.match(CHECKBOX_REGEX);
  if (!match) return 0;
  const end = match[0].length;
  return line[end] === " " ? end + 1 : end;
}

const LIST_ITEM_REGEX = /^(\s*)(?:[-*+]|\d+[.)]) /;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Appends `token` to `line`, inserting it before a trailing Obsidian block
 * reference marker (e.g. `^abc123`) if present, since that marker must stay
 * the last thing on the line for the reference to keep working.
 */
function insertBeforeBlockRef(line: string, token: string): string {
  const blockRefMatch = line.match(/\s+(\^[\w-]+)\s*$/);
  if (blockRefMatch) {
    const base = line.slice(0, blockRefMatch.index).trimEnd();
    return `${base} ${token} ${blockRefMatch[1]}`;
  }
  return `${line.trimEnd()} ${token}`;
}

/**
 * The global task filter: a checkbox is a task only if the text after it
 * contains one of `strings`, as a case-sensitive substring. An empty list
 * lets every checkbox through. Modelled on the Tasks plugin's global filter.
 */
export interface TaskFilter {
  strings: string[];
  /** A checkbox under a kept task is kept too, at any depth. */
  includeSubtasks: boolean;
  /**
   * The bucket field's key in inline-field mode, never read as a Tasks
   * Dataview field. Not a filter, but parsed with the same settings.
   */
  bucketField?: string;
}

/**
 * A tag as Obsidian reads one: at the start or after a space, in any alphabet,
 * not digits alone. For what is shown only: TAG_REGEX decides the identity text,
 * and a change there would lose every saved position of a task with such a tag.
 */
const TAG_CHAR = "[^\\u2000-\\u206F\\u2E00-\\u2E7F'!\"#$%&()*+,.:;<=>?@^`{|}~\\[\\]\\\\\\s]";
const SHOWN_TAG = `(?<=^|\\s)#(?!\\d+(?!${TAG_CHAR}))${TAG_CHAR}+`;
const SHOWN_TAG_REGEX = new RegExp(SHOWN_TAG, "g");
const WHOLE_TAG_REGEX = new RegExp(`^${SHOWN_TAG}$`);

/**
 * A task's text as the panel shows it while the global filter is hidden:
 * each string is cut where it stands as a whole word, so one inside a longer
 * word stays. For display only — `text` itself feeds the task id and the
 * saved-order key. Tag-shaped strings are skipped: shownText cuts those.
 */
export function hideFilterText(text: string, strings: string[]): string {
  let result = text;
  for (const s of strings) {
    if (WHOLE_TAG_REGEX.test(s)) continue;
    result = result.replace(new RegExp(`(?<=^|\\s)${escapeRegExp(s)}(?=$|\\s)`, "g"), "");
  }
  return result === text ? text : result.replace(/\s{2,}/g, " ").trim();
}

/** What the panel shows of a task's text, from the settings that decide it. */
export interface TextDisplay {
  showTags: boolean;
  /** The global filter strings, while it is hidden; see hiddenFilterStrings. */
  hiddenStrings: string[];
  /** Tags under `#<tagPrefix>/` are bucket tags, never shown. */
  tagPrefix: string;
}

/** A task's text as shown anywhere in the plugin. */
export function shownText(task: Pick<TaskRecord, "text" | "displayText">, display: TextDisplay): string {
  const text = task.displayText;
  const hiddenTags = new Set(display.hiddenStrings.filter((s) => WHOLE_TAG_REGEX.test(s)));
  const tags = matchesOutside(text, SHOWN_TAG_REGEX, scanOpaqueText(text))
    .filter((span) => !display.showTags || hiddenTags.has(text.slice(span.start, span.end)));
  // getTagValue reads a bucket tag wherever it stands, so it is hidden there too.
  const bucketTag = new RegExp(`#${escapeRegExp(display.tagPrefix)}/${TAG_CHAR}*`, "gi");
  const bucketTags = matchesOutside(text, bucketTag, scanLinks(text));
  return hideFilterText(cutSpans(text, [...tags, ...bucketTags]), display.hiddenStrings);
}

/**
 * A note's lines, without their line endings. A note written on Windows ends
 * each line in \r\n, and a \r left on the line stops TASK_REGEX matching it.
 */
export function splitLines(content: string): string[] {
  return content.split(/\r?\n/);
}

/** The line ending to write a note back with: the one it already uses. */
export function lineEnding(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

export function parseFile(filePath: string, content: string, filter?: TaskFilter): TaskRecord[] {
  const lines = splitLines(content);
  const records: TaskRecord[] = [];
  const strings = filter?.strings ?? [];
  // Checkboxes that miss the filter but may still be kept as the subtask of
  // a kept task, which only the hierarchy pass below can tell.
  const unmatched = new Set<TaskRecord>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(TASK_REGEX);
    if (!match) continue;

    const checkMark = match[2];
    const rawRest = match[3];

    const matchesFilter = strings.length === 0 || strings.some((s) => rawRest.includes(s));
    if (!matchesFilter && !filter?.includeSubtasks) continue;

    const isCompleted = CLOSED_SYMBOLS.includes(checkMark);
    // One scan per line: the due and completion dates each used to run
    // their own regex over the same string, and stripMetadata a third set.
    // Scanned first, and handed to the Tasks scanner as holes: a free-text
    // Tasks value (🔁, 🏁) that is the last marker on the line would otherwise
    // run to end of line and absorb this plugin's own bucket tag, making a
    // read-only field transitively writable. See scanTasksMetadata's comment.
    const obsidianSpans = scanObsidianMetadata(rawRest);
    const tasksSpans = scanTasksMetadata(rawRest, obsidianSpans, filter?.bucketField, scanOpaqueText(rawRest));
    const fields = foldTasksFields(tasksSpans);
    const tags = extractTags(rawRest);
    const inlineField = extractInlineField(rawRest);
    const text = stripMetadata(rawRest, tasksSpans, obsidianSpans);
    const tagStarts = new Set(scanTags(rawRest).map((span) => span.start));
    const displayText = stripMetadata(
      rawRest,
      tasksSpans.map((span) => withoutTrailingTags(rawRest, span)),
      obsidianSpans.filter((span) => !tagStarts.has(span.start))
    );
    const blockRef = rawRest.match(BLOCK_REF_REGEX);

    const record: TaskRecord = {
      id: makeId(filePath, i, text),
      filePath,
      lineNumber: i,
      rawLine: line,
      text,
      displayText,
      isCompleted,
      completedAt: isCompleted ? fields.completedAt : null,
      dueDate: fields.dueDate,
      priority: fields.priority,
      recurrence: fields.recurrence,
      scheduledDate: fields.scheduledDate,
      startDate: fields.startDate,
      createdDate: fields.createdDate,
      cancelledDate: fields.cancelledDate,
      onCompletion: fields.onCompletion,
      tasksId: fields.tasksId,
      dependsOn: fields.dependsOn,
      blockId: blockRef ? blockRef[1] : null,
      tags,
      inlineField,
      indentLevel: extractIndentLevel(line),
      parentId: null,
      childIds: [],
    };
    if (!matchesFilter) unmatched.add(record);
    records.push(record);
  }

  // Build parent/child hierarchy using all list items (tasks + bullets) as context.
  // Plain bullets are tracked on the stack but are transparent to parenthood: a task
  // walks up the stack to find the nearest task ancestor. A bullet only severs the
  // relationship when it causes a task to be popped (sibling case); bullets nested
  // under a task leave that task reachable on the stack.
  // A checkbox the filter dropped is a plain bullet here, as it is in the note.
  const taskByLine = new Map<number, TaskRecord>(records.map((r) => [r.lineNumber, r]));
  const taskLookup = new Map<string, TaskRecord>(records.map((t) => [t.id, t]));
  const stack: Array<{ indentLevel: number; taskId: string | null }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isTask = taskByLine.has(i);
    if (!isTask && !LIST_ITEM_REGEX.test(line)) continue;

    const indentLevel = extractIndentLevel(line);
    while (stack.length > 0 && stack[stack.length - 1].indentLevel >= indentLevel) {
      stack.pop();
    }

    if (isTask) {
      const task = taskByLine.get(i)!;
      // Walk up the stack to find the nearest task ancestor (skipping bullet entries).
      let parentTaskId: string | null = null;
      for (let j = stack.length - 1; j >= 0; j--) {
        if (stack[j].taskId != null) { parentTaskId = stack[j].taskId; break; }
      }
      if (unmatched.has(task)) {
        if (parentTaskId == null) {
          stack.push({ indentLevel, taskId: null });
          continue;
        }
        unmatched.delete(task);
      }
      if (parentTaskId != null) {
        task.parentId = parentTaskId;
        const parentTask = taskLookup.get(parentTaskId);
        if (parentTask) parentTask.childIds.push(task.id);
      }
      stack.push({ indentLevel, taskId: task.id });
    } else {
      stack.push({ indentLevel, taskId: null });
    }
  }

  return unmatched.size === 0 ? records : records.filter((r) => !unmatched.has(r));
}

function extractTags(text: string): string[] {
  return scanTags(text).map((span) => text.slice(span.start + 1, span.end));
}

/** Returns the value of the first [key:: value] field found, regardless of key name. */
function extractInlineField(text: string): string | null {
  const match = text.match(/\[[\w-]+::\s*([^\]]+)\]/);
  return match ? match[1].trim() : null;
}

/** A half-open [start, end) range of `text` to remove. */
interface Span {
  start: number;
  end: number;
}

const TAG_REGEX = /#[\w/-]+/g;
const INLINE_FIELD_REGEX = /\[[\w-]+::\s*[^\]]*\]/g;
const BLOCK_REF_REGEX = /\s+\^([\w-]+)\s*$/;
const LINK_REGEX = /\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)|https?:\/\/[^\s<>]+/g;

function scanLinks(text: string): Span[] {
  return [...text.matchAll(LINK_REGEX)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** The matches of `regex` that start outside every range in `skip`. */
function matchesOutside(text: string, regex: RegExp, skip: Span[]): Span[] {
  const spans: Span[] = [];
  for (const m of text.matchAll(regex)) {
    if (skip.some((range) => m.index >= range.start && m.index < range.end)) continue;
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  return spans;
}

/** Inside a link a `#` starts a heading or a URL fragment, never a tag. */
function scanTags(text: string): Span[] {
  return matchesOutside(text, TAG_REGEX, scanLinks(text));
}

/**
 * Spans for the syntax this parser owns — Obsidian tags, Dataview inline
 * fields, and a trailing block reference. Deliberately NOT in
 * TasksPluginParser: none of these are Tasks-plugin syntax, and keeping the
 * two token sets in separate modules is what stops either from growing a
 * stop-list describing the other.
 */
function scanObsidianMetadata(text: string): Span[] {
  const spans: Span[] = scanTags(text);
  for (const m of text.matchAll(INLINE_FIELD_REGEX)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  const blockRef = text.match(BLOCK_REF_REGEX);
  if (blockRef) {
    spans.push({ start: blockRef.index!, end: blockRef.index! + blockRef[0].length });
  }
  return spans;
}

const CODE_SPAN_REGEX = /`[^`]+`/g;

/** Links and code spans: the user's own text, where a Tasks marker is not one. */
function scanOpaqueText(text: string): Span[] {
  return [...text.matchAll(LINK_REGEX), ...text.matchAll(CODE_SPAN_REGEX)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Sorts, merges overlaps, and removes back-to-front so earlier indices stay valid. */
function cutSpans(text: string, spans: Span[]): string {
  if (spans.length === 0) return text.replace(/\s{2,}/g, " ").trim();

  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const merged: Span[] = [{ ...sorted[0] }];
  for (const span of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ ...span });
    }
  }

  let result = text;
  for (let i = merged.length - 1; i >= 0; i--) {
    result = result.slice(0, merged[i].start) + result.slice(merged[i].end);
  }
  return result.replace(/\s{2,}/g, " ").trim();
}

const TRAILING_TAGS_REGEX = new RegExp(
  `(?:\\s+(?:${SHOWN_TAG}|${INLINE_FIELD_REGEX.source}|\\^[\\w-]+))+$`
);

/**
 * A 🔁 or 🏁 value runs to the next Tasks marker, so its span takes in the tags
 * written after it. Those belong to the task, and end the span here.
 */
function withoutTrailingTags(text: string, span: TokenSpan): TokenSpan {
  if (span.format !== "emoji" || (span.field !== "recurrence" && span.field !== "onCompletion")) return span;
  const trailing = text.slice(span.start, span.end).match(TRAILING_TAGS_REGEX);
  return trailing ? { ...span, end: span.start + trailing.index! } : span;
}

function stripMetadata(
  text: string,
  tasksSpans: TokenSpan[],
  obsidianSpans: Span[]
): string {
  return cutSpans(text, [...tasksSpans, ...obsidianSpans]);
}

/** Strips all inline markup to plain text for tooltips/search. */
export function stripWikilinks(text: string): string {
  return text
    .replace(/%%.*?%%/g, "")                          // %%comments%% → remove
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")   // [[page|alias]] → alias
    .replace(/\[\[([^\]]+)\]\]/g, "$1")               // [[page]] → page
    .replace(/(?<!\[)\[([^\]]+)\]\([^)]*\)/g, "$1")  // [text](url) → text
    .replace(/`([^`]+)`/g, "$1")                      // `code` → code
    .replace(/\*\*(.+?)\*\*/g, "$1")                  // **bold** → bold
    .replace(/__(.+?)__/g, "$1")                      // __bold__ → bold
    .replace(/~~(.+?)~~/g, "$1")                      // ~~strike~~ → strike
    .replace(/==(.+?)==/g, "$1")                      // ==highlight== → highlight
    .replace(/\*(.+?)\*/g, "$1")                      // *italic* → italic
    .replace(/(?<!\w)_(.+?)_(?!\w)/g, "$1");          // _italic_ → italic
}

export interface TextSegment {
  type: "text" | "wikilink" | "mdlink" | "url" | "bold" | "italic" | "strike" | "code" | "highlight" | "tag";
  content: string;
  /** Where a link segment points: a URL when `external`, otherwise link text
   *  for Obsidian to resolve (`Note`, `Note#Heading`, `Folder/Note.md`). */
  target?: string;
  external?: boolean;
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** `[text](dest)` reaches a note as readily as a web page; only a scheme tells them apart. */
function mdLinkSegment(label: string, destination: string): TextSegment {
  const dest = destination.trim().replace(/^<(.*)>$/, "$1");
  if (dest === "") return { type: "mdlink", content: label };
  if (URL_SCHEME.test(dest)) return { type: "mdlink", content: label, target: dest, external: true };
  let path = dest;
  try {
    path = decodeURIComponent(dest);
  } catch {
    // A stray % is not an escape; the raw text is the best link text there is.
  }
  return { type: "mdlink", content: label, target: path, external: false };
}

/** Cuts what a sentence wraps around a bare URL: closing punctuation, and a
 *  `)` the URL never opened. */
function trimBareUrl(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1];
    if (".,;:!?'\"".includes(last)) end--;
    else if (last === ")" && unbalancedClose(url.slice(0, end))) end--;
    else break;
  }
  return url.slice(0, end);
}

function unbalancedClose(url: string): boolean {
  return url.split(")").length > url.split("(").length;
}

// Order matters: longer/more specific patterns before shorter ones.
// Group 1: `code`   2: **bold**   3: __bold__   4: ~~strike~~   5: ==highlight==
// Group 6: *italic*   7: _italic_ (word-boundary)
// Group 8, 9: [[target|alias]]   Group 10, 11: [label](destination)
// Group 12: bare URL   13: #tag
const SEGMENT_REGEX = new RegExp(`${/`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|==(.+?)==|\*(.+?)\*|(?<!\w)_(.+?)_(?!\w)|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|(?<!\[)\[([^\]]+)\]\(([^)]*)\)|(https?:\/\/[^\s<>]+)/.source}|(${SHOWN_TAG})`, "g");

/** Splits text into typed segments for safe DOM rendering without {@html}.
 *  Handles: [[wikilinks]], [md](links), bare URLs, **bold**, __bold__, *italic*,
 *  _italic_, ~~strike~~, ==highlight==, `code`, and strips %%comments%%. */
export function parseWikilinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const cleaned = text.replace(/%%.*?%%/g, "");

  const regex = new RegExp(SEGMENT_REGEX);

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", content: cleaned.slice(lastIndex, match.index) });
    }
    if      (match[1] !== undefined) segments.push({ type: "code",      content: match[1] });
    else if (match[2] !== undefined) segments.push({ type: "bold",      content: match[2] });
    else if (match[3] !== undefined) segments.push({ type: "bold",      content: match[3] });
    else if (match[4] !== undefined) segments.push({ type: "strike",    content: match[4] });
    else if (match[5] !== undefined) segments.push({ type: "highlight", content: match[5] });
    else if (match[6] !== undefined) segments.push({ type: "italic",    content: match[6] });
    else if (match[7] !== undefined) segments.push({ type: "italic",    content: match[7] });
    else if (match[8] !== undefined) segments.push({ type: "wikilink",  content: match[9] ?? match[8], target: match[8], external: false });
    else if (match[10] !== undefined) segments.push(mdLinkSegment(match[10], match[11]));
    else if (match[12] !== undefined) {
      const url = trimBareUrl(match[12]);
      segments.push({ type: "url", content: url, target: url, external: true });
      regex.lastIndex = match.index + url.length;
    }
    else if (match[13] !== undefined) segments.push({ type: "tag", content: match[13] });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < cleaned.length) {
    segments.push({ type: "text", content: cleaned.slice(lastIndex) });
  }
  return segments;
}

function extractIndentLevel(rawLine: string): number {
  let spaces = 0;
  for (const ch of rawLine) {
    if (ch === " ") spaces += 1;
    else if (ch === "\t") spaces += 2;
    else break;
  }
  return Math.floor(spaces / 2);
}

/**
 * Link parent/child relationships across a set of TaskRecords.
 * Groups by filePath, sorts by lineNumber, and uses a stack to assign
 * parentId / childIds based on indentLevel changes.
 *
 * Mutates the tasks in place and returns the same array.
 */
export function buildTaskHierarchy(tasks: TaskRecord[]): TaskRecord[] {
  const byFile = new Map<string, TaskRecord[]>();
  for (const task of tasks) {
    if (!byFile.has(task.filePath)) byFile.set(task.filePath, []);
    byFile.get(task.filePath)!.push(task);
  }

  const taskLookup = new Map<string, TaskRecord>(tasks.map((t) => [t.id, t]));

  for (const fileTasks of byFile.values()) {
    fileTasks.sort((a, b) => a.lineNumber - b.lineNumber);

    const stack: Array<{ indentLevel: number; id: string }> = [];

    for (const task of fileTasks) {
      while (stack.length > 0 && stack[stack.length - 1].indentLevel >= task.indentLevel) {
        stack.pop();
      }

      if (stack.length > 0) {
        const parentEntry = stack[stack.length - 1];
        task.parentId = parentEntry.id;
        const parent = taskLookup.get(parentEntry.id);
        if (parent) parent.childIds.push(task.id);
      }

      stack.push({ indentLevel: task.indentLevel, id: task.id });
    }
  }

  return tasks;
}

function makeId(filePath: string, lineNumber: number, text: string): string {
  let h = 0;
  const s = `${filePath}:${lineNumber}:${text}`;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

export function getInlineFieldValue(rawLine: string, key: string): string | null {
  const re = new RegExp(`\\[${escapeRegExp(key)}::\\s*([^\\]]+)\\]`, "i");
  const match = rawLine.match(re);
  return match ? match[1].trim() : null;
}

export function setInlineFieldValue(
  rawLine: string,
  key: string,
  value: string | null
): string {
  const re = new RegExp(`\\s*\\[${escapeRegExp(key)}::\\s*[^\\]]*\\]`, "gi");
  const cleaned = rawLine.replace(re, "").trimEnd();
  if (value === null) return cleaned;
  return insertBeforeTasksFields(cleaned, `[${key}:: ${value}]`, key);
}

/**
 * Inserts `token` before the line's first Tasks field, or as insertBeforeBlockRef
 * does when it has none. Tasks reads its fields from the end of the line and
 * stops at anything but a field or a tag, so a token after them would hide
 * every one of them from Tasks.
 */
function insertBeforeTasksFields(line: string, token: string, bucketKey: string): string {
  const spans = scanTasksMetadata(line, [], bucketKey, scanOpaqueText(line));
  if (spans.length === 0) return insertBeforeBlockRef(line, token);
  const at = Math.min(...spans.map((span) => span.start));
  return `${line.slice(0, at).trimEnd()} ${token} ${line.slice(at)}`;
}

const DATE_TOKEN: Record<DateField, { emoji: string; key: string }> = {
  due: { emoji: "📅", key: "due" },
  scheduled: { emoji: "⏳", key: "scheduled" },
};

/**
 * Sets a task's due or scheduled date to `date` (YYYY-MM-DD). The occurrence
 * the parser reads is rewritten in place, keeping its spelling; a missing
 * date is added after the line's last Tasks field, in Dataview form only if
 * every field there already is. `bucketKey` is the inline bucket field's
 * key, which is not a Tasks field.
 */
export function setTaskDate(line: string, field: DateField, date: string, bucketKey?: string): string {
  const blockRef = line.match(BLOCK_REF_REGEX);
  const body = blockRef ? line.slice(0, blockRef.index) : line;
  const tail = blockRef ? blockRef[0] : "";

  const spans = scanTasksMetadata(body, scanObsidianMetadata(body), bucketKey, scanOpaqueText(body));
  const own = spans.filter((span) => span.field === field);
  const target = own.find((span) => span.format === "emoji") ?? own[0];
  if (target) {
    const token = body.slice(target.start, target.end).replace(/\d{4}-\d{2}-\d{2}/, date);
    return body.slice(0, target.start) + token + body.slice(target.end) + tail;
  }

  const { emoji, key } = DATE_TOKEN[field];
  if (spans.length === 0) return insertBeforeBlockRef(line, `${emoji} ${date}`);
  const token = spans.every((span) => span.format === "dataview") ? `[${key}:: ${date}]` : `${emoji} ${date}`;
  const at = Math.max(...spans.map((span) => span.end));
  return `${body.slice(0, at).trimEnd()} ${token}${body.slice(at)}${tail}`;
}

/** Removes every occurrence of a task's due or scheduled date, in either spelling. */
export function clearTaskDate(line: string, field: DateField, bucketKey?: string): string {
  const blockRef = line.match(BLOCK_REF_REGEX);
  let body = blockRef ? line.slice(0, blockRef.index) : line;
  const tail = blockRef ? blockRef[0] : "";

  const spans = scanTasksMetadata(body, scanObsidianMetadata(body), bucketKey, scanOpaqueText(body))
    .filter((span) => span.field === field)
    .sort((a, b) => b.start - a.start);
  if (spans.length === 0) return line;
  for (const span of spans) {
    const left = body.slice(0, span.start).trimEnd();
    const right = body.slice(span.end).trimStart();
    body = right ? `${left} ${right}` : left;
  }
  return body + tail;
}

export function getTagValue(rawLine: string, prefix: string): string | null {
  const re = new RegExp(`#${escapeRegExp(prefix)}/([\\w-]+)`, "i");
  const match = rawLine.match(re);
  return match ? match[1] : null;
}

export function setTagValue(
  rawLine: string,
  prefix: string,
  value: string | null
): string {
  const re = new RegExp(`\\s*#${escapeRegExp(prefix)}/[\\w-]+`, "gi");
  const cleaned = rawLine.replace(re, "").trimEnd();

  if (value === null) return cleaned;
  return insertBeforeBlockRef(cleaned, `#${prefix}/${value}`);
}

export function setSimpleTag(
  rawLine: string,
  tag: string,
  present: boolean
): string {
  const re = new RegExp(`\\s*#${escapeRegExp(tag)}(?=[\\s,]|$)`, "gi");
  const cleaned = rawLine.replace(re, "").trimEnd();
  if (!present) return cleaned;
  return insertBeforeBlockRef(cleaned, `#${tag}`);
}
