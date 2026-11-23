import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Minus, Maximize2, Minimize2, Paperclip, Trash2, Link2, Bold, Italic,
  Underline, Strikethrough, List, ListOrdered, RemoveFormatting, Type, Send,
  Loader2, FileText, Image as ImageIcon, AlertCircle, ChevronDown, Undo2, Redo2,
  ALargeSmall, Baseline, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  IndentDecrease, IndentIncrease, Quote, PilcrowLeft, PilcrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import * as teleSalesApi from '@/api/teleSalesApi';
import { cn } from '@/lib/utils';
import { useAppSelector } from '@/redux/hooks/hooks';
import { senderLabel, useEmailSender, type EmailSenderKind } from '@/hooks/useEmailSender';
import { suggestEmailContacts, type EmailContactSuggestion } from '@/api/emailContactApi';
import { cleanPastedHtml, EMAIL_COLORS, EMAIL_FONTS, EMAIL_FONT_SIZES } from '@/lib/emailHtml';
import type { EmailAttachment, EmailSendAs, LeadEmail, LeadEmailResponse, SendLeadEmailData, ThreadEmail } from '@/types/teleSales.types';

// Mirrors the server-side cap in emailService.js — Microsoft Graph's simple
// sendMail rejects anything much beyond this once base64 inflates it.
// Keep in sync with MAX_TOTAL_ATTACHMENT_BYTES in the backend emailService.
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type WindowState = 'normal' | 'minimized' | 'maximized';

/** A file being attached: uploaded to GridFS first, then referenced by fileId. */
interface PendingAttachment {
  localId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  fileId?: string;
  uploading: boolean;
  error?: string;
}

export interface GmailComposeProps {
  /** Lead the message is sent from — scopes the API call and the history tab.
   *  Omit for a standalone message composed from the leads toolbar. */
  leadId?: string;
  open: boolean;
  onClose: () => void;
  defaultTo?: string[];
  defaultSubject?: string;
  /** Prefilled HTML body (a rendered template). The agent can still edit it. */
  defaultBody?: string;
  /** Files already stored in GridFS to attach on open (a sales document). */
  defaultAttachments?: EmailAttachment[];
  /** Override the send call — the sales assistant routes through its own
   *  endpoint so the audit trail knows which template / product / document
   *  produced the message. Receives the exact payload the default send uses. */
  submit?: (payload: SendLeadEmailData) => Promise<LeadEmailResponse>;
  /** Company / contact name shown in the window header for context. */
  contextLabel?: string;
  /** The shared mailbox the "From" row offers next to the employee's own:
   *  sales for lead mail (default), support for ticket mail. */
  senderKind?: EmailSenderKind;
  /** Message being answered — sends through the reply endpoint so the lead
   *  sees a normal threaded conversation. Recipients / subject are prefilled. */
  replyTo?: ThreadEmail | null;
  /** With replyTo: also Cc everyone else on that message (To + Cc), never our own mailboxes. */
  replyAll?: boolean;
  onSent?: (email: LeadEmail) => void;
}

const formatFileSize = (bytes: number) => {
  if (!bytes) return '0 KB';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${Math.round((bytes / Math.pow(k, i)) * 10) / 10} ${sizes[i]}`;
};

const isValidEmail = (value: string) => EMAIL_PATTERN.test(value);

/** Pull the API's message off an axios error, falling back to a readable default. */
const apiErrorMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

/** Split pasted or typed text on the separators Gmail also accepts. */
const splitAddresses = (value: string) =>
  value
    .split(/[,;\s]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

// ─── Recipient field ──────────────────────────────────────────────────────────

const SOURCE_LABELS: Record<EmailContactSuggestion['source'], string> = {
  recent: 'Recent',
  employee: 'Employee',
  customer: 'Customer',
  lead: 'Lead',
};

/** Type-ahead suggestions for what is being typed, debounced; [] when empty. */
function useContactSuggestions(query: string, exclude: string[]) {
  const userId = useAppSelector((st) => (st.auth.user as { _id?: string } | null)?._id ?? '');
  // Results remember the query they answer, so a list for "sa" is never shown
  // (or picked with Enter) while "sam@acme.com" is still loading.
  const [result, setResult] = useState<{ q: string; items: EmailContactSuggestion[] }>({ q: '', items: [] });
  const q = query.trim();
  useEffect(() => {
    if (!q || /[,;]/.test(q)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      suggestEmailContacts(q, userId, controller.signal)
        .then((items) => setResult({ q, items }))
        .catch(() => { /* suggestions are a convenience — typing still works */ });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [q, userId]);
  return q && result.q === q ? result.items.filter((i) => !exclude.includes(i.email)) : [];
}

function RecipientField({
  label, values, onChange, autoFocus, trailing,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  autoFocus?: boolean;
  trailing?: React.ReactNode;
}) {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  // Arrowed into the list: Enter takes the highlighted suggestion even when
  // the typed text is already a complete address.
  const [navigated, setNavigated] = useState(false);
  const suggestions = useContactSuggestions(draft, values);
  const showList = focused && suggestions.length > 0;
  const listId = `recipients-${label.toLowerCase()}-list`;
  const activeIndex = Math.min(active, Math.max(suggestions.length - 1, 0));

  const commit = (raw: string) => {
    const additions = splitAddresses(raw).filter((a) => !values.includes(a));
    if (additions.length) onChange([...values, ...additions]);
    setDraft('');
    setActive(0);
    setNavigated(false);
  };

  const pick = (s: EmailContactSuggestion) => {
    if (!values.includes(s.email)) onChange([...values, s.email]);
    setDraft('');
    setActive(0);
    setNavigated(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showList && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + suggestions.length) % suggestions.length);
      setNavigated(true);
      return;
    }
    if (showList && e.key === 'Escape') {
      // Close the list only — the window's Escape handler must not minimise.
      e.nativeEvent.stopImmediatePropagation();
      setFocused(false);
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') {
      // A complete address typed out goes in as typed, unless the writer
      // arrowed to a suggestion; otherwise Enter/Tab take the highlighted one.
      const typedIsAddress = isValidEmail(draft.trim().toLowerCase());
      if (showList && (e.key === 'Enter' || e.key === 'Tab') && (navigated || !typedIsAddress)) {
        e.preventDefault();
        pick(suggestions[activeIndex]);
        return;
      }
      if (draft.trim()) {
        e.preventDefault();
        commit(draft);
      }
      return;
    }
    // Backspace on an empty box pulls the last chip back for editing.
    if (e.key === 'Backspace' && !draft && values.length) {
      e.preventDefault();
      onChange(values.slice(0, -1));
      setDraft(values[values.length - 1]);
    }
  };

  return (
    <div className="relative flex items-start gap-2 border-b border-outline-variant/40 px-4 py-2 min-h-[42px]">
      <span className="text-sm text-on-surface-variant pt-1.5 w-9 shrink-0">{label}</span>
      <div className="flex-1 flex flex-wrap items-center gap-1.5 py-1">
        {values.map((address) => (
          <span
            key={address}
            className={cn(
              'group inline-flex items-center gap-1 rounded-full pl-2.5 pr-1 py-0.5 text-[13px] max-w-full',
              isValidEmail(address)
                ? 'bg-surface-container-high text-on-surface'
                : 'bg-error/10 text-error ring-1 ring-error/30',
            )}
            title={isValidEmail(address) ? address : `${address} is not a valid email address`}
          >
            <span className="truncate">{address}</span>
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== address))}
              className="rounded-full p-0.5 opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10"
              aria-label={`Remove ${address}`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          autoFocus={autoFocus}
          onChange={(e) => {
            // Pasting a whole list should chip it up immediately.
            if (/[,;]/.test(e.target.value)) commit(e.target.value);
            else { setDraft(e.target.value); setActive(0); setNavigated(false); setFocused(true); }
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (draft.trim()) commit(draft);
          }}
          className="flex-1 min-w-[140px] bg-transparent text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
          placeholder={values.length ? '' : 'Recipients'}
          aria-label={label}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
        />
      </div>
      {trailing && <div className="flex items-center gap-2 pt-1 shrink-0">{trailing}</div>}

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute left-12 right-4 top-full z-20 mt-0.5 max-h-72 overflow-y-auto rounded-lg border border-outline-variant/40 bg-surface-container-lowest py-1 shadow-xl"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.email}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              // mousedown, so the input's blur doesn't commit the half-typed text first
              onMouseDown={(e) => { e.preventDefault(); pick(s); }}
              onMouseEnter={() => { setActive(i); setNavigated(true); }}
              className={cn(
                'flex items-center gap-3 px-3 py-1.5 cursor-pointer',
                i === activeIndex ? 'bg-surface-container-high' : 'hover:bg-surface-container',
              )}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary uppercase">
                {(s.name || s.email).charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                {s.name && <span className="block truncate text-sm text-on-surface">{s.name}</span>}
                <span className={cn('block truncate', s.name ? 'text-xs text-on-surface-variant' : 'text-sm text-on-surface')}>
                  {s.email}
                </span>
              </span>
              <span className="shrink-0 text-[10px] uppercase tracking-wide text-on-surface-variant/80">
                {SOURCE_LABELS[s.source]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Formatting toolbar ───────────────────────────────────────────────────────

function ToolbarButton({
  icon, title, onAction, active,
}: { icon: React.ReactNode; title: string; onAction: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      // Keep the caret inside the editor: focus must not move on click.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onAction}
      className={cn(
        'p-1.5 rounded transition-colors text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface',
        active && 'bg-surface-container-high text-on-surface',
      )}
    >
      {icon}
    </button>
  );
}

/** A toolbar button that opens a small menu above it; closes on pick, outside click or Escape. */
function ToolbarMenu({
  title, trigger, children, width = 'w-44',
}: {
  title: string;
  trigger: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setOpen(false); }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex items-center gap-0.5 px-1.5 py-1.5 rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface',
          open && 'bg-surface-container-high text-on-surface',
        )}
      >
        {trigger}
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>
      {open && (
        <div
          role="menu"
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            'absolute bottom-full left-0 z-30 mb-1 rounded-lg border border-outline-variant/40 bg-surface-container-lowest p-1 shadow-xl',
            width,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function MenuItem({ label, onPick, style, active }: { label: string; onPick: () => void; style?: React.CSSProperties; active?: boolean }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={!!active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      style={style}
      className={cn(
        'flex w-full items-center rounded px-2.5 py-1.5 text-left text-sm text-on-surface hover:bg-surface-container-high',
        active && 'bg-surface-container-high font-medium',
      )}
    >
      {label}
    </button>
  );
}

function ColorGrid({ title, onPick, resetLabel, onReset }: { title: string; onPick: (c: string) => void; resetLabel: string; onReset: () => void }) {
  return (
    <div>
      <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-variant">{title}</p>
      <div className="grid grid-cols-7 gap-1 p-1">
        {EMAIL_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={`${title} ${c}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(c)}
            className="h-5 w-5 rounded-sm ring-1 ring-black/10 hover:scale-110 transition-transform dark:ring-white/20"
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onReset}
        className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-on-surface-variant hover:bg-surface-container-high"
      >
        {resetLabel}
      </button>
    </div>
  );
}

/** Which formatting is on at the caret, for the toolbar's pressed states. */
const FORMAT_STATES = [
  'bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList',
  'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull',
] as const;
type FormatState = Partial<Record<(typeof FORMAT_STATES)[number], boolean>>;

const Divider = () => <span className="mx-1 h-4 w-px bg-outline-variant/50" />;

// ─── Compose window ───────────────────────────────────────────────────────────

export default function GmailCompose({
  leadId, open, onClose, defaultTo = [], defaultSubject = '', defaultBody = '', defaultAttachments = [],
  contextLabel, senderKind = 'sales', replyTo = null, replyAll = false, onSent, submit,
}: GmailComposeProps) {
  const sender = useEmailSender(senderKind);
  const [sendAs, setSendAs] = useState<EmailSendAs>('shared');
  const [windowState, setWindowState] = useState<WindowState>('normal');
  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fontLabel, setFontLabel] = useState(EMAIL_FONTS[0].label);
  const [formats, setFormats] = useState<FormatState>({});

  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Selection is lost when the link box takes focus — stash it to restore.
  const savedRange = useRef<Range | null>(null);
  // Mirrors `attachments` so the upload loop can budget against the live total
  // without a stale closure or an impure state updater.
  const attachmentsRef = useRef<PendingAttachment[]>([]);
  useEffect(() => { attachmentsRef.current = attachments; }, [attachments]);

  // The sender info loads after the window opens; the moment the employee's own
  // mailbox is known, lock the "From" to it (there is no shared-mailbox choice).
  useEffect(() => { if (sender?.personal) setSendAs('personal'); }, [sender]);

  // Reset to a clean sheet every time the window is opened.
  useEffect(() => {
    if (!open) return;
    setWindowState('normal');
    // Replying: answer the lead's sender (or the original recipients) and keep the thread subject.
    const replyRecipients = replyTo
      ? (replyTo.direction === 'inbound' && replyTo.from ? [replyTo.from] : replyTo.to)
      : null;
    const replySubject = replyTo
      ? (/^re:/i.test(replyTo.subject) ? replyTo.subject : `Re: ${replyTo.subject}`)
      : null;
    const toList = [...new Set((replyRecipients ?? defaultTo).filter(Boolean).map((t) => t.toLowerCase()))];
    setTo(toList);
    // Reply all: everyone else on the message goes in Cc — minus whoever is
    // already in To and minus our own mailboxes (the one the message reached,
    // the shared sender, the employee's own), so we never mail ourselves.
    const ours = new Set(
      [replyTo?.mailbox, sender?.mailbox, sender?.personal?.mailbox].filter(Boolean).map((m) => String(m).toLowerCase()),
    );
    const replyAllCc = replyTo && replyAll
      ? [...new Set([...(replyTo.to ?? []), ...(replyTo.cc ?? [])].map((a) => a.toLowerCase()))]
          .filter((a) => a && !toList.includes(a) && !ours.has(a))
      : [];
    setCc(replyAllCc);
    setBcc([]);
    setShowCc(replyAllCc.length > 0);
    setShowBcc(false);
    setSubject(replySubject ?? defaultSubject);
    // Pre-attached files are already in GridFS — they arrive ready to send.
    setAttachments(defaultAttachments.map((a) => ({
      localId: `pre-${a.fileId}`,
      fileName: a.fileName,
      fileSize: a.fileSize ?? 0,
      fileType: a.fileType ?? 'application/octet-stream',
      fileId: a.fileId,
      uploading: false,
    })));
    setShowLinkInput(false);
    setSending(false);
    setFontLabel(EMAIL_FONTS[0].label);
    // Every message must go out from the current employee's own mailbox when it
    // is available; the shared mailbox is only a fallback for an address we
    // cannot send as.
    setSendAs(sender?.personal ? 'personal' : 'shared');
    if (editorRef.current) {
      editorRef.current.innerHTML = defaultBody;
      // With recipients already filled in, the cursor belongs in the message.
      if (defaultTo.length) editorRef.current.focus();
    }
    // defaultTo/defaultSubject/defaultBody are read once per open on purpose —
    // retyping the subject must not be undone by a parent re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const totalAttachmentBytes = useMemo(
    () => attachments.reduce((sum, a) => sum + a.fileSize, 0),
    [attachments],
  );
  const uploading = attachments.some((a) => a.uploading);

  const bodyIsEmpty = () => !(editorRef.current?.innerText ?? '').trim();

  const hasContent = useCallback(
    () => to.length > 0 || cc.length > 0 || bcc.length > 0 || subject.trim() !== '' ||
      attachments.length > 0 || !bodyIsEmpty(),
    [to, cc, bcc, subject, attachments],
  );

  // ── Attachments ────────────────────────────────────────────────────────────

  const uploadFiles = useCallback(async (files: File[]) => {
    let runningTotal = attachmentsRef.current.reduce((sum, a) => sum + a.fileSize, 0);

    for (const file of files) {
      if (runningTotal + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        toast.error(
          `${file.name} would exceed the ${formatFileSize(MAX_TOTAL_ATTACHMENT_BYTES)} total attachment limit`,
        );
        continue;
      }
      runningTotal += file.size;

      const localId = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
      setAttachments((prev) => [...prev, {
        localId,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'application/octet-stream',
        uploading: true,
      }]);

      try {
        const uploaded = await teleSalesApi.uploadFile(file);
        setAttachments((prev) => prev.map((a) =>
          a.localId === localId
            ? { ...a, uploading: false, fileId: uploaded.data.fileId, fileType: uploaded.data.fileType || a.fileType }
            : a));
      } catch (err) {
        const message = apiErrorMessage(err, 'Upload failed');
        setAttachments((prev) => prev.map((a) =>
          a.localId === localId ? { ...a, uploading: false, error: message } : a));
        toast.error(`${file.name}: ${message}`);
      }
    }
  }, []);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length) uploadFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) uploadFiles(files);
  };

  // ── Rich text ──────────────────────────────────────────────────────────────

  /** Read the formatting at the caret for the toolbar's pressed states. */
  const refreshFormats = useCallback(() => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.anchorNode || !editor.contains(sel.anchorNode)) return;
    const next: FormatState = {};
    for (const cmd of FORMAT_STATES) {
      try { next[cmd] = document.queryCommandState(cmd); } catch { next[cmd] = false; }
    }
    setFormats(next);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.addEventListener('selectionchange', refreshFormats);
    return () => document.removeEventListener('selectionchange', refreshFormats);
  }, [open, refreshFormats]);

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus();
    // Inline CSS (span style="…") rather than <font>, so the formatting reads
    // the same in Gmail, Outlook and our own thread view.
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(command, false, value);
    refreshFormats();
  };

  /**
   * Take a colour off the selected text, so it falls back to the reader's own
   * default (writing #000000 would stay black on a dark-themed mail client).
   */
  const clearColor = (prop: 'color' | 'background-color') => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount || !editor.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    const touched: HTMLElement[] = [];
    // Elements inside the selection, plus the ones wrapping its start and end.
    editor.querySelectorAll<HTMLElement>('*').forEach((el) => {
      if (range.intersectsNode(el)) touched.push(el);
    });
    for (const end of [range.startContainer, range.endContainer]) {
      let el: Node | null = end;
      while (el && el !== editor) {
        if (el instanceof HTMLElement && !touched.includes(el)) touched.push(el);
        el = el.parentNode;
      }
    }
    touched.forEach((el) => {
      el.style.removeProperty(prop);
      if (prop === 'color') el.removeAttribute('color');
      if (!el.getAttribute('style')) el.removeAttribute('style');
    });
    refreshFormats();
  };

  /** Paragraph direction for the block(s) at the caret — Arabic needs RTL. */
  const setDirection = (dir: 'rtl' | 'ltr') => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const blockOf = (node: Node | null): HTMLElement | null => {
      let el: Node | null = node;
      while (el && el !== editor) {
        if (el instanceof HTMLElement && /^(P|DIV|LI|BLOCKQUOTE|H[1-6]|UL|OL)$/.test(el.tagName)) return el;
        el = el.parentNode;
      }
      return null;
    };
    const sel = window.getSelection();
    if (!sel?.anchorNode || !editor.contains(sel.anchorNode)) {
      // No caret in the message: apply to all of it, inside the HTML that is
      // sent (a dir on the editor element itself would not go out).
      const wrap = document.createElement('div');
      wrap.setAttribute('dir', dir);
      wrap.style.textAlign = dir === 'rtl' ? 'right' : 'left';
      while (editor.firstChild) wrap.appendChild(editor.firstChild);
      editor.appendChild(wrap);
      return;
    }
    // Loose text right in the editor gets its own block first.
    if (!blockOf(sel.anchorNode)) document.execCommand('formatBlock', false, 'div');
    const blocks = new Set<HTMLElement>();
    const first = blockOf(sel.anchorNode);
    const last = blockOf(sel.focusNode);
    if (first) blocks.add(first);
    if (last) blocks.add(last);
    // Everything between the two ends of a multi-paragraph selection.
    if (first && last && first !== last) {
      editor.querySelectorAll<HTMLElement>('p, div, li, blockquote, h1, h2, h3, h4, h5, h6').forEach((b) => {
        if (sel.containsNode(b, true)) blocks.add(b);
      });
    }
    blocks.forEach((b) => {
      b.setAttribute('dir', dir);
      b.style.textAlign = dir === 'rtl' ? 'right' : 'left';
    });
  };

  const openLinkInput = () => {
    const selection = window.getSelection();
    savedRange.current = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    setLinkDraft('');
    setShowLinkInput(true);
  };

  const applyLink = () => {
    const url = linkDraft.trim();
    if (!url) { setShowLinkInput(false); return; }
    const href = /^(https?:\/\/|mailto:|tel:)/i.test(url) ? url : `https://${url}`;

    editorRef.current?.focus();
    if (savedRange.current) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(savedRange.current);
    }

    const selection = window.getSelection();
    if (selection && selection.toString()) {
      document.execCommand('createLink', false, href);
    } else {
      // Nothing highlighted — drop the URL in as its own link, like Gmail does.
      document.execCommand('insertHTML', false, `<a href="${href}">${href}</a>`);
    }
    setShowLinkInput(false);
    setLinkDraft('');
  };

  // Paste keeps the formatting (bold, lists, colours, fonts…) like Gmail and
  // Outlook do, cleaned to what the server will keep; Ctrl+Shift+V pastes plain text.
  const plainPaste = useRef(false);
  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const html = plainPaste.current ? '' : e.clipboardData.getData('text/html');
    plainPaste.current = false;
    if (html) {
      document.execCommand('insertHTML', false, cleanPastedHtml(html));
    } else {
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    }
  };

  // ── Send / discard ─────────────────────────────────────────────────────────

  const handleSend = async () => {
    const recipients = [...to, ...cc, ...bcc];
    if (to.length === 0) { toast.error('Add at least one recipient'); return; }

    const invalid = recipients.find((a) => !isValidEmail(a));
    if (invalid) { toast.error(`"${invalid}" is not a valid email address`); return; }

    if (!subject.trim()) {
      const confirmed = await Swal.fire({
        title: 'Send without a subject?',
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Send anyway',
        confirmButtonColor: '#003A8F',
      });
      if (!confirmed.isConfirmed) return;
    }

    if (uploading) { toast.error('Wait for attachments to finish uploading'); return; }

    const ready: EmailAttachment[] = attachments
      .filter((a) => a.fileId && !a.error)
      .map((a) => ({ fileId: a.fileId!, fileName: a.fileName, fileType: a.fileType, fileSize: a.fileSize }));

    if (ready.length === 0 && bodyIsEmpty()) { toast.error('Write a message before sending'); return; }

    setSending(true);
    try {
      const payload = {
        to,
        cc,
        bcc,
        subject: subject.trim() || '(no subject)',
        message: editorRef.current?.innerHTML ?? '',
        attachments: ready,
        sendAs: sender?.personal ? sendAs : 'shared',
      };
      const response = submit
        ? await submit(payload)
        : leadId && replyTo
          ? await teleSalesApi.replyLeadEmail(leadId, replyTo._id, payload)
          : leadId
            ? await teleSalesApi.sendLeadEmail(leadId, payload)
            : await teleSalesApi.sendComposedEmail(payload);
      toast.success('Message sent');
      onSent?.(response.data);
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to send the message'));
    } finally {
      setSending(false);
    }
  };

  const handleDiscard = async () => {
    if (hasContent()) {
      const confirmed = await Swal.fire({
        title: 'Discard this draft?',
        text: 'The message will not be saved.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Discard',
        confirmButtonColor: '#ef4444',
      });
      if (!confirmed.isConfirmed) return;
    }
    onClose();
  };

  // Escape tucks the window away rather than losing the draft.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || windowState === 'minimized') return;
      // A confirm dialog on top owns Escape — let it close itself first.
      if (document.querySelector('.swal2-container')) return;
      setWindowState('minimized');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, windowState]);

  if (!open) return null;

  const headerTitle = windowState === 'minimized' && subject.trim() ? subject.trim() : replyTo ? (replyAll ? 'Reply all' : 'Reply') : 'New Message';

  // ── Window chrome ──────────────────────────────────────────────────────────

  const header = (
    <div
      className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#404040] text-white rounded-t-lg cursor-pointer select-none"
      onClick={() => windowState === 'minimized' && setWindowState('normal')}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium truncate">{headerTitle}</p>
        {contextLabel && windowState !== 'minimized' && (
          <p className="text-[11px] text-white/60 truncate">to {contextLabel}</p>
        )}
      </div>
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          title={windowState === 'minimized' ? 'Expand' : 'Minimize'}
          aria-label={windowState === 'minimized' ? 'Expand' : 'Minimize'}
          onClick={(e) => { e.stopPropagation(); setWindowState(windowState === 'minimized' ? 'normal' : 'minimized'); }}
          className="p-1.5 rounded hover:bg-white/15"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          title={windowState === 'maximized' ? 'Exit full screen' : 'Full screen'}
          aria-label={windowState === 'maximized' ? 'Exit full screen' : 'Full screen'}
          onClick={(e) => { e.stopPropagation(); setWindowState(windowState === 'maximized' ? 'normal' : 'maximized'); }}
          className="p-1.5 rounded hover:bg-white/15"
        >
          {windowState === 'maximized' ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          title="Save & close"
          aria-label="Close"
          onClick={(e) => { e.stopPropagation(); handleDiscard(); }}
          className="p-1.5 rounded hover:bg-white/15"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const windowClasses = cn(
    'flex flex-col bg-surface-container-lowest shadow-2xl border border-outline-variant/30 pointer-events-auto',
    windowState === 'minimized' && 'w-[320px] rounded-t-lg',
    windowState === 'normal' && 'w-[min(560px,calc(100vw-2rem))] h-[min(620px,calc(100vh-2rem))] rounded-t-lg',
    windowState === 'maximized' && 'w-[min(960px,calc(100vw-4rem))] h-[min(85vh,860px)] rounded-lg',
  );

  const composeWindow = (
    <div className={windowClasses} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
      {header}

      {/* Hidden rather than unmounted while minimized, so the draft survives. */}
      <div className={cn('flex flex-col flex-1 min-h-0', windowState === 'minimized' && 'hidden')}>
        {/* Header rows: From / To / Cc / Bcc / Subject */}
        <div className="shrink-0">
          {sender?.mailbox && (
            <div className="flex items-center gap-2 border-b border-outline-variant/40 px-4 py-2">
              <span className="text-sm text-on-surface-variant w-9 shrink-0">From</span>
              {/* Mail always goes out from the current employee's own address.
                  The shared mailbox is only shown when their address cannot send. */}
              {sender.personal ? (
                <span className="text-sm text-on-surface truncate">
                  {senderLabel(sender.personal.mailbox, sender.personal.name)} (my email)
                </span>
              ) : (
                <span className="text-sm text-on-surface truncate">{senderLabel(sender.mailbox, sender.name)}</span>
              )}
            </div>
          )}

          <RecipientField
            label="To"
            values={to}
            onChange={setTo}
            autoFocus={to.length === 0}
            trailing={
              <>
                {!showCc && (
                  <button type="button" onClick={() => setShowCc(true)}
                    className="text-sm text-on-surface-variant hover:text-on-surface hover:underline">Cc</button>
                )}
                {!showBcc && (
                  <button type="button" onClick={() => setShowBcc(true)}
                    className="text-sm text-on-surface-variant hover:text-on-surface hover:underline">Bcc</button>
                )}
              </>
            }
          />

          {showCc && <RecipientField label="Cc" values={cc} onChange={setCc} autoFocus />}
          {showBcc && <RecipientField label="Bcc" values={bcc} onChange={setBcc} autoFocus />}

          <div className="border-b border-outline-variant/40 px-4 py-2.5">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={250}
              placeholder="Subject"
              aria-label="Subject"
              className="w-full bg-transparent text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
            />
          </div>
        </div>

        {/* Message body */}
        <div className="flex-1 min-h-0 relative">
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onPaste={handlePaste}
            onKeyDown={(e) => {
              plainPaste.current = (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v';
            }}
            onKeyUp={refreshFormats}
            onMouseUp={refreshFormats}
            data-placeholder="Write your message…"
            role="textbox"
            aria-multiline="true"
            aria-label="Message body"
            className={cn(
              'h-full w-full overflow-y-auto px-4 py-3 text-sm text-on-surface outline-none',
              'gmail-compose-body',
            )}
          />
          {dragOver && (
            <div className="absolute inset-2 rounded-lg border-2 border-dashed border-primary bg-primary/5 flex items-center justify-center pointer-events-none">
              <p className="text-sm font-medium text-primary">Drop files to attach</p>
            </div>
          )}
        </div>

        {/* Attachment chips */}
        {attachments.length > 0 && (
          <div className="shrink-0 max-h-28 overflow-y-auto px-4 py-2 border-t border-outline-variant/30 flex flex-wrap gap-2">
            {attachments.map((att) => (
              <div key={att.localId}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs max-w-[240px]',
                  att.error
                    ? 'border-error/40 bg-error/5 text-error'
                    : 'border-outline-variant/40 bg-surface-container-lowest text-on-surface',
                )}>
                {att.uploading
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-on-surface-variant" />
                  : att.error
                    ? <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    : att.fileType.startsWith('image/')
                      ? <ImageIcon className="w-3.5 h-3.5 shrink-0 text-on-surface-variant" />
                      : <FileText className="w-3.5 h-3.5 shrink-0 text-on-surface-variant" />}
                <span className="truncate" title={att.fileName}>{att.fileName}</span>
                <span className="text-on-surface-variant shrink-0">{formatFileSize(att.fileSize)}</span>
                <button type="button" aria-label={`Remove ${att.fileName}`}
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.localId !== att.localId))}
                  className="rounded p-0.5 opacity-60 hover:opacity-100 hover:bg-surface-container-high shrink-0">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            <span className="self-center text-[11px] text-on-surface-variant">
              {formatFileSize(totalAttachmentBytes)} of {formatFileSize(MAX_TOTAL_ATTACHMENT_BYTES)}
            </span>
          </div>
        )}

        {/* Link input */}
        {showLinkInput && (
          <div className="shrink-0 flex items-center gap-2 px-4 py-2 border-t border-outline-variant/30 bg-surface-container-low">
            <Link2 className="w-4 h-4 text-on-surface-variant shrink-0" />
            <input
              value={linkDraft}
              autoFocus
              onChange={(e) => setLinkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
                if (e.key === 'Escape') { e.preventDefault(); setShowLinkInput(false); }
              }}
              placeholder="Paste or type a link…"
              aria-label="Link URL"
              className="flex-1 bg-transparent text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
            />
            <button type="button" onClick={applyLink}
              className="text-sm font-medium text-primary hover:underline">Apply</button>
            <button type="button" onClick={() => setShowLinkInput(false)}
              className="text-sm text-on-surface-variant hover:text-on-surface">Cancel</button>
          </div>
        )}

        {/* Formatting toolbar */}
        {showToolbar && (
          <div
            role="toolbar"
            aria-label="Formatting"
            className="shrink-0 flex flex-wrap items-center gap-0.5 px-3 py-1.5 border-t border-outline-variant/30 bg-surface-container-low"
          >
            <ToolbarButton icon={<Undo2 className="w-4 h-4" />} title="Undo (Ctrl+Z)" onAction={() => exec('undo')} />
            <ToolbarButton icon={<Redo2 className="w-4 h-4" />} title="Redo (Ctrl+Y)" onAction={() => exec('redo')} />
            <Divider />
            <ToolbarMenu
              title="Font"
              width="w-48"
              trigger={<span className="max-w-[86px] truncate text-xs font-medium">{fontLabel}</span>}
            >
              {(close) => EMAIL_FONTS.map((f) => (
                <MenuItem
                  key={f.value}
                  label={f.label}
                  style={{ fontFamily: f.value }}
                  active={fontLabel === f.label}
                  onPick={() => { exec('fontName', f.value); setFontLabel(f.label); close(); }}
                />
              ))}
            </ToolbarMenu>
            <ToolbarMenu title="Size" width="w-32" trigger={<ALargeSmall className="w-4 h-4" />}>
              {(close) => EMAIL_FONT_SIZES.map((sz) => (
                <MenuItem
                  key={sz.value}
                  label={sz.label}
                  style={{ fontSize: sz.preview }}
                  onPick={() => { exec('fontSize', sz.value); close(); }}
                />
              ))}
            </ToolbarMenu>
            <Divider />
            <ToolbarButton icon={<Bold className="w-4 h-4" />} title="Bold (Ctrl+B)" onAction={() => exec('bold')} active={formats.bold} />
            <ToolbarButton icon={<Italic className="w-4 h-4" />} title="Italic (Ctrl+I)" onAction={() => exec('italic')} active={formats.italic} />
            <ToolbarButton icon={<Underline className="w-4 h-4" />} title="Underline (Ctrl+U)" onAction={() => exec('underline')} active={formats.underline} />
            <ToolbarButton icon={<Strikethrough className="w-4 h-4" />} title="Strikethrough" onAction={() => exec('strikeThrough')} active={formats.strikeThrough} />
            <ToolbarMenu title="Text colour" width="w-52" trigger={<Baseline className="w-4 h-4" />}>
              {(close) => (
                <div className="space-y-2">
                  <ColorGrid
                    title="Text colour"
                    onPick={(c) => { exec('foreColor', c); close(); }}
                    resetLabel="Default text colour"
                    onReset={() => { clearColor('color'); close(); }}
                  />
                  <ColorGrid
                    title="Highlight"
                    onPick={(c) => { exec('hiliteColor', c); close(); }}
                    resetLabel="No highlight"
                    onReset={() => { clearColor('background-color'); close(); }}
                  />
                </div>
              )}
            </ToolbarMenu>
            <Divider />
            <ToolbarMenu
              title="Align"
              width="w-40"
              trigger={formats.justifyCenter ? <AlignCenter className="w-4 h-4" /> : formats.justifyRight ? <AlignRight className="w-4 h-4" /> : formats.justifyFull ? <AlignJustify className="w-4 h-4" /> : <AlignLeft className="w-4 h-4" />}
            >
              {(close) => ([
                ['justifyLeft', 'Align left', AlignLeft],
                ['justifyCenter', 'Align centre', AlignCenter],
                ['justifyRight', 'Align right', AlignRight],
                ['justifyFull', 'Justify', AlignJustify],
              ] as const).map(([cmd, label, Icon]) => (
                <button
                  key={cmd}
                  type="button"
                  role="menuitemradio"
                  aria-checked={!!formats[cmd]}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { exec(cmd); close(); }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-sm text-on-surface hover:bg-surface-container-high',
                    formats[cmd] && 'bg-surface-container-high font-medium',
                  )}
                >
                  <Icon className="w-4 h-4" /> {label}
                </button>
              ))}
            </ToolbarMenu>
            <ToolbarButton icon={<ListOrdered className="w-4 h-4" />} title="Numbered list" onAction={() => exec('insertOrderedList')} active={formats.insertOrderedList} />
            <ToolbarButton icon={<List className="w-4 h-4" />} title="Bulleted list" onAction={() => exec('insertUnorderedList')} active={formats.insertUnorderedList} />
            <ToolbarButton icon={<IndentDecrease className="w-4 h-4" />} title="Indent less" onAction={() => exec('outdent')} />
            <ToolbarButton icon={<IndentIncrease className="w-4 h-4" />} title="Indent more" onAction={() => exec('indent')} />
            <ToolbarButton icon={<Quote className="w-4 h-4" />} title="Quote" onAction={() => exec('formatBlock', 'blockquote')} />
            <Divider />
            <ToolbarButton icon={<Link2 className="w-4 h-4" />} title="Insert link" onAction={openLinkInput} active={showLinkInput} />
            <ToolbarButton icon={<Minus className="w-4 h-4" />} title="Horizontal line" onAction={() => exec('insertHorizontalRule')} />
            <ToolbarButton icon={<PilcrowLeft className="w-4 h-4" />} title="Right-to-left (Arabic)" onAction={() => setDirection('rtl')} />
            <ToolbarButton icon={<PilcrowRight className="w-4 h-4" />} title="Left-to-right" onAction={() => setDirection('ltr')} />
            <ToolbarButton icon={<RemoveFormatting className="w-4 h-4" />} title="Remove formatting" onAction={() => { exec('removeFormat'); setFontLabel(EMAIL_FONTS[0].label); }} />
          </div>
        )}

        {/* Action bar */}
        <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-t border-outline-variant/30 rounded-b-lg">
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || uploading}
            className={cn(
              'inline-flex items-center gap-2 rounded-full bg-[#0b57d0] px-6 py-2 text-sm font-medium text-white',
              'hover:bg-[#0a4fbb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b57d0]/40',
              'disabled:opacity-60 disabled:cursor-not-allowed transition-colors',
            )}
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Sending…' : 'Send'}
          </button>

          <div className="flex items-center gap-0.5 ml-1">
            <ToolbarButton
              icon={<Type className="w-4 h-4" />}
              title="Formatting options"
              onAction={() => setShowToolbar((v) => !v)}
              active={showToolbar}
            />
            <ToolbarButton
              icon={<Paperclip className="w-4 h-4" />}
              title="Attach files"
              onAction={() => fileInputRef.current?.click()}
            />
          </div>

          <div className="ml-auto">
            <ToolbarButton icon={<Trash2 className="w-4 h-4" />} title="Discard draft" onAction={handleDiscard} />
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFilesSelected}
          className="hidden"
          aria-hidden="true"
        />
      </div>
    </div>
  );

  // Full screen sits over a dim backdrop; the docked states hug the corner and
  // let the page stay usable behind them.
  return createPortal(
    windowState === 'maximized' ? (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
        {composeWindow}
      </div>
    ) : (
      <div className="fixed bottom-0 right-4 sm:right-8 z-[70] pointer-events-none">
        {composeWindow}
      </div>
    ),
    document.body,
  );
}
