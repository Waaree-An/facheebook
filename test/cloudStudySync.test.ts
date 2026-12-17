import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StudyTip } from '../src/types';
import { syncStudyCollection } from '../src/utils/cloudStudySync';

class MemoryStorage {
  private readonly values = new Map<string, string>();

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

type CloudFixture = {
  id: string;
  payload: StudyTip | null;
  updated_at: string;
  deleted_at: string | null;
};

function createSupabaseFixture(cloudRows: CloudFixture[]) {
  const submittedRows: Array<Array<Record<string, unknown>>> = [];
  const client = {
    from: () => ({
      select: () => ({
        eq: async () => ({ data: cloudRows, error: null }),
      }),
      upsert: (rows: Array<Record<string, unknown>>) => {
        submittedRows.push(rows);
        return Promise.resolve({ error: null });
      },
    }),
  } as unknown as SupabaseClient;

  return { client, submittedRows };
}

function makeTip(overrides: Partial<StudyTip> = {}): StudyTip {
  return {
    id: 'tip-1',
    title: 'Active recall',
    authorName: 'Student',
    category: 'active_recall',
    content: 'Write what you remember, then check your notes.',
    tags: ['memory'],
    likes: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

test('does not upsert a cloud row that already matches the local item', async () => {
  storage.clear();
  const tip = makeTip();
  const updatedAt = tip.updatedAt ?? tip.createdAt;
  const { client, submittedRows } = createSupabaseFixture([{
    id: tip.id,
    payload: tip,
    updated_at: updatedAt,
    deleted_at: null,
  }]);

  const merged = await syncStudyCollection(client, 'user-1', 'study_tips', [tip]);

  assert.equal(submittedRows.length, 0);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, tip.id);
  assert.equal(merged[0].content, tip.content);
});

test('still upserts a local item that is newer than its cloud row', async () => {
  storage.clear();
  const localTip = makeTip({ content: 'Updated locally.', updatedAt: '2026-01-03T00:00:00.000Z' });
  const cloudTip = makeTip({ content: 'Older cloud version.', updatedAt: '2026-01-02T00:00:00.000Z' });
  const cloudUpdatedAt = cloudTip.updatedAt ?? cloudTip.createdAt;
  const { client, submittedRows } = createSupabaseFixture([{
    id: cloudTip.id,
    payload: cloudTip,
    updated_at: cloudUpdatedAt,
    deleted_at: null,
  }]);

  await syncStudyCollection(client, 'user-1', 'study_tips', [localTip]);

  assert.equal(submittedRows.length, 1);
  const submittedPayload = submittedRows[0][0].payload;
  assert.ok(submittedPayload && typeof submittedPayload === 'object' && 'content' in submittedPayload);
  assert.equal(submittedPayload.content, 'Updated locally.');
});

test('does not re-upsert a tombstone that is already synchronized', async () => {
  storage.clear();
  const deletedAt = '2026-01-04T00:00:00.000Z';
  storage.setItem(
    'fachee_sync_tombstones_user-1_study_tips',
    JSON.stringify({ 'tip-1': { deletedAt } }),
  );
  const { client, submittedRows } = createSupabaseFixture([{
    id: 'tip-1',
    payload: null,
    updated_at: deletedAt,
    deleted_at: deletedAt,
  }]);

  const merged = await syncStudyCollection(client, 'user-1', 'study_tips', []);

  assert.equal(submittedRows.length, 0);
  assert.deepEqual(merged, []);
});
