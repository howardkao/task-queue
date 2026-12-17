import type { Task } from '../types';
import { getTaskResponsibleUids, isSharedTask } from '../taskPolicy';

const FAMILY_CTX = { familyVisible: true as const };

/** Rich hover copy for the collapsed sharing control (family-visible parent only). */
export function taskSharingHoverSummary(
  task: Task,
  viewerUid: string,
): string {
  const shared = isSharedTask(task, FAMILY_CTX);
  const responsible = getTaskResponsibleUids(task);
  const creator = task.creatorUid || task.ownerUid || '';

  if (!shared) {
    return [
      'Private to the creator.',
      'This task is hidden from the family list. Responsibility is implicit (the creator).',
      creator && viewerUid === creator
        ? 'Tap to open sharing options.'
        : 'Only the creator can change whether the family sees this task.',
    ].join(' ');
  }

  if (responsible.length === 0) {
    return [
      'Shared with family — unclaimed.',
      'Anyone in the family can see it. No one has said they are responsible yet.',
      'Tap to claim responsibility or change sharing (if you are the creator).',
    ].join(' ');
  }

  const youClaimed = viewerUid && responsible.includes(viewerUid);
  if (youClaimed && responsible.length === 1) {
    return [
      'Shared with family — you are responsible.',
      'Tap to release responsibility or change sharing (if you are the creator).',
    ].join(' ');
  }

  if (youClaimed) {
    return [
      'Shared with family — you are among those responsible.',
      'Tap to adjust your responsibility or change sharing (if you are the creator).',
    ].join(' ');
  }

  return [
    'Shared with family — someone else has claimed responsibility.',
    'Tap to claim if you are also helping, or to view options.',
  ].join(' ');
}
