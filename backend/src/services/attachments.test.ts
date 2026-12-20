import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniffImageType, shouldPurge, nextClosedAt, PURGE_AFTER_CLOSED_MS } from './attachments';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-20T12:00:00Z');

test('sniffs png/jpeg/gif/webp by magic bytes, rejects svg and junk', () => {
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])), 'image/png');
  assert.equal(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffImageType(Buffer.from('GIF89a....')), 'image/gif');
  assert.equal(sniffImageType(Buffer.from('RIFFxxxxWEBP')), 'image/webp');
  assert.equal(sniffImageType(Buffer.from('<svg onload=alert(1)>')), null);
  assert.equal(sniffImageType(Buffer.from('not an image')), null);
  assert.equal(sniffImageType(Buffer.alloc(0)), null);
});

test('purges only 5+ days after close, both closed statuses', () => {
  const created = new Date(now.getTime() - 30 * DAY);
  for (const status of ['closed', 'closed_not_a_defect']) {
    assert.equal(shouldPurge({ status, closedAt: new Date(now.getTime() - 5 * DAY), createdAt: created }, now), true);
    assert.equal(shouldPurge({ status, closedAt: new Date(now.getTime() - 5 * DAY + 1000), createdAt: created }, now), false);
    assert.equal(shouldPurge({ status, closedAt: new Date(now.getTime() - 4 * DAY), createdAt: created }, now), false);
  }
});

test('reopened / non-closed tickets never purge', () => {
  const old = new Date(now.getTime() - 365 * DAY);
  for (const status of ['open', 'reopened', 'claimed', 'ready_for_retest', 'parked']) {
    assert.equal(shouldPurge({ status, closedAt: old, createdAt: old }, now), false);
  }
  assert.equal(shouldPurge({ status: 'closed', closedAt: null, createdAt: old }, now), false);
});

test('image uploaded after closure gets 5 days from upload', () => {
  const closedAt = new Date(now.getTime() - 30 * DAY);
  assert.equal(shouldPurge({ status: 'closed', closedAt, createdAt: now }, now), false);
  const later = new Date(now.getTime() + PURGE_AFTER_CLOSED_MS);
  assert.equal(shouldPurge({ status: 'closed', closedAt, createdAt: now }, later), true);
});

test('closedAt transitions: set on close, kept closed->not-a-defect, cleared on reopen', () => {
  assert.deepEqual(nextClosedAt('open', 'closed', null, now), now);
  assert.deepEqual(nextClosedAt('ready_for_retest', 'closed_not_a_defect', null, now), now);
  const first = new Date(now.getTime() - 2 * DAY);
  assert.deepEqual(nextClosedAt('closed', 'closed_not_a_defect', first, now), first);
  assert.equal(nextClosedAt('closed', 'reopened', first, now), null);
  assert.equal(nextClosedAt('closed', 'open', first, now), null);
  assert.equal(nextClosedAt('open', 'claimed', null, now), null);
});
