// From mcp-server, with the MCP server's Firebase environment:
// npx tsx scripts/migrate-untriaged-vital.ts [--apply]
import { decodeTaskTriage } from '@task-queue/shared';
import { db } from '../src/firestore.js';

function wasUntriaged(data: FirebaseFirestore.DocumentData): boolean {
  const { size, vital } = decodeTaskTriage(data);
  // The old decoder gave high priority precedence over an explicit vital value.
  const oldVital = data.priority === 'high' ? true : vital;
  return size == null || oldVital === null;
}

async function migrate(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    throw new Error('Usage: npx tsx scripts/migrate-untriaged-vital.ts [--apply]');
  }
  const apply = args[0] === '--apply';
  const snapshot = await db.collection('tasks').where('status', 'in', ['active', 'iceboxed']).get();
  const candidates = snapshot.docs.filter(doc => wasUntriaged(doc.data()));
  const pending = candidates.filter(doc => doc.get('vital') !== null);

  console.log(`${apply ? 'Apply' : 'Dry run'}: scanned ${snapshot.size} active or iceboxed tasks.`);
  console.log(`${candidates.length} untriaged under the old rule; ${candidates.length - pending.length} already have vital: null.`);
  console.log(`${pending.length} task(s) ${apply ? 'to update' : 'would be updated'}:`);
  for (const doc of pending) {
    console.log(`  [${doc.get('status')}] ${JSON.stringify(doc.get('title') ?? '')} (${doc.id})`);
  }
  if (!apply) return;

  let updated = 0;
  for (const doc of pending) {
    const wrote = await db.runTransaction(async transaction => {
      const data = (await transaction.get(doc.ref)).data();
      if (!data || (data.status !== 'active' && data.status !== 'iceboxed')) return false;
      if (data.vital === null || !wasUntriaged(data)) return false;
      transaction.update(doc.ref, { vital: null });
      return true;
    });
    if (wrote) updated++;
  }
  console.log(`Updated ${updated} task(s); skipped ${pending.length - updated} changed since scan.`);
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
