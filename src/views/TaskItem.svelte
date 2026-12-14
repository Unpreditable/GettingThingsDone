<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import type { TaskRecord, TaskPriority, TextSegment } from "../core/TaskParser";
  import { stripWikilinks, parseWikilinks, statusSymbol, shownText as textShown } from "../core/TaskParser";
  import type { TextDisplay } from "../core/TaskParser";
  import type { BucketConfig, PriorityDisplay } from "../settings";
  import type { BucketGroup as BucketGroupData } from "../core/BucketManager";
  import type { DueStatus } from "../core/DueStatus";
  import type { WaitingInfo } from "../core/Waiting";
  import { isDimmed } from "../core/Waiting";
  import { t } from "../i18n/i18n";
  import { isRecurring } from "../core/TaskOrder";
  import { isDragging } from "./dragState";
  import { formatTasksFields, PRIORITY_EMOJI } from "../core/TasksFieldText";
  import { placeRow } from "../core/RowPlacement";
  import { icon } from "./icon";
  import type { DragZone } from "../core/DragZone";
  import type { Indicator } from "../core/plan/PlanIndicators";
  import { indicatorMark } from "../core/plan/PlanNotes";

  export let task: TaskRecord;
  export let quickMoveTargets: BucketConfig[];
  export let dueStatus: DueStatus | null = null;
  export let showDueFlags: boolean = true;
  export let priorityDisplay: PriorityDisplay = "all";
  export let showRecurrenceBadge: boolean = true;
  export let openLinksOnClick: boolean = true;
  export let showTasksFieldsInPopover: boolean = true;
  /** Which date field placed this task, or null when it is pinned or dateless. */
  export let autoPlacedFrom: "due" | "scheduled" | null = null;
  /** Set when the task is filed later than its planning date warrants. */
  export let misfiledIn: BucketConfig | null = null;
  /** The bucket this task is pinned to, or null when it follows its dates. */
  export let pinnedIn: BucketConfig | null = null;
  /** Why this task can't be done yet, or null when nothing holds it back. */
  export let waiting: WaitingInfo | null = null;
  /** Which tags and filter strings the text shown leaves out. */
  export let textDisplay: TextDisplay;
  /** Where on the row a drag starts; a handle zone draws the grip or bar. */
  export let zone: DragZone = { kind: "row" };
  /** Peek and Apply: the row can be looked at and opened, not changed. */
  export let readOnly: boolean = false;
  /** How plan mode moved this task, or null when it did not. */
  export let indicator: Indicator | null = null;
  /** Lines about what the plan changed, shown first in the popover. */
  export let planNotes: string[] = [];
  /** During the Apply animation: the arrow still showing, or the ✓ it turned into. */
  export let applyMark: "arrow" | "check" | null = null;

  $: handle = zone.kind === "handle" ? zone : null;
  // A left handle takes the row's first 32px, so the checkbox starts after it.
  $: leftPad = 12 + (handle?.side === "left" ? 24 : 0);

  $: shownText = textShown(task, textDisplay);

  // Both can be true at once. The row has space for one signal, so the more
  // serious wins; the popover below carries both.
  $: showOverdueBadge = showDueFlags && dueStatus?.kind === "overdue";
  $: showMisfiledBadge = showDueFlags && misfiledIn !== null && !showOverdueBadge;
  // The row glyphs obey their settings; the popover always tells the truth,
  // so it is gated only by its own toggle.
  $: fieldRows = showTasksFieldsInPopover
    ? formatTasksFields(task, dueStatus, { autoPlacedFrom, pinnedIn, misfiledIn }, waiting, textDisplay)
    : [];
  // Unlike the due flags, not behind showDueFlags: the badge says why the row
  // is dimmed. Blocked wins, since a start date passes by itself and a blocker doesn't.
  $: dimmed = waiting !== null && isDimmed(waiting);
  $: waitingIcon = !dimmed ? null : waiting?.blockedBy.length ? "construction" : "snail";
  $: isRecurringTask = isRecurring(task);

  /** Levels each dropdown entry admits, highest first. */
  const PRIORITY_VISIBLE: Record<PriorityDisplay, TaskPriority[]> = {
    all: ["highest", "high", "medium", "low", "lowest"],
    "medium-up": ["highest", "high", "medium"],
    "high-up": ["highest", "high"],
    hidden: [],
  };
  $: priorityEmoji =
    task.priority && PRIORITY_VISIBLE[priorityDisplay].includes(task.priority)
      ? PRIORITY_EMOJI[task.priority]
      : null;
  /** True when the task is completed and visible until midnight. */
  export let showCompleted: boolean = false;
  export let allTasksMap: Map<string, TaskRecord> = new Map();
  export let taskBucketMap: Map<string, string> = new Map();
  /** Ids of the rows this bucket is rendering, which is not every task it holds. */
  export let visibleIds: ReadonlySet<string> = new Set();
  export let bucketGroups: BucketGroupData[] = [];
  export let currentBucketId: string = "";

  const dispatch = createEventDispatcher<{
    move: { task: TaskRecord; targetBucketId: string | null };
    toggle: { task: TaskRecord };
    navigate: { task: TaskRecord };
    openLink: { task: TaskRecord; target: string; external: boolean; newTab: boolean };
    openTag: { task: TaskRecord; tag: string };
    dismiss: { task: TaskRecord };
  }>();

  $: indicatorLabel = indicator ? indicatorMark(indicator) : null;

  $: placement = placeRow(task, {
    allTasks: allTasksMap,
    taskBucket: taskBucketMap,
    bucketId: currentBucketId,
    visibleIds,
  });
  $: visualIndentLevel = placement.indentLevel;
  $: showParentArrow = placement.detachedParent;

  $: parentTask = task.parentId ? allTasksMap.get(task.parentId) ?? null : null;
  $: parentBucketId = task.parentId ? (taskBucketMap.get(task.parentId) ?? null) : null;
  $: parentBucketName = (() => {
    if (!parentBucketId) return null;
    const group = bucketGroups.find((g) => g.bucketId === parentBucketId);
    return group ? `${group.emoji} ${group.name}` : null;
  })();
  // Each case is a whole sentence of its own rather than a stem plus a clause:
  // the parenthetical cannot be translated apart from what it qualifies.
  $: parentLine = (() => {
    if (!parentTask) return null;
    const text = stripWikilinks(textShown(parentTask, textDisplay));
    if (parentBucketId !== currentBucketId && parentBucketName) {
      return t("task.subtaskOfInBucket", { text, bucket: parentBucketName });
    }
    if (parentTask.isCompleted) return t("task.subtaskOfCompleted", { text });
    return t("task.subtaskOf", { text });
  })();

  $: activeDescendantCount = (() => {
    if (task.childIds.length === 0) return 0;
    let count = 0;
    const queue = [...task.childIds];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const child = allTasksMap.get(id);
      if (child) {
        if (!child.isCompleted) count++;
        queue.push(...child.childIds);
      }
    }
    return count;
  })();

  $: showPopover = showTooltip;
  // A drag reflows sibling rows under the still-stationary cursor (possibly
  // in a different bucket, for a cross-bucket drag), which fires a genuine
  // mouseenter on whichever row lands there. Cancel/hide immediately so that
  // reflow can't pop up this task's tooltip mid-drag.
  $: if ($isDragging) {
    clearTimeout(tooltipTimer);
    showTooltip = false;
  }
  $: sourceFile = task.filePath.split("/").pop() ?? task.filePath;
  $: displayLineNumber = task.lineNumber + 1;

  let showTooltip = false;
  let tooltipTimer: ReturnType<typeof setTimeout>;

  function onMouseEnter() {
    if ($isDragging) return;
    tooltipTimer = setTimeout(() => (showTooltip = true), 800);
  }

  function onMouseLeave() {
    clearTimeout(tooltipTimer);
    showTooltip = false;
  }

  // Hides on mousedown, not just via the isDragging store reactive block:
  // a drag's native drag-image is a DOM snapshot taken essentially at
  // dragstart, which fires shortly after mousedown but before SortableJS's
  // onStart callback runs. If the tooltip was already visible, it would
  // still be in the DOM at snapshot time and get dragged along (faint,
  // since browsers render native drag images at reduced opacity) unless
  // it's already gone by mousedown.
  function onMouseDown() {
    clearTimeout(tooltipTimer);
    showTooltip = false;
  }

  // Mirrors how Obsidian renders a task in a note, so theme rules keyed on
  // `data-task` and `is-checked` style this row too: any symbol but a space
  // is checked, whether or not it closes the task.
  $: symbol = statusSymbol(task.rawLine);
  $: checkboxChecked = symbol !== " ";

  /**
   * The file is the source of truth, so undo the browser's own optimistic
   * flip and let the re-render after the write set the real state. Without
   * this the DOM can keep a tick Svelte never clears: `checked` is one-way,
   * so if this row is reused for a task whose checkbox state is unchanged
   * (a 🔁 recurrence puts a NEW open occurrence on the completed task's
   * line), Svelte sees no value change and leaves the user's tick in place.
   */
  function onCheckboxChange(e: Event) {
    (e.currentTarget as HTMLInputElement).checked = checkboxChecked;
    if (readOnly) return;
    dispatch("toggle", { task });
  }

  function onTextClick(e: MouseEvent) {
    e.stopPropagation();
    dispatch("navigate", { task });
  }

  function onLinkClick(e: MouseEvent, seg: TextSegment) {
    if (seg.target === undefined) return;
    e.stopPropagation();
    dispatch("openLink", {
      task,
      target: seg.target,
      external: seg.external ?? false,
      newTab: e.ctrlKey || e.metaKey,
    });
  }

  function onTagClick(e: MouseEvent, tag: string) {
    e.stopPropagation();
    dispatch("openTag", { task, tag });
  }

  function onMoveClick(e: MouseEvent, bucketId: string | null) {
    e.stopPropagation();
    dispatch("move", { task, targetBucketId: bucketId });
  }

  function onDismissClick(e: MouseEvent) {
    e.stopPropagation();
    dispatch("dismiss", { task });
  }

  function onContextMenu(e: MouseEvent) {
    e.preventDefault();
    if (readOnly) return;
    dispatch("move", { task, targetBucketId: "__context_menu__" });
  }
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div
  class="gtd-task task-list-item"
  class:is-checked={checkboxChecked}
  class:is-completed={task.isCompleted && showCompleted}
  class:is-waiting={dimmed}
  data-task={symbol}
  class:has-left-handle={handle?.side === "left"}
  class:has-right-handle={handle?.side === "right"}
  style="padding-left: {leftPad + visualIndentLevel * 16}px"
  on:mouseenter={onMouseEnter}
  on:mouseleave={onMouseLeave}
  on:mousedown={onMouseDown}
  on:contextmenu={onContextMenu}
  data-task-id={task.id}
  data-file-path={task.filePath}
  data-line-number={task.lineNumber}
>
  {#if handle?.side === "left"}
    <span class="gtd-drag-handle is-left" class:is-bar={handle.look === "bar"}>
      {#if handle.look === "grip"}<span class="gtd-drag-grip" use:icon={"grip-vertical"}></span>{/if}
    </span>
  {/if}

  <input
    type="checkbox"
    class="gtd-task-checkbox task-list-item-checkbox"
    data-task={symbol}
    checked={checkboxChecked}
    disabled={readOnly}
    on:change={onCheckboxChange}
  />

  <!-- Flags lead: they are the reason to look at this row at all, whereas
       priority and recurrence are standing attributes of the task. -->
  {#if showOverdueBadge}
    <span class="gtd-overdue-badge" use:icon={"alert-triangle"}></span>
  {/if}

  {#if showMisfiledBadge}
    <span class="gtd-misfiled-badge" use:icon={"flag"}></span>
  {/if}

  {#if waitingIcon}
    <span class="gtd-waiting-badge" use:icon={waitingIcon}></span>
  {/if}

  {#if priorityEmoji}
    <span class="gtd-priority-badge">{priorityEmoji}</span>
  {/if}

  {#if isRecurringTask && showRecurrenceBadge}
    <span class="gtd-recurring-badge">🔁</span>
  {/if}

  {#if showParentArrow}
    <span class="gtd-parent-badge">↖</span>
  {/if}

  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <span
    class="gtd-task-text"
    on:click={onTextClick}
  >
    {#if shownText}
      {#each parseWikilinks(shownText) as seg}
        {#if seg.type === "tag"}{#if openLinksOnClick}<!-- svelte-ignore a11y-no-static-element-interactions a11y-missing-attribute --><a
            class="tag is-clickable"
            on:click={(e) => onTagClick(e, seg.content)}>{seg.content}</a
          >{:else}<!-- svelte-ignore a11y-missing-attribute --><a class="tag">{seg.content}</a>{/if}
        {:else if openLinksOnClick && seg.target !== undefined}<!-- svelte-ignore a11y-no-static-element-interactions --><span
            class="gtd-md-link is-clickable"
            on:click={(e) => onLinkClick(e, seg)}>{seg.content}</span
        >{:else if seg.type === "mdlink"}<span class="gtd-md-link">{seg.content}</span
        >{:else if seg.type === "wikilink" || seg.type === "bold"}<strong>{seg.content}</strong
        >{:else if seg.type === "italic"}<em>{seg.content}</em
        >{:else if seg.type === "strike"}<s>{seg.content}</s
        >{:else if seg.type === "code"}<code class="gtd-inline-code">{seg.content}</code
        >{:else if seg.type === "highlight"}<mark class="gtd-highlight">{seg.content}</mark
        >{:else}{seg.content}{/if}
      {/each}
    {:else}{t("task.emptyTask")}{/if}
  </span>

  {#if indicatorLabel}
    <span
      class="gtd-plan-indicator"
      class:is-checked={applyMark === "check"}
      data-plan-indicator={indicator?.kind}
    >
      <span class="gtd-plan-arrow">{indicatorLabel}</span>
      {#if applyMark !== null}<span class="gtd-plan-check">✓</span>{/if}
    </span>
  {/if}

  {#if activeDescendantCount > 0}
    <span class="gtd-subtask-badge">({activeDescendantCount})</span>
  {/if}

  {#if showPopover}
    <div class="gtd-tooltip">
      {#if planNotes.length > 0}
        <div class="gtd-tooltip-fields gtd-tooltip-plan">
          {#each planNotes as note}
            <div class="gtd-tooltip-field">
              <span class="gtd-tooltip-field-emoji" use:icon={"pencil-ruler"}></span>
              <span class="gtd-tooltip-field-text">{note}</span>
            </div>
          {/each}
        </div>
        <hr class="gtd-tooltip-divider" />
      {/if}
      {#if showParentArrow}
        <div class="gtd-tooltip-parent">{parentLine ?? t("task.subtaskTooltip")}</div>
        <hr class="gtd-tooltip-divider" />
      {/if}
      {#if fieldRows.length > 0}
        <div class="gtd-tooltip-fields">
          {#each fieldRows as row}
            <div class="gtd-tooltip-field">
              {#if row.icon}
                <span
                  class="gtd-tooltip-field-emoji"
                  class:is-overdue={row.tone === "overdue"}
                  class:is-misfiled={row.tone === "misfiled"}
                  use:icon={row.icon}
                ></span>
              {:else}
                <span class="gtd-tooltip-field-emoji">{row.emoji}</span>
              {/if}
              <span class="gtd-tooltip-field-text" class:is-truncated={row.truncate}>{row.text}</span>
              {#if row.marker}
                <span
                  class="gtd-tooltip-field-marker"
                  aria-label={t("task.autoPlacedMarker")}
                  use:icon={row.marker}
                ></span>
              {/if}
            </div>
          {/each}
        </div>
        <hr class="gtd-tooltip-divider" />
      {/if}
      {#if shownText.length > 40}
        <div class="gtd-tooltip-text">{stripWikilinks(shownText)}</div>
      {/if}
      {#if activeDescendantCount > 0}
        {#if shownText.length > 40}
          <hr class="gtd-tooltip-divider" />
        {/if}
        <div class="gtd-tooltip-subtask-header">{t("task.activeSubtasks", { count: activeDescendantCount })}</div>
      {/if}
      {#if shownText.length > 40 || activeDescendantCount > 0}
        <hr class="gtd-tooltip-divider" />
      {/if}
      <div class="gtd-tooltip-source">@ {sourceFile} (L{displayLineNumber})</div>
    </div>
  {/if}

  <div class="gtd-task-actions" class:is-read-only={readOnly}>
    {#if task.isCompleted && showCompleted}
      <button
        class="gtd-task-move-btn"
        disabled={readOnly}
        aria-label={t("task.dismiss")}
        on:click={onDismissClick}
      >🧹</button>
    {:else}
      {#each quickMoveTargets as bucket}
        <button
          class="gtd-task-move-btn"
          disabled={readOnly}
          aria-label={t("task.moveTo", { name: bucket.name })}
          on:click={(e) => onMoveClick(e, bucket.id)}
        >
          {bucket.emoji}
        </button>
      {/each}
    {/if}
  </div>

  {#if handle?.side === "right"}
    <span class="gtd-drag-handle is-right" class:is-bar={handle.look === "bar"}>
      {#if handle.look === "grip"}<span class="gtd-drag-grip" use:icon={"grip-vertical"}></span>{/if}
    </span>
  {/if}
</div>

<style>
  /* Sizing lives in styles.css: the injected SVG carries no Svelte scope class
     and is out of reach here. This block owns the span around it. */
  .gtd-overdue-badge,
  .gtd-misfiled-badge,
  .gtd-waiting-badge {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    font-size: 13px;
    line-height: 1;
    padding-right: 2px;
  }

  .gtd-overdue-badge {
    color: var(--gtd-flag-overdue);
  }

  .gtd-misfiled-badge {
    color: var(--gtd-flag-misfiled);
  }

  .gtd-waiting-badge {
    color: var(--text-muted);
  }

  .gtd-priority-badge {
    flex-shrink: 0;
    font-size: 13px;
    line-height: 1;
    padding-right: 2px;
    cursor: default;
  }

  .gtd-recurring-badge {
    flex-shrink: 0;
    font-size: 13px;
    line-height: 1;
    padding-right: 2px;
  }

  .gtd-parent-badge {
    flex-shrink: 0;
    font-size: 13px;
    line-height: 1;
    padding-right: 2px;
    color: var(--text-muted);
    cursor: default;
  }

  .gtd-plan-indicator {
    display: inline-grid;
    flex-shrink: 0;
    font-size: var(--font-ui-smaller);
    line-height: 1;
    padding-left: 4px;
    color: var(--text-accent);
    white-space: nowrap;
    cursor: default;
  }

  /* The arrow and its ✓ share one cell, so one fades into the other in place. */
  .gtd-plan-indicator > span {
    grid-area: 1 / 1;
    justify-self: center;
    transition: opacity 300ms ease;
  }

  span.gtd-plan-check {
    opacity: 0;
    color: var(--color-green);
  }

  .gtd-plan-indicator.is-checked > span.gtd-plan-arrow {
    opacity: 0;
  }

  .gtd-plan-indicator.is-checked > span.gtd-plan-check {
    opacity: 1;
  }

  :global(.gtd-applied-fading) .gtd-plan-indicator.is-checked > span.gtd-plan-check {
    opacity: 0;
    transition-duration: 200ms;
  }

  @media (prefers-reduced-motion: reduce) {
    .gtd-plan-indicator > span {
      transition: none;
    }
  }

  .gtd-subtask-badge {
    flex-shrink: 0;
    font-size: 11px;
    line-height: 1;
    padding-left: 4px;
    color: var(--text-muted);
    white-space: nowrap;
    cursor: default;
  }

  .gtd-tooltip {
    position: absolute;
    left: 12px;
    right: 12px;
    top: 100%;
    z-index: 100;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 4px;
    padding: 6px 8px;
    font-size: var(--font-ui-smaller);
    box-shadow: var(--shadow-s);
    pointer-events: none;
    word-break: break-word;
    white-space: normal;
  }

  .gtd-tooltip-text,
  .gtd-tooltip-parent {
    color: var(--text-normal);
  }

  div.gtd-tooltip-field {
    display: flex;
    gap: 4px;
    /* Centred, not baseline: an SVG has no baseline to align a glyph row
       against, and rows lead with either kind. */
    align-items: center;
    color: var(--text-normal);
  }

  /* min-width: 0 lets the flex item shrink below its text, so the ellipsis shows. */
  span.gtd-tooltip-field-text.is-truncated {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .gtd-tooltip-field-emoji {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    /* Fixed width so glyph rows and icon rows share one left rail. */
    width: 1.15em;
    height: 1.15em;
  }

  .gtd-tooltip-field-emoji.is-overdue {
    color: var(--gtd-flag-overdue);
  }

  .gtd-tooltip-field-emoji.is-misfiled {
    color: var(--gtd-flag-misfiled);
  }

  .gtd-tooltip-field-marker {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    --icon-size: 12px;
    color: var(--text-accent);
  }

  .gtd-tooltip-divider {
    border: none;
    border-top: 1px solid var(--background-modifier-border);
    margin: 5px 0;
  }

  .gtd-tooltip-subtask-header {
    color: var(--text-muted);
    font-weight: 600;
    margin-bottom: 2px;
  }

  .gtd-tooltip-source {
    color: var(--text-faint);
    opacity: 0.65;
  }



  :global(.gtd-task) {
    position: relative;
  }
</style>
