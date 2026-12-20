import { db } from '../db';
import { tickets, ticketAttachments, activityLog } from '../db/schema';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';

// Images live in Postgres (bytea): Railway container filesystems are ephemeral
// and there is no object-storage bucket configured for this service.
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_TICKET = 20;
export const PURGE_AFTER_CLOSED_MS = 5 * 24 * 60 * 60 * 1000;
export const CLOSED_STATUSES = ['closed', 'closed_not_a_defect'] as const;

export function isClosedStatus(status: string | null | undefined): boolean {
  return status === 'closed' || status === 'closed_not_a_defect';
}

/** closedAt for a status transition. Reopening (any non-closed status) clears
 *  it, which cancels a pending purge. closed -> closed_not_a_defect keeps the
 *  original close time so the 5-day clock does not restart. */
export function nextClosedAt(
  oldStatus: string | null | undefined,
  newStatus: string | null | undefined,
  oldClosedAt: Date | null | undefined,
  now: Date,
): Date | null {
  if (!isClosedStatus(newStatus)) return null;
  if (isClosedStatus(oldStatus) && oldClosedAt) return oldClosedAt;
  return now;
}

/** Purge 5 days after the issue closed. An image uploaded after closure gets
 *  5 days from upload instead of being deleted immediately. */
export function shouldPurge(
  a: { status: string; closedAt: Date | null; createdAt: Date },
  now: Date,
): boolean {
  if (!isClosedStatus(a.status) || !a.closedAt) return false;
  const anchor = Math.max(a.closedAt.getTime(), a.createdAt.getTime());
  return now.getTime() >= anchor + PURGE_AFTER_CLOSED_MS;
}

/** Sniff the real type from magic bytes; never trust the client MIME type.
 *  SVG is deliberately excluded (script-bearing format). */
export function sniffImageType(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

/** Self-heal closedAt for rows changed outside PATCH (e.g. Excel import),
 *  then delete expired images. Returns how many images were purged. */
export async function purgeExpiredAttachments(now = new Date()): Promise<number> {
  await db.execute(sql`
    UPDATE tickets SET closed_at = updated_at
    WHERE status IN ('closed', 'closed_not_a_defect') AND closed_at IS NULL`);
  await db.execute(sql`
    UPDATE tickets SET closed_at = NULL
    WHERE status NOT IN ('closed', 'closed_not_a_defect') AND closed_at IS NOT NULL`);

  const cutoff = new Date(now.getTime() - PURGE_AFTER_CLOSED_MS);
  const expired = await db
    .select({ id: ticketAttachments.id, ticketId: ticketAttachments.ticketId, filename: ticketAttachments.filename })
    .from(ticketAttachments)
    .innerJoin(tickets, eq(ticketAttachments.ticketId, tickets.id))
    .where(and(
      inArray(tickets.status, [...CLOSED_STATUSES]),
      lte(tickets.closedAt, cutoff),
      lte(ticketAttachments.createdAt, cutoff),
    ));
  if (expired.length === 0) return 0;

  await db.delete(ticketAttachments).where(inArray(ticketAttachments.id, expired.map((e) => e.id)));
  await db.insert(activityLog).values(expired.map((e) => ({
    ticketId: e.ticketId,
    action: 'attachment_purged',
    oldValue: e.filename,
    newValue: 'auto-purged 5 days after issue closed',
  })));
  return expired.length;
}

let purgeTimer: NodeJS.Timeout | undefined;
/** Run at startup and every 6 hours. Opportunistic purge on attachment
 *  list/read (routes) covers a missed interval. */
export function startAttachmentPurgeScheduler(intervalMs = 6 * 60 * 60 * 1000): void {
  const run = () => purgeExpiredAttachments()
    .then((n) => { if (n > 0) console.log(`[attachments] purged ${n} expired image(s)`); })
    .catch((err) => console.error('[attachments] purge failed:', err));
  run();
  purgeTimer = setInterval(run, intervalMs);
  purgeTimer.unref();
}
