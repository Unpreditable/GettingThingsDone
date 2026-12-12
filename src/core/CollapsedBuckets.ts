/**
 * Which buckets the panel shows collapsed, kept per device in the vault's
 * local storage, so it is never synced and a click never writes data.json.
 */
export const COLLAPSED_STORAGE_KEY = "gtd-tasks-collapsed";

/** The collapsed bucket IDs in what local storage returned. */
export function readCollapsed(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === "string");
}

/** The list after a click on bucketId's header, keeping only buckets in bucketIds. */
export function toggleCollapsed(collapsed: string[], bucketId: string, bucketIds: string[]): string[] {
  const existing = new Set(bucketIds);
  const kept = collapsed.filter((id) => existing.has(id) && id !== bucketId);
  return collapsed.includes(bucketId) ? kept : [...kept, bucketId];
}
