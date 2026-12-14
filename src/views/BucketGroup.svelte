<script lang="ts">
  import { onMount, onDestroy, createEventDispatcher } from "svelte";
  import Sortable from "sortablejs";
  import TaskItem from "./TaskItem.svelte";
  import type { TaskRecord, TextDisplay } from "../core/TaskParser";
  import type { BucketConfig, PriorityDisplay } from "../settings";
  import type { BucketGroup as BucketGroupData } from "../core/BucketManager";
  import { TO_REVIEW_ID } from "../core/BucketManager";
  import type { DueStatus } from "../core/DueStatus";
  import type { WaitingInfo } from "../core/Waiting";
  import { isInsertionAllowed } from "../core/DragConstraints";
  import type { BucketTree } from "../core/DragConstraints";
  import { sortableOptions } from "../core/DragZone";
  import type { DragZone } from "../core/DragZone";
  import type { Indicator } from "../core/plan/PlanIndicators";
  import { headerDrop, headerDragOver as anyHeaderDragOver, isDragging } from "./dragState";

  export let bucketId: string;
  export let name: string;
  export let emoji: string = "";
  export let tasks: TaskRecord[];
  export let dueStatuses: Record<string, DueStatus> = {};
  /** Why each open task here can't be done yet, keyed by task id. */
  export let waiting: Record<string, WaitingInfo> = {};
  export let showDueFlags: boolean = true;
  export let priorityDisplay: PriorityDisplay = "all";
  export let showRecurrenceBadge: boolean = true;
  export let openLinksOnClick: boolean = true;
  export let textDisplay: TextDisplay;
  export let showTasksFieldsInPopover: boolean = true;
  /** Which date field auto-placed each task here, keyed by task id. */
  export let autoPlacedFrom: Record<string, "due" | "scheduled"> = {};
  /** For tasks filed later than their planning date warrants: where they belong. */
  export let misfiledIn: Record<string, BucketConfig> = {};
  /** Task id → the bucket it is pinned to. Vault-wide, not per-group. */
  export let pinnedIn: Map<string, BucketConfig> = new Map();
  export let agedCompletedTaskIds: string[] = [];
  export let quickMoveTargets: BucketConfig[];
  export let showCompletedUntilMidnight: boolean = true;
  export let allTasksMap: Map<string, TaskRecord> = new Map();
  export let taskBucketMap: Map<string, string> = new Map();
  export let bucketGroups: BucketGroupData[] = [];
  /** Where on a row a drag starts. */
  export let zone: DragZone = { kind: "row" };
  /** Peek and Apply: nothing here can be dragged, ticked or moved. */
  export let readOnly: boolean = false;
  /** Plan mode's marks for the tasks it moved, keyed by task id. */
  export let indicators: Record<string, Indicator> = {};
  /** Task id → its popover's lines about what the plan changed. */
  export let planNotes: Record<string, string[]> = {};
  /** Plan mode's open-task count change for this bucket, or null when it has none. */
  export let delta: { from: number; to: number } | null = null;
  /** During the Apply animation: which marked rows still show their arrow and which their ✓. */
  export let applyMarks: Record<string, "arrow" | "check"> = {};

  const dispatch = createEventDispatcher<{
    move: { task: TaskRecord; targetBucketId: string | null };
    toggle: { task: TaskRecord };
    navigate: { task: TaskRecord };
    openLink: { task: TaskRecord; target: string; external: boolean; newTab: boolean };
    openTag: { task: TaskRecord; tag: string };
    drop: {
      taskId: string;
      sourceBucketId: string;
      targetBucketId: string;
      orderedTaskIds: string[] | null;
    };
    reorder: { bucketId: string; orderedTaskIds: string[] };
    dismiss: { task: TaskRecord };
    toggleCollapsed: null;
  }>();

  export let collapsed = false;
  let headerDragOver = false;
  let taskListEl: HTMLElement;
  let sortable: Sortable;

  // A settings change reaches a list that is already mounted. Written straight
  // onto options: sortable.option(name, undefined) only reads, so it can't clear.
  $: if (sortable) {
    Object.assign(sortable.options, sortableOptions(zone, taskListEl));
  }

  $: if (sortable) sortable.option("disabled", readOnly);

  $: agedSet = new Set(agedCompletedTaskIds);
  $: visibleTasks = tasks.filter((t) => {
    if (!t.isCompleted) return true;
    if (!showCompletedUntilMidnight) return false;
    return !agedSet.has(t.id);
  });
  $: visibleIds = new Set(visibleTasks.map((t) => t.id));
  $: activeCount = tasks.filter((t) => !t.isCompleted).length;
  $: totalCount = visibleTasks.length;

  function toggleCollapsed() {
    dispatch("toggleCollapsed");
  }

  function handleHeaderDragEnter(e: DragEvent) {
    if (!collapsed || bucketId === TO_REVIEW_ID) return;
    e.preventDefault();
    headerDragOver = true;
    anyHeaderDragOver.set(true);
  }

  function handleHeaderDragOver(e: DragEvent) {
    if (!collapsed || bucketId === TO_REVIEW_ID) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  }

  function handleHeaderDragLeave(e: DragEvent) {
    if (!collapsed || bucketId === TO_REVIEW_ID) return;
    headerDragOver = false;
    anyHeaderDragOver.set(false);
  }

  function handleHeaderDrop(e: DragEvent) {
    if (!collapsed || bucketId === TO_REVIEW_ID || readOnly) return;
    e.preventDefault();
    headerDragOver = false;
    anyHeaderDragOver.set(false);
    const dragged = Sortable.dragged;
    if (!dragged) return;
    const taskId = dragged.dataset.taskId ?? "";
    // The bucket the drag started in. The row's current parent may be a list it
    // only crossed on the way here.
    const sourceBucketId = Sortable.active?.el.dataset.bucketId ?? "";
    if (!taskId || sourceBucketId === bucketId) return;
    headerDrop.taskId = taskId;
    dispatch("drop", { taskId, sourceBucketId, targetBucketId: bucketId, orderedTaskIds: null });
  }

  /** IDs of all descendants of task that are currently in this bucket. */
  function getDescendantIdsInBucket(task: TaskRecord): Set<string> {
    const result = new Set<string>();
    const queue = [...task.childIds];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (taskBucketMap.get(id) === bucketId) {
        result.add(id);
        const child = allTasksMap.get(id);
        if (child) queue.push(...child.childIds);
      }
    }
    return result;
  }

  /** Same as getDescendantIdsInBucket, but scoped to an arbitrary bucket ID
   * rather than this component's own bucketId — needed because onMove's
   * Constraint 2 must check descendants in the DROP TARGET bucket, which
   * during a cross-bucket drag is not this component's bucketId (onMove
   * fires on the source sortable; see the targetBucket comment below). */
  function getDescendantIdsInBucketId(task: TaskRecord, targetBucketId: string): Set<string> {
    const result = new Set<string>();
    const queue = [...task.childIds];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (taskBucketMap.get(id) === targetBucketId) {
        result.add(id);
        const child = allTasksMap.get(id);
        if (child) queue.push(...child.childIds);
      }
    }
    return result;
  }

  /**
   * A drag only ever moves the one row you grabbed — a dragged parent's
   * same-bucket children are still sitting wherever they physically were.
   * This moves them (preserving their own relative order) to immediately
   * after draggedId in the raw captured order, so same-bucket drags are
   * correct at the moment of capture rather than relying on a later
   * render-time pass. For a cross-bucket drop this can only catch children
   * that already independently lived in the target bucket — an
   * auto-inheriting child isn't part of orderedIds yet at all, since it
   * only appears in this bucket after the file write is reindexed.
   */
  function reattachDescendants(orderedIds: string[], draggedId: string): string[] {
    const draggedTask = allTasksMap.get(draggedId);
    if (!draggedTask) return orderedIds;
    const descIds = getDescendantIdsInBucket(draggedTask);
    if (descIds.size === 0) return orderedIds;

    const descendantsInOrder = orderedIds.filter((id) => descIds.has(id));
    const result: string[] = [];
    for (const id of orderedIds) {
      if (descIds.has(id)) continue;
      result.push(id);
      if (id === draggedId) result.push(...descendantsInOrder);
    }
    return result;
  }

  onMount(() => {
    if (!taskListEl) return;
    sortable = Sortable.create(taskListEl, {
      group: { name: "gtd-tasks", put: bucketId !== TO_REVIEW_ID },
      animation: 150,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      dataIdAttr: "data-task-id",
      ...sortableOptions(zone, taskListEl),
      onStart() {
        headerDrop.taskId = null;
        isDragging.set(true);
      },
      onEnd() {
        anyHeaderDragOver.set(false);
        isDragging.set(false);
      },
      onMove(evt) {
        const draggedId = evt.dragged.dataset.taskId ?? "";
        const relatedId = (evt.related as HTMLElement).dataset.taskId ?? "";
        const draggedTask = allTasksMap.get(draggedId);
        if (!draggedTask) return true;

        const isCrossBucket = evt.to !== evt.from;

        // For cross-bucket drags, onMove fires on the SOURCE sortable, so our
        // `visibleTasks` is from the wrong bucket. Read the target's task order
        // from its DOM children instead (excluding the dragged ghost element).
        const currentIds = isCrossBucket
          ? Array.from(evt.to.children)
              .map((el) => (el as HTMLElement).dataset.taskId ?? "")
              .filter((id) => id && id !== draggedId)
          : visibleTasks.map((t) => t.id).filter((id) => id !== draggedId);

        const relatedIdx = currentIds.indexOf(relatedId);
        if (relatedIdx === -1) return true;

        const insertIdx = (evt.willInsertAfter ?? false) ? relatedIdx + 1 : relatedIdx;
        const beforeId = insertIdx > 0 ? currentIds[insertIdx - 1] : null;
        const afterId = insertIdx < currentIds.length ? currentIds[insertIdx] : null;

        // For cross-bucket drags the target bucket ID comes from the DOM container.
        const targetBucket = isCrossBucket
          ? (evt.to as HTMLElement).dataset.bucketId ?? bucketId
          : bucketId;

        // Constraint 1 (cross- and same-bucket): the insertion point must not
        // split another task's contiguous block. Evaluated against the TARGET
        // bucket's tree — see isInsertionAllowed for the rule itself.
        const targetTree: BucketTree = {
          allTasks: allTasksMap,
          taskBucket: taskBucketMap,
          bucketId: targetBucket,
        };
        if (!isInsertionAllowed(draggedId, beforeId, afterId, targetTree)) return false;

        // Constraint 2: A subtask can't be placed above its parent, and must stay within
        // its group's contiguous range — checked against the TARGET bucket (not this
        // component's own bucketId, which during a cross-bucket drag is the SOURCE), so
        // this applies whether the parent already lives in the target bucket via a
        // same-bucket reorder or a cross-bucket drop. (A dragged PARENT has no
        // equivalent restriction here — onAdd/onUpdate above already reattach a moved
        // parent's same-bucket children to follow it wherever it's dropped, and
        // BucketManager's regroupByHierarchy is a render-time backstop for the rest —
        // so the parent is free to move to any top-level position, just never literally
        // in between its own children per Constraint 1 above.)
        const parentId = draggedTask.parentId;
        if (parentId && taskBucketMap.get(parentId) === targetBucket) {
          const parentIdx = currentIds.indexOf(parentId);
          if (parentIdx !== -1 && insertIdx <= parentIdx) return false;

          const parentTask = allTasksMap.get(parentId);
          if (parentTask) {
            const groupIds = getDescendantIdsInBucketId(parentTask, targetBucket);
            groupIds.add(parentId);
            let lastGroupIdx = -1;
            for (let i = 0; i < currentIds.length; i++) {
              if (groupIds.has(currentIds[i])) lastGroupIdx = i;
            }
            if (lastGroupIdx !== -1 && insertIdx > lastGroupIdx + 1) return false;
          }
        }

        return true;
      },
      onAdd(evt) {
        const taskId = evt.item.dataset.taskId ?? "";
        const sourceBucketId = evt.from.dataset.bucketId ?? "";
        const rawOrderedTaskIds = Array.from(evt.to.children)
          .map((el) => (el as HTMLElement).dataset.taskId ?? "")
          .filter(Boolean);
        const orderedTaskIds = reattachDescendants(rawOrderedTaskIds, taskId);
        // SortableJS already moved evt.item into evt.to's DOM at the drop
        // position (that's what triggered onAdd) — read it above, then
        // revert the manual DOM move so Svelte's keyed {#each} in the
        // *source* bucket doesn't lose track of a node it still thinks it
        // owns. The real re-render happens once the drop/reorder handlers
        // persist the new order and the store refreshes.
        //
        // It has to go back to its exact old index, not just the old
        // container: if the move is abandoned (the move-children dialog is
        // cancelled, or the write aborts), the source bucket's task list never
        // changes, so its keyed {#each} has nothing to update and will NEVER
        // repair this node — reindexing on a later file edit doesn't help
        // either, since the keys are still in the same order. Whatever
        // position it is left in is the position it keeps. evt.item is in
        // evt.to right now, so evt.from's indices are unshifted and oldIndex
        // addresses the node that follows it directly.
        evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex ?? 0] ?? null);
        if (headerDrop.taskId === taskId) {
          headerDrop.taskId = null;
          return;
        }
        dispatch("drop", { taskId, sourceBucketId, targetBucketId: bucketId, orderedTaskIds });
      },
      onUpdate(evt) {
        const taskId = evt.item.dataset.taskId ?? "";
        const rawOrderedTaskIds = Array.from(evt.to.children)
          .map((el) => (el as HTMLElement).dataset.taskId ?? "")
          .filter(Boolean);
        const orderedTaskIds = reattachDescendants(rawOrderedTaskIds, taskId);
        // Put the node back where it started and let the re-render place it,
        // for the same reason onAdd does — Svelte's keyed {#each} still thinks
        // it owns this node at its old position. evt.item must be DETACHED
        // before indexing the siblings: it is still among evt.from.children
        // here, so on an upward move (new index < old) everything it jumped
        // over has shifted right and children[oldIndex] is the node that was at
        // oldIndex - 1, landing the item one slot short of home. That silently
        // sticks whenever the re-render produces the order Svelte already had —
        // e.g. regroupByHierarchy normalising a drop back — leaving the node
        // visibly misplaced and creeping one more slot per repeat drag.
        evt.item.remove();
        evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex ?? 0] ?? null);
        // A drag that passed its own siblings on the way to a collapsed header
        // ends in a header drop, not a reorder.
        if (headerDrop.taskId === taskId) {
          headerDrop.taskId = null;
          return;
        }
        dispatch("reorder", { bucketId, orderedTaskIds });
      },
    });
  });

  onDestroy(() => {
    sortable?.destroy();
  });
</script>

<div class="gtd-bucket" data-bucket-id={bucketId}>
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div
    class="gtd-bucket-header"
    class:collapsed
    class:drag-over={headerDragOver}
    on:click={toggleCollapsed}
    on:dragenter={handleHeaderDragEnter}
    on:dragover={handleHeaderDragOver}
    on:dragleave={handleHeaderDragLeave}
    on:drop={handleHeaderDrop}
  >
    <span class="gtd-collapse-icon">{collapsed ? "▶" : "▼"}</span>
    {#if emoji}
      <span class="gtd-bucket-emoji">{emoji}</span>
    {/if}
    <span class="gtd-bucket-name">{name}</span>
    <span class="gtd-bucket-count">
      {#if delta}
        {delta.from} → {delta.to}
      {:else if activeCount < totalCount}
        {activeCount}/{totalCount}
      {:else}
        {totalCount}
      {/if}
    </span>
  </div>

  <div
    class="gtd-bucket-tasks"
    class:collapsed
    bind:this={taskListEl}
    data-bucket-id={bucketId}
  >
    {#if !collapsed}
      {#each visibleTasks as task (task.id)}
        <TaskItem
          {task}
          {quickMoveTargets}
          dueStatus={dueStatuses[task.id] ?? null}
          waiting={waiting[task.id] ?? null}
          {showDueFlags}
          {priorityDisplay}
          {showRecurrenceBadge}
          {openLinksOnClick}
          {textDisplay}
          {showTasksFieldsInPopover}
          autoPlacedFrom={task.isCompleted ? null : autoPlacedFrom[task.id] ?? null}
          misfiledIn={misfiledIn[task.id] ?? null}
          pinnedIn={pinnedIn.get(task.id) ?? null}
          showCompleted={task.isCompleted}
          {allTasksMap}
          {taskBucketMap}
          {visibleIds}
          {bucketGroups}
          currentBucketId={bucketId}
          {zone}
          {readOnly}
          indicator={indicators[task.id] ?? null}
          planNotes={planNotes[task.id] ?? []}
          applyMark={applyMarks[task.id] ?? null}
          on:move={(e) => dispatch("move", e.detail)}
          on:toggle={(e) => dispatch("toggle", e.detail)}
          on:navigate={(e) => dispatch("navigate", e.detail)}
          on:openLink={(e) => dispatch("openLink", e.detail)}
          on:openTag={(e) => dispatch("openTag", e.detail)}
          on:dismiss={(e) => dispatch("dismiss", e.detail)}
        />
      {/each}
    {/if}
  </div>
</div>

<style>
  .gtd-collapse-icon {
    display: inline-block;
    width: 1em;
    height: 1em;
    text-align: center;
    line-height: 1;
    flex-shrink: 0;
  }

  .gtd-bucket-emoji {
    font-size: 14px;
    line-height: 1;
    flex-shrink: 0;
  }

  .gtd-bucket-header.collapsed > :global(*) {
    pointer-events: none;
  }

  .gtd-bucket-header.drag-over {
    background: var(--background-modifier-hover);
    outline: 2px dashed var(--interactive-accent);
    outline-offset: -2px;
  }

</style>
