import React, { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { OdysseusDocument, OdysseusNote } from '../../types/odysseus';
import { formatRelativeTime } from '../../utils/format';

interface DocumentsNotesViewProps {
  documents: OdysseusDocument[];
  notes: OdysseusNote[];
  connected: boolean;
  onOpenConnect: () => void;
  onCreateDocument: (doc: { title: string; format: 'markdown' | 'text'; content: string }) => Promise<void>;
  onUpdateDocument: (id: string, title: string, content: string) => Promise<void>;
  onCreateNote: (note: { title: string; body: string }) => Promise<void>;
}

export function DocumentsNotesView({
  documents,
  notes,
  connected,
  onOpenConnect,
  onCreateDocument,
  onUpdateDocument,
  onCreateNote,
}: DocumentsNotesViewProps) {
  const [tab, setTab] = useState<'documents' | 'notes'>('documents');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(documents[0]?.id || null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);
  const [creatingDoc, setCreatingDoc] = useState(false);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const activeDoc = documents.find((d) => d.id === selectedDocId) || documents[0] || null;

  useEffect(() => {
    if (activeDoc && !creatingDoc) {
      setSelectedDocId(activeDoc.id);
      setDraftTitle(activeDoc.title);
      setDraftContent(activeDoc.content);
      setDirty(false);
    }
  }, [activeDoc?.id, creatingDoc]);

  const handleStartNewDoc = () => {
    setCreatingDoc(true);
    setDraftTitle('Untitled Document');
    setDraftContent('# New Document\n\n');
    setDirty(true);
  };

  const handleSaveDoc = async () => {
    if (!draftTitle.trim()) return;
    setSavingDoc(true);
    if (creatingDoc || !activeDoc) {
      await onCreateDocument({
        title: draftTitle.trim(),
        format: 'markdown',
        content: draftContent,
      });
      setCreatingDoc(false);
    } else {
      await onUpdateDocument(activeDoc.id, draftTitle.trim(), draftContent);
    }
    setSavingDoc(false);
    setDirty(false);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    setSavingNote(true);
    await onCreateNote({ title: noteTitle.trim(), body: noteBody.trim() });
    setNoteTitle('');
    setNoteBody('');
    setSavingNote(false);
  };

  const liveWordCount = draftContent.trim() ? draftContent.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Documents & Notes</h1>
          <p className="text-xs ody-text-muted mt-1">
            Sync and edit Markdown workspace documents (<span className="font-mono">/api/documents</span>)
            and quick contextual notes (<span className="font-mono">/api/notes</span>).
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg ody-surface-muted border ody-border self-start">
          <button
            type="button"
            onClick={() => setTab('documents')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'documents' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
            }`}
          >
            Documents ({documents.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'notes' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
            }`}
          >
            Notes ({notes.length})
          </button>
        </div>
      </div>

      {tab === 'documents' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[540px]">
          {/* Doc List */}
          <div className="lg:col-span-4 rounded-xl ody-surface border ody-border flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b ody-border flex items-center justify-between">
              <span className="text-xs font-semibold ody-text-muted">Workspace Files</span>
              <button
                type="button"
                onClick={handleStartNewDoc}
                className="inline-flex items-center gap-1 text-xs font-medium ody-accent-text hover:underline whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Document
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y ody-border">
              {documents.length === 0 && !creatingDoc ? (
                <div className="p-6 text-center text-xs ody-text-muted">
                  <p>No documents synced from Odysseus yet.</p>
                  {!connected && (
                    <button
                      type="button"
                      onClick={onOpenConnect}
                      className="mt-3 px-3.5 py-1.5 text-xs font-semibold ody-accent-bg rounded-lg"
                    >
                      Connect Instance
                    </button>
                  )}
                </div>
              ) : (
                documents.map((doc) => {
                  const selected = !creatingDoc && activeDoc?.id === doc.id;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        setCreatingDoc(false);
                        setSelectedDocId(doc.id);
                        setDraftTitle(doc.title);
                        setDraftContent(doc.content);
                        setDirty(false);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        selected
                          ? 'ody-surface-muted'
                          : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{doc.title}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] ody-text-muted tabular-nums">
                        <span className="font-mono">{doc.format}</span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.wordCount} words</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(doc.updatedAt)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Editor Pane */}
          <div className="lg:col-span-8 rounded-xl ody-surface border ody-border flex flex-col overflow-hidden">
            {activeDoc || creatingDoc ? (
              <>
                <div className="px-5 py-3.5 border-b ody-border flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => {
                      setDraftTitle(e.target.value);
                      setDirty(true);
                    }}
                    className="flex-1 min-w-[200px] bg-transparent font-display text-sm font-bold focus:outline-none"
                    placeholder="Document title"
                  />
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] ody-text-muted tabular-nums">
                      {liveWordCount} words{dirty ? ' · Unsaved' : ' · Synced'}
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveDoc}
                      disabled={!dirty || savingDoc}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold ody-accent-bg disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingDoc ? 'Saving…' : creatingDoc ? 'Create on PC' : 'Save to PC'}
                    </button>
                  </div>
                </div>
                <textarea
                  value={draftContent}
                  onChange={(e) => {
                    setDraftContent(e.target.value);
                    setDirty(true);
                  }}
                  className="flex-1 w-full p-5 font-mono text-xs leading-relaxed bg-transparent resize-none focus:outline-none min-h-[420px]"
                  placeholder="Write Markdown content…"
                />
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-xs ody-text-muted">
                <p>Select a document or create a new one to edit remotely.</p>
                <button
                  type="button"
                  onClick={handleStartNewDoc}
                  className="mt-3 px-3.5 py-1.5 text-xs font-medium ody-accent-text hover:underline"
                >
                  Create New Document
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Quick Capture */}
          <form
            onSubmit={handleAddNote}
            className="lg:col-span-4 rounded-xl ody-surface border ody-border p-5 space-y-3.5 self-start"
          >
            <h2 className="font-display text-sm font-bold">Add Quick Note</h2>
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1">Title</label>
              <input
                type="text"
                required
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Reminder or scratchpad title"
                className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ody-text-muted mb-1">Body</label>
              <textarea
                rows={4}
                required
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Write a quick note to sync with Odysseus…"
                className="w-full px-3 py-2 text-sm rounded-lg ody-surface-muted border ody-border focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingNote}
              className="w-full px-4 py-2 text-xs font-semibold ody-accent-bg rounded-lg transition-colors disabled:opacity-50"
            >
              {savingNote ? 'Syncing…' : 'Save Note to PC'}
            </button>
          </form>

          {/* Notes List */}
          <div className="lg:col-span-8 rounded-xl ody-surface border ody-border divide-y ody-border">
            {notes.length === 0 ? (
              <div className="p-10 text-center text-xs ody-text-muted">
                No notes synced yet. Add a note on the left or sync your PC instance.
              </div>
            ) : (
              notes.map((n) => (
                <article key={n.id} className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold">{n.title}</h3>
                    <span className="text-[11px] ody-text-muted tabular-nums shrink-0">
                      {n.pinned ? 'Pinned · ' : ''}
                      {formatRelativeTime(n.updatedAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed ody-text-muted whitespace-pre-wrap">
                    {n.body}
                  </p>
                </article>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
