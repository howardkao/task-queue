type TaskSize = 'S' | 'M' | 'L';

const CLASSIFICATION_TO_SIZE: Record<string, TaskSize | null> = {
  boulder: 'L', rock: 'M', pebble: 'S', unclassified: null,
};

export function isUntriaged(task: { vital?: boolean | null }): boolean {
  return task.vital == null;
}

export function isTriaged(task: { vital?: boolean | null }): boolean {
  return !isUntriaged(task);
}

export function decodeTaskTriage(data: {
  vital?: boolean | null;
  size?: TaskSize | null;
  priority?: string;
  classification?: string;
}): { vital: boolean | null; size: TaskSize | null } {
  const size = data.size !== undefined ? data.size : (CLASSIFICATION_TO_SIZE[data.classification ?? 'unclassified'] ?? null);
  if (data.vital !== undefined) return { size, vital: data.vital };
  if (data.priority === 'high') return { size, vital: true };
  // Only size inferred from legacy classification implies Other.
  return { size, vital: data.size === undefined && size != null ? false : null };
}
