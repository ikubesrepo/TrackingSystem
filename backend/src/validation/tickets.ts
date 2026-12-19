import { z } from 'zod';
export const TICKET_STATUSES=['open','claimed','in_progress','ready_for_retest','retest_pass','closed','reopened','parked','blocked','closed_not_a_defect'] as const;
export type TicketStatus=typeof TICKET_STATUSES[number];
const aliases:Record<string,TicketStatus>={todo:'open','to do':'open',new:'open',open:'open',claimed:'claimed','in progress':'in_progress',in_progress:'in_progress',in_review:'ready_for_retest','in review':'ready_for_retest','ready for retest':'ready_for_retest',ready_for_retest:'ready_for_retest','retest pass':'retest_pass',retest_pass:'retest_pass',done:'closed',closed:'closed',reopened:'reopened',parked:'parked','parked - decision needed':'parked',blocked:'blocked','closed - not a defect':'closed_not_a_defect','closed-not-a-defect':'closed_not_a_defect',closed_not_a_defect:'closed_not_a_defect','not a defect':'closed_not_a_defect'};
export const normalizeStatus=(v:unknown):TicketStatus|undefined=>typeof v==='string'?aliases[v.trim().toLowerCase()]:undefined;
const status=z.preprocess((v)=>normalizeStatus(v)??v,z.enum(TICKET_STATUSES));
const level=z.preprocess((v)=>typeof v==='string'?v.trim().toLowerCase():v,z.enum(['critical','high','medium','low']));
const optStr=(max=10000)=>z.string().max(max).nullable().optional();
const optInt=z.number().int().min(0).nullable().optional();
export const ticketInputSchema=z.object({
 type:z.enum(['story','defect','task']).optional(), title:z.string().min(1).max(500).optional(),
 description:optStr(), acceptanceCriteria:optStr(), stepsToReproduce:optStr(), expectedResult:optStr(), actualResult:optStr(),
 status:status.optional(), priority:level.optional(), severity:level.nullable().optional(),
 externalId:optStr(100), workstream:optStr(255), tier:optStr(100), area:optStr(255),
 validatorVerdict:optStr(100), validatorRationale:optStr(), evidenceLevel:optStr(100),
 affectedCount:optInt, affectedSampleIds:optStr(), rootCause:optStr(), permanentFix:optStr(), prevention:optStr(),
 retestCriteria:optStr(), retestResult:optStr(), ownerId:optInt, ownerName:optStr(255),
 parentRootId:optInt, parentRootExternalId:optStr(100), source:optStr(255),
 assigneeId:optInt, sprintId:optInt, storyPoints:optInt,
 labels:z.array(z.string().max(100)).max(50).nullable().optional(), branchName:optStr(255), boardOrder:z.number().int().min(0).optional(),
}).strict();
export const ticketCreateSchema=ticketInputSchema.extend({type:z.enum(['story','defect','task']),title:z.string().min(1).max(500)});
