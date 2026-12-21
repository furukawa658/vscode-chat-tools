export interface SelectedBlockOperation<T> {
  blocks: T[];
  selection: Set<number>;
}

function frontMatterIndex<T>(blocks: readonly T[]): number {
  return blocks.findIndex((block) => typeof block === "object" && block !== null && "type" in block && block.type === "frontMatter");
}

export function normalizeBlockSelection(indexes: Iterable<number>, blockCount: number): Set<number> {
  return new Set([...indexes]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < blockCount)
    .sort((left, right) => left - right));
}

export function selectBlockRange(
  current: Iterable<number>,
  targetIndex: number,
  blockCount: number,
  anchorIndex = targetIndex,
): Set<number> {
  const validCurrent = normalizeBlockSelection(current, blockCount);
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= blockCount) return validCurrent;
  const validAnchor = Number.isInteger(anchorIndex) && anchorIndex >= 0 && anchorIndex < blockCount
    ? anchorIndex
    : targetIndex;
  const start = Math.min(validAnchor, targetIndex);
  const end = Math.max(validAnchor, targetIndex);
  return new Set(Array.from({ length: end - start + 1 }, (_, offset) => start + offset));
}

export function moveSelectedBlocks<T>(
  blocks: readonly T[],
  indexes: Iterable<number>,
  direction: -1 | 1,
): SelectedBlockOperation<T> {
  const selection = normalizeBlockSelection(indexes, blocks.length);
  if (selection.size === 0) return { blocks: [...blocks], selection };
  const selectedIndexes = [...selection];
  const firstIndex = selectedIndexes[0];
  if ((direction === -1 && firstIndex === 0) || (direction === 1 && selectedIndexes.at(-1) === blocks.length - 1)) {
    return { blocks: [...blocks], selection };
  }
  const selectedBlocks = selectedIndexes.map((index) => blocks[index]);
  const remainingBlocks = blocks.filter((_block, index) => !selection.has(index));
  const insertionIndex = Math.max(0, Math.min(remainingBlocks.length, firstIndex + direction));
  const nextBlocks = [
    ...remainingBlocks.slice(0, insertionIndex),
    ...selectedBlocks,
    ...remainingBlocks.slice(insertionIndex),
  ];
  if (frontMatterIndex(blocks) !== frontMatterIndex(nextBlocks)) return { blocks: [...blocks], selection };
  const nextSelection = new Set(selectedBlocks.map((_block, offset) => insertionIndex + offset));
  return { blocks: nextBlocks, selection: nextSelection };
}

export function duplicateSelectedBlocks<T>(
  blocks: readonly T[],
  indexes: Iterable<number>,
): SelectedBlockOperation<T> {
  const selection = normalizeBlockSelection(indexes, blocks.length);
  if (selection.size === 0 || [...selection].some((index) => frontMatterIndex([blocks[index]]) === 0)) {
    return { blocks: [...blocks], selection };
  }
  const nextBlocks: T[] = [];
  const nextSelection = new Set<number>();
  blocks.forEach((block, index) => {
    nextBlocks.push(block);
    if (selection.has(index)) {
      nextBlocks.push(structuredClone(block));
      nextSelection.add(nextBlocks.length - 1);
    }
  });
  return { blocks: nextBlocks, selection: nextSelection };
}

export function deleteSelectedBlocks<T>(
  blocks: readonly T[],
  indexes: Iterable<number>,
): SelectedBlockOperation<T> {
  const selection = normalizeBlockSelection(indexes, blocks.length);
  if (selection.size === 0) return { blocks: [...blocks], selection };
  const firstRemoved = Math.min(...selection);
  const nextBlocks = blocks.filter((_block, index) => !selection.has(index));
  if (nextBlocks.length === 0) return { blocks: nextBlocks, selection: new Set() };
  return { blocks: nextBlocks, selection: new Set([Math.min(firstRemoved, nextBlocks.length - 1)]) };
}

export function insertBlocksAfter<T>(
  blocks: readonly T[],
  insertedBlocks: readonly T[],
  afterIndex: number,
): SelectedBlockOperation<T> {
  const insertionIndex = Math.max(0, Math.min(blocks.length, Number.isInteger(afterIndex) ? afterIndex + 1 : blocks.length));
  const existingFrontMatter = frontMatterIndex(blocks);
  const insertedFrontMatter = frontMatterIndex(insertedBlocks);
  const contentBlocks = insertedBlocks.filter((block) => frontMatterIndex([block]) < 0);
  const canInsertFrontMatter = existingFrontMatter < 0 && insertionIndex === 0 && insertedFrontMatter >= 0;
  const acceptedBlocks = canInsertFrontMatter
    ? [structuredClone(insertedBlocks[insertedFrontMatter]), ...contentBlocks.map((block) => structuredClone(block))]
    : contentBlocks.map((block) => structuredClone(block));
  if (acceptedBlocks.length === 0) return { blocks: [...blocks], selection: normalizeBlockSelection([], blocks.length) };
  const nextBlocks = [
    ...blocks.slice(0, insertionIndex),
    ...acceptedBlocks,
    ...blocks.slice(insertionIndex),
  ];
  return {
    blocks: nextBlocks,
    selection: new Set(acceptedBlocks.map((_block, offset) => insertionIndex + offset)),
  };
}
