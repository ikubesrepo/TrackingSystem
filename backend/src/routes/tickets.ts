import { Router } from 'express';
import multer from 'multer';
import { db } from '../db';
import { tickets, projects, comments, activityLog, commits, ticketAttachments } from '../db/schema';
import { eq, and, sql, desc, ilike, or, count, asc } from 'drizzle-orm';
import { MAX_IMAGE_BYTES, MAX_ATTACHMENTS_PER_TICKET, sniffImageType, nextClosedAt, isClosedStatus, purgeExpiredAttachments } from '../services/attachments';
import { ticketCreateSchema, ticketInputSchema, normalizeStatus } from '../validation/tickets';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router({ mergeParams: true });
router.use(authenticate);
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });
const attachmentMeta = { id: true, ticketId: true, commentId: true, uploadedById: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true } as const;

// ─── List tickets for a project ───────────────────────────────────────────────
router.get('/', async (req, res, next) => {
  try {
    const projectId = parseInt((req.params as any).projectId);
    const q = req.query as Record<string,string>;
    const conditions:any[]=[eq(tickets.projectId,projectId)];
    if(q.type)conditions.push(eq(tickets.type,q.type as any));
    const st=normalizeStatus(q.status); if(q.status&&!st)return res.status(400).json({error:'Invalid status'}); if(st)conditions.push(eq(tickets.status,st as any));
    if(q.sprintId==='null')conditions.push(sql`${tickets.sprintId} IS NULL`); else if(q.sprintId)conditions.push(eq(tickets.sprintId,parseInt(q.sprintId)));
    if(q.assigneeId)conditions.push(eq(tickets.assigneeId,parseInt(q.assigneeId)));
    if(q.ownerId)conditions.push(eq(tickets.ownerId,parseInt(q.ownerId)));
    for(const f of ['severity','priority','workstream','tier','area','validatorVerdict','evidenceLevel','source','externalId'] as const) if(q[f])conditions.push(eq((tickets as any)[f],q[f]));
    if(q.search){const term=`%${q.search}%`;conditions.push(or(ilike(tickets.title,term),ilike(tickets.key,term),ilike(tickets.externalId,term),ilike(tickets.workstream,term),ilike(tickets.area,term),ilike(tickets.description,term)));}
    const where=and(...conditions);
    const paginated=q.page!==undefined||q.pageSize!==undefined;
    const page=Math.max(1,parseInt(q.page||'1')||1), pageSize=Math.min(200,Math.max(1,parseInt(q.pageSize||'50')||50));
    const rows=await db.query.tickets.findMany({where,with:{assignee:{columns:{id:true,name:true,avatarUrl:true}},reporter:{columns:{id:true,name:true}},owner:{columns:{id:true,name:true}},parentRoot:{columns:{id:true,key:true,externalId:true,title:true}},sprint:{columns:{id:true,name:true}}},orderBy:(t,{asc})=>[asc(t.boardOrder),desc(t.createdAt)],...(paginated?{limit:pageSize,offset:(page-1)*pageSize}:{})});
    if(!paginated)return res.json(rows);
    const [{value}]=await db.select({value:count()}).from(tickets).where(where);
    res.json({data:rows,total:Number(value),page,pageSize,totalPages:Math.ceil(Number(value)/pageSize)});
  }catch(err){next(err);}
});

// ─── Create ticket ────────────────────────────────────────────────────────────
router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const projectId = parseInt((req.params as any).projectId);
    const project = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const counter = project.ticketCounter + 1;
    await db.update(projects).set({ ticketCounter: counter }).where(eq(projects.id, projectId));

    const parsed=ticketCreateSchema.safeParse(req.body); if(!parsed.success)return res.status(400).json({error:'Validation failed',details:parsed.error.flatten()}); const body=parsed.data;
    const typePrefix = body.type === 'story' ? 'US' : body.type === 'defect' ? 'DEF' : 'TASK';
    const key = `${project.key}-${typePrefix}-${counter}`;

    const [ticket] = await db.insert(tickets).values({
      ...body,
      closedAt: isClosedStatus(body.status) ? new Date() : null,
      projectId,
      key,
      reporterId: req.userId,
    }).returning();

    await db.insert(activityLog).values({
      ticketId: ticket.id,
      userId: req.userId,
      action: 'created',
      newValue: ticket.status,
    });

    res.status(201).json(ticket);
  } catch (err) { next(err); }
});

// ─── Get single ticket ────────────────────────────────────────────────────────
router.get('/:ticketId', async (req, res, next) => {
  try {
    const ticket = await db.query.tickets.findFirst({
      where: eq(tickets.id, parseInt(req.params.ticketId)),
      with: {
        assignee: { columns: { id: true, name: true, avatarUrl: true } },
        reporter: { columns: { id: true, name: true, avatarUrl: true } },
        sprint: true,
        owner: { columns: { id: true, name: true, avatarUrl: true } },
        parentRoot: { columns: { id: true, key: true, externalId: true, title: true } },
        comments: {
          with: {
            user: { columns: { id: true, name: true, avatarUrl: true } },
            attachments: { columns: attachmentMeta, orderBy: (a, { asc }) => [asc(a.createdAt)] },
          },
          orderBy: (c, { asc }) => [asc(c.createdAt)],
        },
        attachments: {
          columns: attachmentMeta,
          with: { uploadedBy: { columns: { id: true, name: true } } },
          orderBy: (a, { asc }) => [asc(a.createdAt)],
        },
        activity: {
          orderBy: (a, { desc }) => [desc(a.createdAt)],
          limit: 50,
        },
      },
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    res.json(ticket);
  } catch (err) { next(err); }
});

// ─── Update ticket ────────────────────────────────────────────────────────────
router.patch('/:ticketId', async (req: AuthRequest, res, next) => {
  try {
    const ticketId = parseInt(req.params.ticketId);
    const old = await db.query.tickets.findFirst({ where: eq(tickets.id, ticketId) });
    if (!old) return res.status(404).json({ error: 'Ticket not found' });

    const parsed=ticketInputSchema.safeParse(req.body); if(!parsed.success)return res.status(400).json({error:'Validation failed',details:parsed.error.flatten()});
    const closedAt = parsed.data.status !== undefined
      ? nextClosedAt(old.status, parsed.data.status, old.closedAt, new Date())
      : old.closedAt;
    const [updated] = await db.update(tickets)
      .set({ ...parsed.data, closedAt, updatedAt: new Date() } as any)
      .where(eq(tickets.id, ticketId))
      .returning();

    const changes: Array<{ action: string; oldValue: string; newValue: string }> = [];
    const trackFields = ['status','priority','severity','assigneeId','ownerId','sprintId','storyPoints','validatorVerdict','workstream','tier','area','parentRootId','retestResult'] as const;
    for (const field of trackFields) {
      if ((parsed.data as any)[field] !== undefined && String((parsed.data as any)[field]) !== String((old as any)[field] ?? '')) {
        changes.push({ action: `updated_${field}`, oldValue: String((old as any)[field] ?? ''), newValue: String((parsed.data as any)[field]) });
      }
    }
    if (changes.length > 0) {
      await db.insert(activityLog).values(
        changes.map((c) => ({ ticketId, userId: req.userId, ...c }))
      );
    }

    res.json(updated);
  } catch (err) { next(err); }
});

// ─── Delete ticket ────────────────────────────────────────────────────────────
router.delete('/:ticketId', async (req, res, next) => {
  try {
    await db.delete(tickets).where(eq(tickets.id, parseInt(req.params.ticketId)));
    res.status(204).send();
  } catch (err) { next(err); }
});

// ─── Comments ─────────────────────────────────────────────────────────────────
router.get('/:ticketId/comments', async (req, res, next) => {
  try {
    const ticketId = parseInt(req.params.ticketId);
    const rows = await db.query.comments.findMany({
      where: eq(comments.ticketId, ticketId),
      with: {
        user: { columns: { id: true, name: true, avatarUrl: true } },
        attachments: { columns: attachmentMeta, orderBy: (a, { asc }) => [asc(a.createdAt)] },
      },
      orderBy: (c, { asc }) => [asc(c.createdAt)],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/:ticketId/comments', async (req: AuthRequest, res, next) => {
  try {
    const ticketId = parseInt(req.params.ticketId);
    const { body } = req.body;
    if (!body) return res.status(400).json({ error: 'body is required' });
    const [comment] = await db.insert(comments).values({ ticketId, userId: req.userId!, body }).returning();
    await db.insert(activityLog).values({ ticketId, userId: req.userId, action: 'commented', newValue: body.slice(0, 100) });
    res.status(201).json(comment);
  } catch (err) { next(err); }
});

// ─── Image attachments ────────────────────────────────────────────────────────
// Stored in Postgres bytea; auto-purged 5 days after the ticket is closed
// (closed / closed_not_a_defect). Reopening cancels the purge.
router.get('/:ticketId/attachments', async (req, res, next) => {
  try {
    await purgeExpiredAttachments().catch((e) => console.error('[attachments] purge failed:', e));
    const rows = await db.query.ticketAttachments.findMany({
      where: eq(ticketAttachments.ticketId, parseInt(req.params.ticketId)),
      columns: attachmentMeta,
      with: { uploadedBy: { columns: { id: true, name: true } } },
      orderBy: (a, { asc }) => [asc(a.createdAt)],
    });
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/:ticketId/attachments', imageUpload.single('file'), async (req: AuthRequest, res, next) => {
  try {
    const ticketId = parseInt(req.params.ticketId);
    const ticket = await db.query.tickets.findFirst({ where: eq(tickets.id, ticketId), columns: { id: true } });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    if (!req.file) return res.status(400).json({ error: 'No image uploaded (multipart field "file")' });
    const mimeType = sniffImageType(req.file.buffer);
    if (!mimeType) return res.status(400).json({ error: 'Only PNG, JPEG, GIF or WebP images are allowed' });
    let commentId: number | null = null;
    if (req.body?.commentId) {
      commentId = parseInt(req.body.commentId);
      const comment = await db.query.comments.findFirst({ where: and(eq(comments.id, commentId), eq(comments.ticketId, ticketId)), columns: { id: true } });
      if (!comment) return res.status(400).json({ error: 'commentId does not belong to this ticket' });
    }
    const [{ value }] = await db.select({ value: count() }).from(ticketAttachments).where(eq(ticketAttachments.ticketId, ticketId));
    if (Number(value) >= MAX_ATTACHMENTS_PER_TICKET) {
      return res.status(400).json({ error: `Attachment limit reached (${MAX_ATTACHMENTS_PER_TICKET} images per ticket)` });
    }
    const filename = (req.file.originalname || 'image').replace(/[^\w. -]+/g, '_').slice(0, 255);
    const [row] = await db.insert(ticketAttachments).values({
      ticketId, commentId, uploadedById: req.userId, filename, mimeType,
      sizeBytes: req.file.buffer.length, data: req.file.buffer,
    }).returning({ id: ticketAttachments.id, ticketId: ticketAttachments.ticketId, commentId: ticketAttachments.commentId, uploadedById: ticketAttachments.uploadedById, filename: ticketAttachments.filename, mimeType: ticketAttachments.mimeType, sizeBytes: ticketAttachments.sizeBytes, createdAt: ticketAttachments.createdAt });
    await db.insert(activityLog).values({ ticketId, userId: req.userId, action: 'attachment_added', newValue: filename });
    res.status(201).json(row);
  } catch (err: any) {
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Image too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB)` });
    next(err);
  }
});

router.get('/:ticketId/attachments/:attachmentId/content', async (req, res, next) => {
  try {
    await purgeExpiredAttachments().catch((e) => console.error('[attachments] purge failed:', e));
    const row = await db.query.ticketAttachments.findFirst({
      where: and(eq(ticketAttachments.id, parseInt(req.params.attachmentId)), eq(ticketAttachments.ticketId, parseInt(req.params.ticketId))),
    });
    if (!row) return res.status(404).json({ error: 'Attachment not found (it may have been auto-purged 5 days after the issue closed)' });
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Length', String(row.data.length));
    res.setHeader('Content-Disposition', `inline; filename="${row.filename.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox");
    res.send(row.data);
  } catch (err) { next(err); }
});

router.delete('/:ticketId/attachments/:attachmentId', async (req: AuthRequest, res, next) => {
  try {
    const ticketId = parseInt(req.params.ticketId);
    const [deleted] = await db.delete(ticketAttachments)
      .where(and(eq(ticketAttachments.id, parseInt(req.params.attachmentId)), eq(ticketAttachments.ticketId, ticketId)))
      .returning({ filename: ticketAttachments.filename });
    if (!deleted) return res.status(404).json({ error: 'Attachment not found' });
    await db.insert(activityLog).values({ ticketId, userId: req.userId, action: 'attachment_deleted', oldValue: deleted.filename });
    res.status(204).send();
  } catch (err) { next(err); }
});

// ─── Linked commits ───────────────────────────────────────────────────────────
router.get('/:ticketId/commits', async (req, res, next) => {
  try {
    const ticket = await db.query.tickets.findFirst({
      where: eq(tickets.id, parseInt(req.params.ticketId)),
      columns: { key: true },
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    const linked = await db.query.commits.findMany({
      where: sql`${ticket.key} = ANY(${commits.ticketKeys})`,
      with: { repo: { columns: { id: true, name: true, type: true } } },
      orderBy: (c, { desc }) => [desc(c.authoredAt)],
    });
    res.json(linked);
  } catch (err) { next(err); }
});

// ─── Activity log ─────────────────────────────────────────────────────────────
router.get('/:ticketId/activity', async (req, res, next) => {
  try {
    const activity = await db.query.activityLog.findMany({
      where: eq(activityLog.ticketId, parseInt(req.params.ticketId)),
      orderBy: (a, { desc }) => [desc(a.createdAt)],
    });
    res.json(activity);
  } catch (err) { next(err); }
});

export default router;
