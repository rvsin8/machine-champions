import type { Design, Entry, Tournament } from '@/lib/game/model';

export type RoomEnvelope = {
  room?: Tournament;
  entry?: Entry;
  delta?: boolean;
  unchanged?: boolean;
  thumbnailsPartial?: boolean;
  clearedThumbnailIds?: string[];
  removedEntryIds?: string[];
  entryArchived?: boolean;
  revision?: number;
  serverTime?: number;
  maxEntries?: number;
};

/** Merge only a complete room or a room delta into the roster cursor.
 * A compact autosave can be newer than unseen edits by other competitors.
 * It must never advance the cursor used to fetch those edits.
 */
export function mergeRoomEnvelope(previous: Tournament | null, previousRevision: number, data: RoomEnvelope, previousEntryRevisions: Record<string, number> = {}): { room: Tournament | null; revision: number; entryRevisions: Record<string, number>; accepted: boolean } {
  const incoming = data.room;
  const revision = Number.isSafeInteger(data.revision) ? data.revision! : previousRevision;
  const sameRoom = incoming ? previous?.code === incoming.code : !!previous;
  const cleared = new Set(data.clearedThumbnailIds || []);
  const entryRevisions = sameRoom ? { ...previousEntryRevisions } : {};
  const unchanged = (accepted: boolean) => ({ room: previous, revision: previousRevision, entryRevisions, accepted });
  if (sameRoom && revision < previousRevision) return unchanged(false);
  if (data.unchanged) return unchanged(true);
  if (data.entry && previous) {
    const entry = data.entry;
    if ((entryRevisions[entry.id] ?? -1) > revision) return unchanged(false);
    entryRevisions[entry.id] = revision;
    return { room: { ...previous, entries: previous.entries.map(old => old.id === entry.id ? { ...entry, thumbnail: cleared.has(entry.id) ? undefined : entry.thumbnail ?? old.thumbnail } : old) }, revision: previousRevision, entryRevisions, accepted: true };
  }
  if (!incoming || typeof incoming.code !== 'string' || !Array.isArray(incoming.entries)) throw new Error('The room response was incomplete.');
  const oldEntries = new Map((sameRoom ? previous?.entries || [] : []).map(entry => [entry.id, entry]));
  const entries = incoming.entries.map(entry => {
    const old = oldEntries.get(entry.id);
    if (old && (entryRevisions[entry.id] ?? -1) > revision) return old;
    entryRevisions[entry.id] = revision;
    return { ...entry, ...(cleared.has(entry.id) ? { thumbnail: undefined } : data.thumbnailsPartial && entry.thumbnail === undefined && old?.thumbnail ? { thumbnail: old.thumbnail } : {}) };
  });
  if (data.delta) {
    if (!previous || !sameRoom) throw new Error('A complete room is needed before syncing changes.');
    for (const id of data.removedEntryIds || []) if ((entryRevisions[id] ?? -1) <= revision) { oldEntries.delete(id); delete entryRevisions[id]; }
    for (const entry of entries) oldEntries.set(entry.id, entry);
    return { room: { ...incoming, entries: [...oldEntries.values()] }, revision, entryRevisions, accepted: true };
  }
  const incomingIds = new Set(entries.map(entry => entry.id));
  for (const [id, old] of oldEntries) if (!incomingIds.has(id)) {
    if ((entryRevisions[id] ?? -1) > revision) entries.push(old);
    else delete entryRevisions[id];
  }
  return { room: { ...incoming, entries }, revision, entryRevisions, accepted: true };
}

/** Keep shared-room drafts portable without storing 100 thumbnails in localStorage. */
export function compactRoomForDevice(room: Tournament | null): Tournament | null {
  return room ? { ...room, entries: room.entries.map(({ thumbnail: _thumbnail, ...entry }) => ({ ...entry, results: entry.results.map(({ frames: _frames, ...result }) => result) })) } : null;
}

/** Hydration/opening an unchanged design must not send ready:false and undo its submission.
 * Check again when the queued request executes: an earlier save/Ready request may have
 * brought the room up to date while this debounce was waiting.
 */
export function sameAutosaveDesign(draft: Design, saved: Design): boolean {
  // The API trims names. Treating that normalization as a new edit would clear
  // Ready again after a device draft with a trailing space is rehydrated.
  if (draft.version !== saved.version || draft.name.trim() !== saved.name.trim() || draft.color !== saved.color || draft.power !== saved.power || draft.parts.length !== saved.parts.length) return false;
  return draft.parts.every((part,index) => {
    // Preserve authoring order: the legacy v1 solver deliberately retains its
    // original part order, even though v2 canonicalizes physical assembly.
    const previous = saved.parts[index];
    return part.id === previous.id && part.kind === previous.kind && part.rotation === previous.rotation && part.color === previous.color && part.position.every((coordinate, axis) => coordinate === previous.position[axis]);
  });
}

export function shouldAutosaveDesign(draft: Design, entry: Pick<Entry, 'design'> | null | undefined): boolean {
  return !!entry&&!sameAutosaveDesign(draft,entry.design);
}
