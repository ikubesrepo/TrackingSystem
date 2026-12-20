export type ProjectMemberRole = 'owner' | 'member' | 'viewer';
export type TicketType = 'story' | 'defect' | 'task';
export type TicketStatus = 'open'|'claimed'|'in_progress'|'ready_for_retest'|'retest_pass'|'closed'|'reopened'|'parked'|'blocked'|'closed_not_a_defect';
export const TICKET_STATUSES: {value:TicketStatus;label:string}[]=[{value:'open',label:'Open'},{value:'claimed',label:'Claimed'},{value:'in_progress',label:'In Progress'},{value:'ready_for_retest',label:'Ready for Retest'},{value:'retest_pass',label:'Retest Pass'},{value:'closed',label:'Closed'},{value:'reopened',label:'Reopened'},{value:'parked',label:'Parked'},{value:'blocked',label:'Blocked'},{value:'closed_not_a_defect',label:'Closed - Not a Defect'}];
export type Severity = Priority;
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type SprintStatus = 'planning' | 'active' | 'completed';
export type RepoType = 'local' | 'github';
export type DocType = 'architecture' | 'sequence' | 'dev_guide' | 'gap_analysis';

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  avatarUrl?: string;
}

export interface ProjectMember extends User {
  memberRole: ProjectMemberRole;
  joinedAt: string;
  memberId: number;
}

export interface Project {
  id: number;
  name: string;
  description?: string;
  key: string;
  ownerId?: number;
  owner?: User;
  memberRole?: ProjectMemberRole;
  createdAt: string;
  ticketCounter: number;
  sprints?: Sprint[];
  gitRepos?: GitRepo[];
}

export interface Sprint {
  id: number;
  projectId: number;
  name: string;
  goal?: string;
  startDate?: string;
  endDate?: string;
  status: SprintStatus;
  tickets?: Ticket[];
}

export interface Ticket {
  id: number;
  projectId: number;
  sprintId?: number;
  type: TicketType;
  key: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string;
  stepsToReproduce?: string;
  expectedResult?: string;
  actualResult?: string;
  status: TicketStatus;
  priority: Priority;
  externalId?: string; severity?: Severity; workstream?: string; tier?: string; area?: string;
  validatorVerdict?: string; validatorRationale?: string; evidenceLevel?: string;
  affectedCount?: number; affectedSampleIds?: string; rootCause?: string; permanentFix?: string; prevention?: string;
  retestCriteria?: string; retestResult?: string; ownerId?: number; ownerName?: string; owner?: User;
  parentRootId?: number; parentRootExternalId?: string; parentRoot?: Ticket; source?: string;
  assigneeId?: number;
  reporterId?: number;
  storyPoints?: number;
  labels?: string[];
  branchName?: string;
  boardOrder: number;
  createdAt: string;
  updatedAt: string;
  assignee?: User;
  reporter?: User;
  sprint?: Sprint;
  comments?: Comment[];
  attachments?: TicketAttachment[];
  closedAt?: string | null;
  activity?: ActivityLog[];
}

export interface Comment {
  id: number;
  ticketId: number;
  userId: number;
  body: string;
  createdAt: string;
  user?: User;
  attachments?: TicketAttachment[];
}

export interface TicketAttachment {
  id: number;
  ticketId: number;
  commentId?: number | null;
  uploadedById?: number | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy?: User;
}

export interface ActivityLog {
  id: number;
  ticketId: number;
  userId?: number;
  action: string;
  oldValue?: string;
  newValue?: string;
  createdAt: string;
}

export interface GitRepo {
  id: number;
  projectId: number;
  name: string;
  type: RepoType;
  pathOrUrl: string;
  githubOwner?: string;
  githubRepo?: string;
  defaultBranch?: string;
  lastSyncedAt?: string;
}

export interface Commit {
  id: number;
  repoId: number;
  sha: string;
  message: string;
  authorName?: string;
  authorEmail?: string;
  authoredAt: string;
  branch?: string;
  ticketKeys?: string[];
  repo?: GitRepo;
}

export interface Document {
  id: number;
  projectId: number;
  repoId?: number;
  type: DocType;
  title: string;
  content: string;
  branch?: string;
  isStale: boolean;
  generatedAt: string;
  repo?: GitRepo;
}

export interface VelocityData {
  sprintId: number;
  sprintName: string;
  status: SprintStatus;
  totalPoints: number;
  completedPoints: number;
  totalTickets: number;
  completedTickets: number;
  stories: number;
  defects: number;
}

export interface ReportSummary {
  total: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
  byPriority: Record<string, number>;
}

export interface PaginatedTickets{data:Ticket[];total:number;page:number;pageSize:number;totalPages:number;}
