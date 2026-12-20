import {
  pgTable, serial, text, varchar, integer, boolean,
  timestamp, pgEnum, index, uniqueIndex,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { customType } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

// ─── Enums ────────────────────────────────────────────────────────────────────
export const userRoleEnum = pgEnum('user_role', ['admin', 'developer', 'viewer']);
export const projectMemberRoleEnum = pgEnum('project_member_role', ['owner', 'member', 'viewer']);
export const ticketTypeEnum = pgEnum('ticket_type', ['story', 'defect', 'task']);
export const ticketStatusEnum = pgEnum('ticket_status', ['todo','in_review','done','open','claimed','in_progress','ready_for_retest','retest_pass','closed','reopened','parked','blocked','closed_not_a_defect']);
export const severityEnum = pgEnum('severity', ['critical','high','medium','low']);
export const priorityEnum = pgEnum('priority', ['critical', 'high', 'medium', 'low']);
export const sprintStatusEnum = pgEnum('sprint_status', ['planning', 'active', 'completed']);
export const repoTypeEnum = pgEnum('repo_type', ['local', 'github']);
export const docTypeEnum = pgEnum('doc_type', ['architecture', 'sequence', 'dev_guide', 'gap_analysis']);

// ─── Users ────────────────────────────────────────────────────────────────────
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: userRoleEnum('role').default('developer').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ─── Projects ─────────────────────────────────────────────────────────────────
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  key: varchar('key', { length: 10 }).notNull().unique(),
  ownerId: integer('owner_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  ticketCounter: integer('ticket_counter').default(0).notNull(),
});

// ─── Project Members ──────────────────────────────────────────────────────────
export const projectMembers = pgTable('project_members', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: projectMemberRoleEnum('role').default('member').notNull(),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
}, (t) => ({
  uniqIdx: uniqueIndex('project_members_unique').on(t.projectId, t.userId),
  projectIdx: index('project_members_project_idx').on(t.projectId),
}));

// ─── Git Repos ────────────────────────────────────────────────────────────────
export const gitRepos = pgTable('git_repos', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  type: repoTypeEnum('type').notNull(),
  pathOrUrl: text('path_or_url').notNull(),
  githubToken: text('github_token'),
  githubOwner: varchar('github_owner', { length: 255 }),
  githubRepo: varchar('github_repo', { length: 255 }),
  defaultBranch: varchar('default_branch', { length: 255 }).default('main'),
  lastSyncedAt: timestamp('last_synced_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ─── Sprints ──────────────────────────────────────────────────────────────────
export const sprints = pgTable('sprints', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  goal: text('goal'),
  startDate: timestamp('start_date'),
  endDate: timestamp('end_date'),
  status: sprintStatusEnum('status').default('planning').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ─── Tickets ──────────────────────────────────────────────────────────────────
export const tickets = pgTable('tickets', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  sprintId: integer('sprint_id').references(() => sprints.id, { onDelete: 'set null' }),
  type: ticketTypeEnum('type').notNull(),
  key: varchar('key', { length: 30 }).notNull(),
  title: varchar('title', { length: 500 }).notNull(),
  description: text('description'),
  acceptanceCriteria: text('acceptance_criteria'),
  stepsToReproduce: text('steps_to_reproduce'),
  expectedResult: text('expected_result'),
  actualResult: text('actual_result'),
  status: ticketStatusEnum('status').default('open').notNull(),
  externalId: varchar('external_id', { length: 100 }),
  severity: severityEnum('severity'),
  workstream: varchar('workstream', { length: 255 }),
  tier: varchar('tier', { length: 100 }),
  area: varchar('area', { length: 255 }),
  validatorVerdict: varchar('validator_verdict', { length: 100 }),
  validatorRationale: text('validator_rationale'),
  evidenceLevel: text('evidence_level'),
  affectedCount: integer('affected_count'),
  affectedSampleIds: text('affected_sample_ids'),
  rootCause: text('root_cause'),
  permanentFix: text('permanent_fix'),
  prevention: text('prevention'),
  retestCriteria: text('retest_criteria'),
  retestResult: text('retest_result'),
  ownerId: integer('owner_id').references(() => users.id, { onDelete: 'set null' }),
  ownerName: varchar('owner_name', { length: 255 }),
  parentRootId: integer('parent_root_id'),
  parentRootExternalId: varchar('parent_root_external_id', { length: 100 }),
  source: varchar('source', { length: 255 }),
  priority: priorityEnum('priority').default('medium').notNull(),
  assigneeId: integer('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  reporterId: integer('reporter_id').references(() => users.id),
  storyPoints: integer('story_points'),
  labels: text('labels').array(),
  branchName: varchar('branch_name', { length: 255 }),
  boardOrder: integer('board_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
}, (t) => ({
  keyIdx: uniqueIndex('tickets_key_idx').on(t.key),
  projectIdx: index('tickets_project_idx').on(t.projectId),
  sprintIdx: index('tickets_sprint_idx').on(t.sprintId),
  externalIdx: uniqueIndex('tickets_project_external_idx').on(t.projectId, t.externalId),
  statusIdx: index('tickets_project_status_idx').on(t.projectId, t.status),
  workstreamIdx: index('tickets_project_workstream_idx').on(t.projectId, t.workstream),
}));

// ─── Comments ─────────────────────────────────────────────────────────────────
export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id),
  body: text('body').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ─── Ticket Attachments (images, stored in Postgres bytea) ───────────────────
// Railway filesystems are ephemeral; images auto-purge 5 days after the
// ticket is closed (see services/attachments.ts).
export const ticketAttachments = pgTable('ticket_attachments', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  commentId: integer('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
  uploadedById: integer('uploaded_by_id').references(() => users.id, { onDelete: 'set null' }),
  filename: varchar('filename', { length: 255 }).notNull(),
  mimeType: varchar('mime_type', { length: 100 }).notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  data: bytea('data').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({
  ticketIdx: index('ticket_attachments_ticket_idx').on(t.ticketId),
  commentIdx: index('ticket_attachments_comment_idx').on(t.commentId),
}));

// ─── Activity Log ─────────────────────────────────────────────────────────────
export const activityLog = pgTable('activity_log', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id),
  action: varchar('action', { length: 100 }).notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => ({
  ticketIdx: index('activity_ticket_idx').on(t.ticketId),
}));

// ─── Commits ──────────────────────────────────────────────────────────────────
export const commits = pgTable('commits', {
  id: serial('id').primaryKey(),
  repoId: integer('repo_id').notNull().references(() => gitRepos.id, { onDelete: 'cascade' }),
  sha: varchar('sha', { length: 64 }).notNull(),
  message: text('message').notNull(),
  authorName: varchar('author_name', { length: 255 }),
  authorEmail: varchar('author_email', { length: 255 }),
  authoredAt: timestamp('authored_at').notNull(),
  branch: varchar('branch', { length: 255 }),
  ticketKeys: text('ticket_keys').array(),
}, (t) => ({
  shaIdx: uniqueIndex('commits_sha_repo_idx').on(t.sha, t.repoId),
  repoIdx: index('commits_repo_idx').on(t.repoId),
}));

// ─── Documents ────────────────────────────────────────────────────────────────
export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  repoId: integer('repo_id').references(() => gitRepos.id, { onDelete: 'set null' }),
  type: docTypeEnum('type').notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  content: text('content').notNull(),
  branch: varchar('branch', { length: 255 }),
  isStale: boolean('is_stale').default(false).notNull(),
  generatedAt: timestamp('generated_at').defaultNow().notNull(),
});

// ─── Relations ────────────────────────────────────────────────────────────────
export const usersRelations = relations(users, ({ many }) => ({
  ownedProjects: many(projects),
  projectMemberships: many(projectMembers),
  assignedTickets: many(tickets, { relationName: 'assignee' }),
  reportedTickets: many(tickets, { relationName: 'reporter' }),
  ownerTickets: many(tickets, { relationName: 'owner' }),
  comments: many(comments),
  activityLogs: many(activityLog),
  attachments: many(ticketAttachments),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  members: many(projectMembers),
  tickets: many(tickets),
  sprints: many(sprints),
  gitRepos: many(gitRepos),
  documents: many(documents),
}));

export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  user: one(users, { fields: [projectMembers.userId], references: [users.id] }),
}));

export const sprintsRelations = relations(sprints, ({ one, many }) => ({
  project: one(projects, { fields: [sprints.projectId], references: [projects.id] }),
  tickets: many(tickets),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  project: one(projects, { fields: [tickets.projectId], references: [projects.id] }),
  sprint: one(sprints, { fields: [tickets.sprintId], references: [sprints.id] }),
  assignee: one(users, { fields: [tickets.assigneeId], references: [users.id], relationName: 'assignee' }),
  reporter: one(users, { fields: [tickets.reporterId], references: [users.id], relationName: 'reporter' }),
  owner: one(users, { fields: [tickets.ownerId], references: [users.id], relationName: 'owner' }),
  parentRoot: one(tickets, { fields: [tickets.parentRootId], references: [tickets.id], relationName: 'parentRoot' }),
  comments: many(comments),
  attachments: many(ticketAttachments),
  activity: many(activityLog),
  childTickets: many(tickets, { relationName: 'parentRoot' }),
}));

export const activityLogRelations = relations(activityLog, ({ one }) => ({
  ticket: one(tickets, { fields: [activityLog.ticketId], references: [tickets.id] }),
  user: one(users, { fields: [activityLog.userId], references: [users.id] }),
}));

export const commentsRelations = relations(comments, ({ one, many }) => ({
  ticket: one(tickets, { fields: [comments.ticketId], references: [tickets.id] }),
  user: one(users, { fields: [comments.userId], references: [users.id] }),
  attachments: many(ticketAttachments),
}));

export const ticketAttachmentsRelations = relations(ticketAttachments, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketAttachments.ticketId], references: [tickets.id] }),
  comment: one(comments, { fields: [ticketAttachments.commentId], references: [comments.id] }),
  uploadedBy: one(users, { fields: [ticketAttachments.uploadedById], references: [users.id] }),
}));

export const gitReposRelations = relations(gitRepos, ({ one, many }) => ({
  project: one(projects, { fields: [gitRepos.projectId], references: [projects.id] }),
  commits: many(commits),
  documents: many(documents),
}));

export const commitsRelations = relations(commits, ({ one }) => ({
  repo: one(gitRepos, { fields: [commits.repoId], references: [gitRepos.id] }),
}));

export const documentsRelations = relations(documents, ({ one }) => ({
  project: one(projects, { fields: [documents.projectId], references: [projects.id] }),
  repo: one(gitRepos, { fields: [documents.repoId], references: [gitRepos.id] }),
}));

// ─── Types ────────────────────────────────────────────────────────────────────
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type InsertProject = typeof projects.$inferInsert;
export type Ticket = typeof tickets.$inferSelect;
export type InsertTicket = typeof tickets.$inferInsert;
export type Sprint = typeof sprints.$inferSelect;
export type InsertSprint = typeof sprints.$inferInsert;
export type GitRepo = typeof gitRepos.$inferSelect;
export type InsertGitRepo = typeof gitRepos.$inferInsert;
export type Commit = typeof commits.$inferSelect;
export type InsertCommit = typeof commits.$inferInsert;
export type Comment = typeof comments.$inferSelect;
export type TicketAttachment = typeof ticketAttachments.$inferSelect;
export type InsertComment = typeof comments.$inferInsert;
export type ActivityLog = typeof activityLog.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type ProjectMember = typeof projectMembers.$inferSelect;
export type InsertProjectMember = typeof projectMembers.$inferInsert;
