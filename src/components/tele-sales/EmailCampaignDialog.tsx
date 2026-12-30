import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Bold, CheckCircle2, Italic, Link2, List, ListOrdered, Loader2, Paperclip,
  PilcrowLeft, PilcrowRight, Send, Underline, X,
} from 'lucide-react';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CustomSelect } from '@/components/ui/custom-select';
import { previewCampaign, startCampaign } from '@/api/leadCampaignApi';
import { getMessageTemplates, getSalesDocuments, getTemplateVariables } from '@/api/salesAssistantApi';
import { uploadFile } from '@/api/teleSalesApi';
import { senderLabel, useEmailSender } from '@/hooks/useEmailSender';
import { cleanPastedHtml } from '@/lib/emailHtml';
import { apiErrorMessage, formatFileSize } from '@/lib/salesAssistant';
import type { CampaignInput, CampaignPreview } from '@/types/leadCampaign.types';
import type { MessageTemplate, SalesDocument, TemplateVariable } from '@/types/salesAssistant.types';
import type { EmailAttachment, EmailSendAs } from '@/types/teleSales.types';

// Keep in sync with MAX_TOTAL_ATTACHMENT_BYTES in the backend emailService.
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

interface EmailCampaignDialogProps {
  /** The ticked records, frozen when the dialog opens. */
  ids: string[];
  onClose: () => void;
  /** The campaign has started — clear the selection. */
  onStarted: () => void;
}

/**
 * Email the records ticked in the Data tab: write one message (or pick a
 * template), check who gets it, send. Mount it only while open, so each opening
 * starts clean.
 */
export function EmailCampaignDialog({ ids, onClose, onStarted }: EmailCampaignDialogProps) {
  const navigate = useNavigate();
  const sender = useEmailSender('sales');
  const [requestKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [documents, setDocuments] = useState<SalesDocument[]>([]);
  const [variables, setVariables] = useState<TemplateVariable[]>([]);

  const [templateId, setTemplateId] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [sendAs, setSendAs] = useState<EmailSendAs>('shared');
  const [subject, setSubject] = useState('');
  const [rtl, setRtl] = useState(false);
  const [files, setFiles] = useState<EmailAttachment[]>([]);
  const [uploading, setUploading] = useState(false);

  const [busy, setBusy] = useState(false);
  // The message as it was checked: exactly what gets sent.
  const [checked, setChecked] = useState<{ input: CampaignInput; preview: CampaignPreview } | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastFocused = useRef<'subject' | 'body'>('body');

  useEffect(() => {
    // Product templates need a product picked, which a campaign has no place for.
    getMessageTemplates({ channel: 'email', status: 'active' })
      .then((r) => setTemplates(r.data.filter((t) => t.purpose !== 'product_details')))
      .catch(() => toast.error('Could not load the email templates'));
    getSalesDocuments({ status: 'active', limit: 200 })
      .then((r) => setDocuments(r.data))
      .catch(() => toast.error('Could not load the sales documents'));
    getTemplateVariables()
      .then((r) => setVariables(r.data.filter((v) => v.group !== 'product')))
      .catch(() => { /* the message can be written without them */ });
  }, []);

  const bodyText = () => (editorRef.current?.innerText ?? '').trim();
  const document_ = documents.find((d) => d._id === documentId);
  const attachedBytes = files.reduce((sum, f) => sum + (f.fileSize ?? 0), 0) + (document_?.file.fileSize ?? 0);

  const pickTemplate = async (id: string) => {
    if (bodyText() || subject.trim()) {
      const ok = await Swal.fire({
        title: 'Replace the message?',
        text: 'The subject and message you have now will be replaced by the template.',
        icon: 'question', showCancelButton: true, confirmButtonText: 'Replace', confirmButtonColor: '#003A8F',
      });
      if (!ok.isConfirmed) return;
    }
    const template = templates.find((t) => t._id === id);
    setTemplateId(id);
    setSubject(template?.subject ?? '');
    if (editorRef.current) editorRef.current.innerHTML = template?.body ?? '';
    // A catalog template goes out with the catalog, and so on — as on a single email.
    setDocumentId(documents.find((d) => d.type === (template?.purpose as string))?._id ?? '');
  };

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  };

  const addLink = async () => {
    const selection = window.getSelection();
    const range = selection?.rangeCount && editorRef.current?.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange() : null;
    const { value } = await Swal.fire({
      title: 'Add a link', input: 'text', inputPlaceholder: 'https://…', showCancelButton: true, confirmButtonColor: '#003A8F',
    });
    const url = String(value ?? '').trim();
    if (!url) return;
    const href = /^(https?:\/\/|mailto:|tel:)/i.test(url) ? url : `https://${url}`;
    editorRef.current?.focus();
    if (range) {
      const current = window.getSelection();
      current?.removeAllRanges();
      current?.addRange(range);
    }
    if (range && !range.collapsed) { document.execCommand('createLink', false, href); return; }
    // Built as an element, so characters in the address cannot become markup.
    const a = document.createElement('a');
    a.href = href;
    a.textContent = url;
    document.execCommand('insertHTML', false, a.outerHTML);
  };

  const insertVariable = (key: string) => {
    if (!key) return;
    const token = `{{${key}}}`;
    const input = subjectRef.current;
    if (lastFocused.current === 'subject' && input) {
      const at = input.selectionStart ?? subject.length;
      setSubject(subject.slice(0, at) + token + subject.slice(input.selectionEnd ?? at));
      return;
    }
    exec('insertText', token);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (html) document.execCommand('insertHTML', false, cleanPastedHtml(html));
    else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  };

  const addFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    let total = attachedBytes;
    setUploading(true);
    for (const file of picked) {
      if (total + file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${file.name} would exceed the ${formatFileSize(MAX_ATTACHMENT_BYTES)} total attachment limit`);
        continue;
      }
      try {
        const { data } = await uploadFile(file);
        total += file.size;
        setFiles((p) => [...p, { fileId: data.fileId, fileName: file.name, fileType: data.fileType || file.type, fileSize: file.size }]);
      } catch (error) {
        toast.error(`${file.name}: ${apiErrorMessage(error, 'Upload failed')}`);
      }
    }
    setUploading(false);
  };

  const review = async () => {
    if (!subject.trim()) { toast.error('Write a subject'); return; }
    if (!bodyText()) { toast.error('Write a message'); return; }
    if (attachedBytes > MAX_ATTACHMENT_BYTES) {
      toast.error(`Attachments are over the ${formatFileSize(MAX_ATTACHMENT_BYTES)} total limit`);
      return;
    }
    const html = editorRef.current?.innerHTML ?? '';
    const input: CampaignInput = {
      ids,
      subject: subject.trim(),
      message: rtl ? `<div dir="rtl" style="text-align:right">${html}</div>` : html,
      templateId: templateId || undefined,
      documentId: documentId || undefined,
      attachments: files,
      sendAs,
    };
    setBusy(true);
    try {
      const { data } = await previewCampaign(input);
      setChecked({ input, preview: data });
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not check the campaign'));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!checked) return;
    setBusy(true);
    try {
      const { message } = await startCampaign({ ...checked.input, requestKey });
      toast.success(message, {
        description: 'You can leave this page; sending continues.',
        action: { label: 'View progress', onClick: () => navigate('/tele-sales/campaigns') },
      });
      onStarted();
      onClose();
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not start the campaign'));
      setBusy(false);
    }
  };

  const close = async () => {
    if (subject.trim() || bodyText() || files.length) {
      const ok = await Swal.fire({
        title: 'Discard this campaign?', text: 'The message will not be saved.', icon: 'warning',
        showCancelButton: true, confirmButtonText: 'Discard', confirmButtonColor: '#ef4444',
      });
      if (!ok.isConfirmed) return;
    }
    onClose();
  };

  const tool = (label: string, icon: React.ReactNode, onClick: () => void, pressed?: boolean) => (
    <button
      type="button" title={label} aria-label={label} aria-pressed={pressed}
      // Keep the caret in the message.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`p-1.5 rounded transition-colors hover:bg-surface-container-high hover:text-on-surface ${pressed ? 'bg-surface-container-high text-on-surface' : 'text-on-surface-variant'}`}
    >
      {icon}
    </button>
  );

  const preview = checked?.preview;

  return (
    <div className="form-dialog-overlay">
      <div className="form-dialog-content max-w-3xl max-h-[92vh] flex flex-col" role="dialog" aria-modal="true" aria-labelledby="campaign-title">
        <div className="flex items-center justify-between p-6 pb-4 border-b border-outline-variant/20">
          <div>
            <h2 id="campaign-title" className="text-xl font-semibold text-on-surface">{preview ? 'Check before sending' : 'Send Email Campaign'}</h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {plural(ids.length, 'record')} selected. Each one gets a separate email and cannot see the others.
            </p>
          </div>
          <button type="button" onClick={close} disabled={busy} className="text-on-surface-variant hover:text-on-surface" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        {/* Kept mounted while checking, so going back finds the message as it was. */}
        <div className={`flex-1 overflow-y-auto p-6 space-y-4 ${preview ? 'hidden' : ''}`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <span className="form-label">Template</span>
              <CustomSelect
                label="Template" value={templateId} onChange={pickTemplate}
                options={[{ value: '', label: 'Write a new message' }, ...templates.map((t) => ({ value: t._id, label: t.name }))]}
              />
            </div>
            <div>
              <span className="form-label">From</span>
              <CustomSelect
                label="From" value={sendAs} onChange={(v) => setSendAs(v as EmailSendAs)}
                options={[
                  { value: 'shared', label: senderLabel(sender?.mailbox, sender?.name) || 'Sales mailbox' },
                  ...(sender?.personal ? [{ value: 'personal', label: senderLabel(sender.personal.mailbox, sender.personal.name) }] : []),
                ]}
              />
            </div>
          </div>

          <div>
            <label htmlFor="campaign-subject" className="form-label">Subject <span className="text-error">*</span></label>
            <Input
              ref={subjectRef} id="campaign-subject" dir="auto" maxLength={250} value={subject}
              onChange={(e) => setSubject(e.target.value)} onFocus={() => { lastFocused.current = 'subject'; }}
            />
          </div>

          <div>
            <span id="campaign-body-label" className="form-label">Message <span className="text-error">*</span></span>
            <div className="rounded-xl border border-outline-variant/40 bg-surface-container-lowest">
              <div className="flex flex-wrap items-center gap-0.5 border-b border-outline-variant/20 px-2 py-1">
                {tool('Bold', <Bold className="w-4 h-4" />, () => exec('bold'))}
                {tool('Italic', <Italic className="w-4 h-4" />, () => exec('italic'))}
                {tool('Underline', <Underline className="w-4 h-4" />, () => exec('underline'))}
                {tool('Bulleted list', <List className="w-4 h-4" />, () => exec('insertUnorderedList'))}
                {tool('Numbered list', <ListOrdered className="w-4 h-4" />, () => exec('insertOrderedList'))}
                {tool('Link', <Link2 className="w-4 h-4" />, addLink)}
                {tool('Right to left (Arabic)', rtl ? <PilcrowRight className="w-4 h-4" /> : <PilcrowLeft className="w-4 h-4" />, () => setRtl((v) => !v), rtl)}
                <select
                  aria-label="Insert a detail" value="" onChange={(e) => insertVariable(e.target.value)}
                  className="ml-auto max-w-[14rem] cursor-pointer rounded-lg bg-surface-container-high px-2 py-1 text-xs text-on-surface outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <option value="">Insert name, company…</option>
                  {variables.filter((v) => documentId || v.group !== 'document').map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                </select>
              </div>
              <div
                ref={editorRef} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="campaign-body-label"
                dir={rtl ? 'rtl' : 'ltr'} onPaste={handlePaste} onFocus={() => { lastFocused.current = 'body'; }}
                className="gmail-compose-body min-h-[220px] max-h-[40vh] overflow-y-auto px-4 py-3 text-sm text-on-surface outline-none"
              />
            </div>
            <p className="mt-1.5 text-xs text-on-surface-variant">
              Text like <code className="font-mono">{'{{lead.firstName}}'}</code> is replaced with each record's own details.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <span className="form-label">Attach a sales document</span>
              <CustomSelect
                label="Attach a sales document" value={documentId} onChange={setDocumentId}
                options={[{ value: '', label: 'None' }, ...documents.map((d) => ({ value: d._id, label: d.name }))]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" multiple hidden onChange={addFiles} />
              <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />} Attach files
              </Button>
              {files.map((f) => (
                <span key={f.fileId} className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-high px-3 py-1 text-xs text-on-surface">
                  {f.fileName} <span className="text-on-surface-variant">{formatFileSize(f.fileSize)}</span>
                  <button type="button" aria-label={`Remove ${f.fileName}`} onClick={() => setFiles((p) => p.filter((x) => x.fileId !== f.fileId))} className="hover:text-error"><X className="w-3 h-3" /></button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {preview && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
            <div className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 space-y-2">
              <p className="flex items-center gap-2 font-semibold text-on-surface">
                <CheckCircle2 className="w-4 h-4 text-primary" />
                {preview.ready.toLocaleString()} of {plural(preview.total, 'record')} will receive it
                {preview.ready > 0 && <span className="font-normal text-on-surface-variant">(about {plural(preview.minutes, 'minute')} to send)</span>}
              </p>
              {preview.skipped.length > 0 && (
                <ul className="pl-6 text-on-surface-variant">
                  {preview.skipped.map((s) => <li key={s.key}>{s.count.toLocaleString()} left out: {s.reason}</li>)}
                </ul>
              )}
            </div>
            {(preview.alreadySent > 0 || preview.missing.length > 0) && (
              <div className="rounded-xl border border-accent-orange-700/30 bg-accent-orange-700/5 p-4 space-y-1.5 text-on-surface">
                {preview.alreadySent > 0 && (
                  <p className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-accent-orange-700" />{plural(preview.alreadySent, 'recipient')} already received this template and will get it again.</p>
                )}
                {preview.missing.map((m) => (
                  <p key={m.key} className="flex gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-accent-orange-700" />
                    “{variables.find((v) => v.key === m.key)?.label ?? m.key}” is empty for {plural(m.count, 'recipient')}; the email will show nothing there.
                  </p>
                ))}
              </div>
            )}
            {preview.sample && (
              <div className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest">
                <div className="border-b border-outline-variant/20 px-4 py-3">
                  <p className="text-xs text-on-surface-variant">Example: the email to {preview.sample.name} ({preview.sample.email})</p>
                  <p dir="auto" className="mt-1 font-semibold text-on-surface">{preview.sample.subject}</p>
                </div>
                {/* Sanitised by the API, like every stored email body. */}
                <div className="email-body-content px-4 py-3 text-on-surface" dangerouslySetInnerHTML={{ __html: preview.sample.body }} />
                {(document_ || files.length > 0) && (
                  <p className="flex items-center gap-2 border-t border-outline-variant/20 px-4 py-2.5 text-xs text-on-surface-variant">
                    <Paperclip className="w-3.5 h-3.5" />{[document_?.file.fileName, ...files.map((f) => f.fileName)].filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3 p-6 pt-4 border-t border-outline-variant/20">
          {preview ? (
            <>
              <Button type="button" variant="outline" onClick={() => setChecked(null)} disabled={busy} className="gap-2"><ArrowLeft className="w-4 h-4" /> Back to edit</Button>
              <Button type="button" onClick={send} disabled={busy || preview.ready === 0} className="gap-2">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send {plural(preview.ready, 'email')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={close} disabled={busy}>Cancel</Button>
              <Button type="button" onClick={review} disabled={busy || uploading} className="gap-2">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Check recipients
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
