import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ticketsApi, aiApi, projectsApi } from '../../api';
import { Modal, PriorityBadge, StatusBadge, TypeBadge, Avatar, Spinner } from '../ui';
import type { Ticket, TicketAttachment } from '../../types';
import { format } from 'date-fns';

import { TICKET_STATUSES } from '../../types';
const STATUSES = TICKET_STATUSES;
const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;

export function TicketModal({
  ticket, projectId, onClose,
}: {
  ticket: Ticket;
  projectId: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [comment, setComment] = useState('');
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [attachError, setAttachError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const commentFileInputRef = useRef<HTMLInputElement>(null);
  const [enriching, setEnriching] = useState(false);
  const [activeTab, setActiveTab] = useState<'detail' | 'commits' | 'activity'>('detail');

  const { data: full } = useQuery({
    queryKey: ['ticket', ticket.id],
    queryFn: () => ticketsApi.get(projectId, ticket.id).then((r) => r.data),
    // List rows have no comments/attachments. Mark the placeholder stale so
    // the detail fetch runs immediately instead of after the global 30s
    // staleTime (which showed "Comments (0)" on open/reopen).
    initialData: ticket,
    initialDataUpdatedAt: 0,
    staleTime: 0,
  });

  // Comments load from their own endpoint so a slow/failed ticket-detail
  // payload can never leave the UI stuck at Comments (0) with no retry.
  const commentsQuery = useQuery({
    queryKey: ['ticket-comments', ticket.id],
    queryFn: () => ticketsApi.listComments(projectId, ticket.id).then((r) => r.data),
    staleTime: 0,
  });
  const ticketComments = commentsQuery.data ?? full?.comments;

  const { data: members } = useQuery({
    queryKey: ['members', projectId],
    queryFn: () => projectsApi.members(projectId).then((r) => r.data),
  });

  const { data: commits } = useQuery({
    queryKey: ['ticket-commits', ticket.id],
    queryFn: () => ticketsApi.getCommits(projectId, ticket.id).then((r) => r.data as any[]),
    enabled: activeTab === 'commits',
  });

  const updateMut = useMutation({
    mutationFn: (data: Partial<Ticket>) => ticketsApi.update(projectId, ticket.id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tickets', projectId] }); qc.invalidateQueries({ queryKey: ['ticket', ticket.id] }); },
  });

  const commentMut = useMutation({
    mutationFn: async (body: string) => {
      const { data } = await ticketsApi.addComment(projectId, ticket.id, body);
      for (const f of commentFiles) await ticketsApi.uploadAttachment(projectId, ticket.id, f, data.id);
      return data;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ticket', ticket.id] }); qc.invalidateQueries({ queryKey: ['ticket-comments', ticket.id] }); setComment(''); setCommentFiles([]); setAttachError(''); },
    onError: (e: any) => setAttachError(e?.response?.data?.error || 'Comment/image upload failed'),
  });

  const uploadMut = useMutation({
    mutationFn: (files: File[]) => Promise.all(files.map((f) => ticketsApi.uploadAttachment(projectId, ticket.id, f))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ticket', ticket.id] }); setAttachError(''); },
    onError: (e: any) => setAttachError(e?.response?.data?.error || 'Image upload failed'),
  });

  const deleteAttachMut = useMutation({
    mutationFn: (attachmentId: number) => ticketsApi.deleteAttachment(projectId, ticket.id, attachmentId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ticket', ticket.id] }); qc.invalidateQueries({ queryKey: ['ticket-comments', ticket.id] }); },
  });

  async function handleEnrich(field: 'acceptanceCriteria' | 'stepsToReproduce' | 'description') {
    setEnriching(true);
    try {
      const { data } = await aiApi.enrichTicket(ticket.id, field);
      await ticketsApi.update(projectId, ticket.id, { [field]: data.content });
      qc.invalidateQueries({ queryKey: ['ticket', ticket.id] });
    } finally { setEnriching(false); }
  }

  const t = full || ticket;

  return (
    <Modal title="" onClose={onClose} size="xl">
      <div className="flex gap-6">
        {/* Left main content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-3">
            <TypeBadge type={t.type} />
            <span className="text-sm font-mono text-gray-500">{t.externalId || t.key}</span>{t.externalId && <span className="text-xs text-gray-400">{t.key}</span>}
            {t.branchName && (
              <span className="badge bg-gray-100 text-gray-600 font-mono">🌿 {t.branchName}</span>
            )}
          </div>

          <h2 className="text-xl font-semibold text-gray-900 mb-4">{t.title}</h2>

          <div className="flex border-b border-gray-200 mb-4">
            {(['detail', 'commits', 'activity'] as const).map((tab) => (
              <button key={tab} onClick={() => setActiveTab(tab)}
                className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${activeTab === tab ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                {tab === 'commits' && commits ? ` (${commits.length})` : ''}
              </button>
            ))}
          </div>

          {activeTab === 'detail' && (
            <div className="space-y-4">
              <Section label="Description" value={t.description} field="description"
                onEnrich={() => handleEnrich('description')} enriching={enriching} />
              {t.type === 'story' && (
                <Section label="Acceptance Criteria" value={t.acceptanceCriteria} field="acceptanceCriteria"
                  onEnrich={() => handleEnrich('acceptanceCriteria')} enriching={enriching} />
              )}
              {t.type === 'defect' && (
                <>
                  <Section label="Steps to Reproduce" value={t.stepsToReproduce} field="stepsToReproduce"
                    onEnrich={() => handleEnrich('stepsToReproduce')} enriching={enriching} />
                  <Section label="Expected Result" value={t.expectedResult} />
                  <Section label="Actual Result" value={t.actualResult} />
                  <EditableSection label="Validator Verdict" value={t.validatorVerdict} onSave={(v)=>updateMut.mutate({validatorVerdict:v})} />
                  <EditableSection label="Validator Rationale" value={t.validatorRationale} onSave={(v)=>updateMut.mutate({validatorRationale:v})} />
                  <EditableSection label="Evidence Level" value={t.evidenceLevel} onSave={(v)=>updateMut.mutate({evidenceLevel:v})} />
                  <EditableSection label="Affected Sample IDs" value={t.affectedSampleIds} onSave={(v)=>updateMut.mutate({affectedSampleIds:v})} />
                  <EditableSection label="Root Cause" value={t.rootCause} onSave={(v)=>updateMut.mutate({rootCause:v})} />
                  <EditableSection label="Permanent Fix" value={t.permanentFix} onSave={(v)=>updateMut.mutate({permanentFix:v})} />
                  <EditableSection label="Prevention" value={t.prevention} onSave={(v)=>updateMut.mutate({prevention:v})} />
                  <EditableSection label="Retest Criteria" value={t.retestCriteria} onSave={(v)=>updateMut.mutate({retestCriteria:v})} />
                  <EditableSection label="Retest Result" value={t.retestResult} onSave={(v)=>updateMut.mutate({retestResult:v})} />
                </>
              )}

              {/* Image attachments */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-semibold text-gray-700">
                    Attachments ({t.attachments?.length || 0})
                  </h4>
                  <button className="text-xs text-blue-600 hover:underline" disabled={uploadMut.isPending}
                    onClick={() => fileInputRef.current?.click()}>
                    {uploadMut.isPending ? 'Uploading…' : '📎 Attach image'}
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="hidden"
                    onChange={(e) => { const files = Array.from(e.target.files || []); if (files.length) uploadMut.mutate(files); e.target.value = ''; }} />
                </div>
                <p className="text-xs text-gray-400 mb-2">
                  PNG/JPEG/GIF/WebP, max 10 MB each, 20 per ticket. Images auto-delete 5 days after this issue is closed
                  {(t.status === 'closed' || t.status === 'closed_not_a_defect') && t.closedAt
                    ? ` (closed ${format(new Date(t.closedAt), 'MMM d, yyyy')} — purge from ${format(new Date(new Date(t.closedAt).getTime() + 5 * 86400000), 'MMM d, yyyy')}; reopening cancels it).`
                    : '.'}
                </p>
                {attachError && <p className="text-xs text-red-600 mb-2">{attachError}</p>}
                {(t.attachments?.filter((a) => !a.commentId).length || 0) > 0 && (
                  <div className="flex flex-wrap gap-3 mb-2">
                    {t.attachments!.filter((a) => !a.commentId).map((a) => (
                      <AttachmentThumb key={a.id} projectId={projectId} ticketId={ticket.id} attachment={a}
                        onDelete={() => deleteAttachMut.mutate(a.id)} />
                    ))}
                  </div>
                )}
              </div>

              {/* Comments */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2">Comments ({ticketComments ? ticketComments.length : '…'})</h4>
                {commentsQuery.isLoading && !ticketComments && <p className="text-sm text-gray-400 mb-3">Loading comments…</p>}
                {commentsQuery.isError && !ticketComments && (
                  <p className="text-sm text-red-600 mb-3">Comments failed to load. <button className="underline" onClick={() => commentsQuery.refetch()}>Retry</button></p>
                )}
                <div className="space-y-3 mb-3">
                  {ticketComments?.map((c) => (
                    <div key={c.id} className="flex gap-2">
                      <Avatar name={c.user?.name || '?'} size="sm" />
                      <div className="flex-1 bg-gray-50 rounded-lg p-3">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-medium text-gray-700">{c.user?.name}</span>
                          <span className="text-xs text-gray-400">{format(new Date(c.createdAt), 'MMM d, h:mm a')}</span>
                        </div>
                        <p className="text-sm text-gray-700 whitespace-pre-wrap">{c.body}</p>
                        {(c.attachments?.length || 0) > 0 && (
                          <div className="flex flex-wrap gap-3 mt-2">
                            {c.attachments!.map((a) => (
                              <AttachmentThumb key={a.id} projectId={projectId} ticketId={ticket.id} attachment={a}
                                onDelete={() => deleteAttachMut.mutate(a.id)} />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <textarea className="input flex-1 resize-none" rows={2} placeholder="Add a comment…"
                    value={comment} onChange={(e) => setComment(e.target.value)} />
                  <button className="btn-secondary self-end" title="Attach image to comment"
                    onClick={() => commentFileInputRef.current?.click()}>📎</button>
                  <input ref={commentFileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="hidden"
                    onChange={(e) => { setCommentFiles((prev) => [...prev, ...Array.from(e.target.files || [])]); e.target.value = ''; }} />
                  <button className="btn-primary self-end" disabled={(!comment && commentFiles.length === 0) || commentMut.isPending}
                    onClick={() => commentMut.mutate(comment || '(image attached)')}>Post</button>
                </div>
                {commentFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {commentFiles.map((f, i) => (
                      <span key={i} className="badge bg-gray-100 text-gray-600">
                        {f.name}
                        <button className="ml-1 text-red-500" onClick={() => setCommentFiles(commentFiles.filter((_, j) => j !== i))}>×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'commits' && (
            <div className="space-y-2">
              {!commits ? <div className="flex justify-center py-8"><Spinner size="sm" /></div>
                : commits.length === 0 ? <p className="text-sm text-gray-500 py-4 text-center">No linked commits. Reference this ticket in commit messages as [{t.key}]</p>
                : commits.map((c: any) => (
                  <div key={c.id} className="border border-gray-200 rounded-lg p-3">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">{c.sha?.slice(0, 7)}</span>
                      <span className="badge bg-blue-50 text-blue-700">{c.branch}</span>
                    </div>
                    <p className="text-sm text-gray-800">{c.message}</p>
                    <div className="text-xs text-gray-500 mt-1">{c.authorName} · {format(new Date(c.authoredAt), 'MMM d, yyyy')}</div>
                  </div>
                ))}
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-2">
              {t.activity?.map((a) => (
                <div key={a.id} className="flex items-start gap-2 text-sm">
                  <div className="w-1.5 h-1.5 bg-blue-400 rounded-full mt-2 flex-shrink-0" />
                  <div className="flex-1">
                    <span className="text-gray-700 capitalize">{a.action.replace(/_/g, ' ')}</span>
                    {a.oldValue && <span className="text-gray-400"> · <s>{a.oldValue}</s> → <b>{a.newValue}</b></span>}
                    <span className="text-gray-400 ml-2 text-xs">{format(new Date(a.createdAt), 'MMM d, h:mm a')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right sidebar */}
        <div className="w-56 flex-shrink-0 space-y-4">
          <Field label="Status">
            <select className="select text-xs" value={t.status}
              onChange={(e) => updateMut.mutate({ status: e.target.value as any })}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Priority">
            <select className="select text-xs" value={t.priority}
              onChange={(e) => updateMut.mutate({ priority: e.target.value as any })}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          {t.type==='defect' && <>
          <Field label="Severity"><select className="select text-xs" value={t.severity||''} onChange={(e)=>updateMut.mutate({severity:(e.target.value||undefined) as any})}><option value="">—</option>{PRIORITIES.map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
          <Field label="Workstream"><input className="input text-xs" defaultValue={t.workstream||''} onBlur={(e)=>updateMut.mutate({workstream:e.target.value})} /></Field>
          <Field label="Tier"><input className="input text-xs" defaultValue={t.tier||''} onBlur={(e)=>updateMut.mutate({tier:e.target.value})} /></Field>
          <Field label="Area"><input className="input text-xs" defaultValue={t.area||''} onBlur={(e)=>updateMut.mutate({area:e.target.value})} /></Field>
          <Field label="Affected Count"><input type="number" className="input text-xs" defaultValue={t.affectedCount??''} onBlur={(e)=>updateMut.mutate({affectedCount:e.target.value?parseInt(e.target.value):undefined})} /></Field>
          <Field label="Owner"><select className="select text-xs" value={t.ownerId||''} onChange={(e)=>updateMut.mutate({ownerId:e.target.value?parseInt(e.target.value):undefined})}><option value="">Unassigned</option>{members?.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>{t.ownerName && !t.ownerId && <span className="text-xs text-gray-500">{t.ownerName}</span>}</Field>
          <Field label="Parent Root"><span className="text-xs text-gray-600">{t.parentRoot ? (t.parentRoot.externalId||t.parentRoot.key) : (t.parentRootExternalId||'—')}</span></Field>
          <Field label="Source"><input className="input text-xs" defaultValue={t.source||''} onBlur={(e)=>updateMut.mutate({source:e.target.value})} /></Field>
          </>}
          <Field label="Assignee">
            <select className="select text-xs" value={t.assigneeId || ''}
              onChange={(e) => updateMut.mutate({ assigneeId: e.target.value ? parseInt(e.target.value) : undefined })}>
              <option value="">Unassigned</option>
              {members?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="Story Points">
            <input type="number" className="input text-xs" value={t.storyPoints || ''}
              onChange={(e) => updateMut.mutate({ storyPoints: e.target.value ? parseInt(e.target.value) : undefined })} />
          </Field>
          {t.labels && t.labels.length > 0 && (
            <Field label="Labels">
              <div className="flex flex-wrap gap-1">
                {t.labels.map((l) => <span key={l} className="badge bg-gray-100 text-gray-600">{l}</span>)}
              </div>
            </Field>
          )}
          <Field label="Reporter">
            <span className="text-xs text-gray-600">{t.reporter?.name || '—'}</span>
          </Field>
          <Field label="Created">
            <span className="text-xs text-gray-600">{format(new Date(t.createdAt), 'MMM d, yyyy')}</span>
          </Field>
          <Field label="Updated">
            <span className="text-xs text-gray-600">{format(new Date(t.updatedAt), 'MMM d, yyyy')}</span>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-gray-500 mb-1">{label}</div>
      {children}
    </div>
  );
}

function Section({ label, value, field, onEnrich, enriching }: {
  label: string;
  value?: string | null;
  field?: string;
  onEnrich?: () => void;
  enriching?: boolean;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <h4 className="text-sm font-semibold text-gray-700">{label}</h4>
        {onEnrich && (
          <button className="text-xs text-blue-600 hover:underline flex items-center gap-1"
            disabled={enriching} onClick={onEnrich}>
            {enriching ? '✨ Generating…' : '✨ AI Fill'}
          </button>
        )}
      </div>
      {value ? (
        <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded p-3">{value}</p>
      ) : (
        <p className="text-sm text-gray-400 italic">Not provided</p>
      )}
    </div>
  );
}

function EditableSection({label,value,onSave}:{label:string;value?:string|null;onSave:(v:string)=>void}){const[editing,setEditing]=useState(false);const[text,setText]=useState(value||'');return(<div><div className="flex items-center justify-between mb-1"><h4 className="text-sm font-semibold text-gray-700">{label}</h4><button className="text-xs text-blue-600 hover:underline" onClick={()=>{setText(value||'');setEditing(!editing);}}>{editing?'Cancel':'Edit'}</button></div>{editing?<div><textarea className="input resize-none" rows={3} value={text} onChange={e=>setText(e.target.value)}/><button className="btn-primary text-xs mt-2" onClick={()=>{onSave(text);setEditing(false);}}>Save</button></div>:value?<p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded p-3">{value}</p>:<p className="text-sm text-gray-400 italic">Not provided</p>}</div>);}

function AttachmentThumb({ projectId, ticketId, attachment, onDelete }: {
  projectId: number; ticketId: number; attachment: TicketAttachment; onDelete: () => void;
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    ticketsApi.attachmentContent(projectId, ticketId, attachment.id)
      .then((r) => { if (!cancelled) { objectUrl = URL.createObjectURL(r.data); setUrl(objectUrl); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [projectId, ticketId, attachment.id]);
  return (
    <div className="w-36">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title="Open full size">
          <img src={url} alt={attachment.filename} className="w-36 h-24 object-cover rounded border border-gray-200" />
        </a>
      ) : (
        <div className="w-36 h-24 rounded border border-gray-200 bg-gray-50 flex items-center justify-center text-xs text-gray-400">
          {failed ? 'Unavailable' : 'Loading…'}
        </div>
      )}
      <div className="flex items-center justify-between mt-1">
        <span className="text-xs text-gray-500 truncate" title={attachment.filename}>{attachment.filename}</span>
        <button className="text-xs text-red-500 hover:underline flex-shrink-0 ml-1" onClick={onDelete}>Delete</button>
      </div>
      <div className="text-xs text-gray-400">{Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB{attachment.uploadedBy?.name ? ` · ${attachment.uploadedBy.name}` : ''}</div>
    </div>
  );
}
