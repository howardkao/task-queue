import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from 'firebase/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Run with firebase emulators:exec --only firestore --project demo-task-queue "npm --prefix frontend run test:rules" from the repo root.');
}

const env = await initializeTestEnvironment({
  projectId: 'demo-task-queue',
  firestore: { rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8') },
});

try {
  const ownerUid = 'notes-owner';
  const otherUid = 'notes-other';
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([ownerUid, otherUid].map(uid => setDoc(doc(db, 'users', uid), { householdId: 'same-household' })));
  });

  const owner = env.authenticatedContext(ownerUid).firestore();
  const other = env.authenticatedContext(otherUid).firestore();
  const guest = env.unauthenticatedContext().firestore();
  const entries = db => collection(db, 'dayNotes', ownerUid, 'entries');
  const date = '2026-12-09';
  const forDate = db => query(entries(db), where('date', '==', date));
  const entry = (overrides = {}) => ({
    ownerUid, date, at: serverTimestamp(), kind: 'note', text: 'Started the draft.', ...overrides,
  });

  const note = doc(entries(owner));
  await assertSucceeds(setDoc(note, entry()));
  const saved = await assertSucceeds(getDoc(note));
  assert.equal(saved.data().text, 'Started the draft.');
  assert.ok(saved.data().at instanceof Timestamp);
  const action = doc(entries(owner));
  await assertSucceeds(setDoc(action, entry({ kind: 'done', taskId: 'task-1', text: 'x'.repeat(2000) })));
  assert.ok((await assertSucceeds(getDocs(forDate(owner)))).docs.some(snapshot => snapshot.id === note.id));

  await assertFails(getDoc(doc(entries(other), note.id)));
  await assertFails(getDocs(forDate(other)));
  await assertFails(setDoc(doc(entries(other)), entry({ ownerUid: otherUid })));
  await assertFails(setDoc(doc(entries(other)), entry()));
  await assertFails(getDoc(doc(entries(guest), note.id)));
  await assertFails(setDoc(doc(entries(guest)), entry()));

  for (const invalid of [
    { kind: 'other' },
    { text: 'x'.repeat(2001) },
    { extra: true },
    { ownerUid: otherUid },
    { date: '2026-12-9' },
    { at: Timestamp.fromMillis(0) },
    { taskId: 42 },
  ]) {
    await assertFails(setDoc(doc(entries(owner)), entry(invalid)));
  }

  await assertFails(updateDoc(note, { text: 'Revised.' }));
  await assertFails(setDoc(note, entry()));
  await assertFails(deleteDoc(note));
  console.log('Day notes Firestore rules passed.');
} finally {
  await env.cleanup();
}
