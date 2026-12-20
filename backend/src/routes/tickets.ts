import { Router } from 'express';
import { db } from '../db';
import { tickets, projects, comments, activityLog, commits } from '../db/schema';
import { eq, and, sql, desc, ilike, or, count } from 'drizzle-orm';
import { ticketCreateSchema, ticketInputSchema, normalizeStatus } from '../validation/tickets';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router({ mergeParams: true });
router.use(authenticate);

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
          with: { user: { columns: { id: true, name: true, avatarUrl: true } } },
          orderBy: (c, { asc }) => [asc(c.createdAt)],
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
    const [updated] = await db.update(tickets)
      .set({ ...parsed.data, updatedAt: new Date() } as any)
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
      with: { user: { columns: { id: true, name: true, avatarUrl: true } } },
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
