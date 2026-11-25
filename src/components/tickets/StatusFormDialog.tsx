import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { uploadFile } from '@/api/attachmentApi';
import {
  FIELD_HINTS,
  FIELD_LABELS,
  statusLabel,
  type StatusFormField,
  type StatusFormValues,
} from '@/lib/ticketStatusFlow';

interface StatusFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticketId: string;
  ticketNumber?: string;
  fromStatus: string;
  toStatus: string;
  /** The fields set up for `toStatus` (Ticketing Setup › Status Flow). */
  fields: StatusFormField[];
  /** The ticket has no duration yet and the new status needs one — hours become required. */
  requireHours?: boolean;
  saving?: boolean;
  onConfirm: (form: StatusFormValues) => void | Promise<void>;
}

const MAX_FILE_MB = 10;

const INPUT =
  'w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30';

/**
 * The form shown when a ticket moves into a status that has fields in the
 * Status Flow setup: comment, reason, hours spent and attachments, each
 * required or optional. The API checks the same rules.
 */
export function StatusFormDialog({
  open,
  onOpenChange,
  ticketId,
  ticketNumber,
  fromStatus,
  toStatus,
  fields,
  requireHours = false,
  saving = false,
  onConfirm,
}: StatusFormDialogProps) {
  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setComment('');
    setReason('');
    setHours('');
    setFiles([]);
    setTried(false);
  }, [open, toStatus]);

  const isRequired = (f: StatusFormField) => f.required || (f.key === 'hours' && requireHours);
  const hoursNum = Number(hours);
  const hoursError =
    hours === ''
      ? null
      : !Number.isFinite(hoursNum) || hoursNum <= 0 || hoursNum > 24
        ? 'More than 0 and at most 24'
        : Math.round(hoursNum * 4) !== hoursNum * 4
          ? 'Steps of 0.25 (e.g. 1.5)'
          : null;

  const missing = fields.filter((f) => {
    if (!isRequired(f)) return false;
    if (f.key === 'comment') return !comment.trim();
    if (f.key === 'reason') return !reason.trim();
    if (f.key === 'hours') return hours === '';
    return files.length === 0;
  });

  const busy = saving || uploading;

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).filter((f) => {
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        toast.error(`${f.name} is larger than ${MAX_FILE_MB} MB`);
        return false;
      }
      return true;
    });
    setFiles((prev) => [...prev, ...picked].slice(0, 10));
    if (fileInput.current) fileInput.current.value = '';
  };

  const submit = async () => {
    setTried(true);
    if (missing.length || hoursError) return;
    const form: StatusFormValues = {};
    for (const f of fields) {
      if (f.key === 'comment' && comment.trim()) form.comment = comment.trim();
      if (f.key === 'reason' && reason.trim()) form.reason = reason.trim();
      if (f.key === 'hours' && hours !== '') form.hours = hoursNum;
    }
    if (files.length && fields.some((f) => f.key === 'attachment')) {
      setUploading(true);
      try {
        const uploaded = await Promise.all(files.map((file) => uploadFile(file, ticketId)));
        form.attachments = uploaded.map((u) => ({
          fileName: u.fileName,
          filePath: u.filePath,
          fileSize: u.fileSize,
          fileType: u.fileType,
        }));
      } catch {
        toast.error('Could not upload the attachment');
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    await onConfirm(form);
  };

  const errorFor = (f: StatusFormField) => (tried && missing.includes(f) ? `${FIELD_LABELS[f.key]} is required` : null);

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            Change status{ticketNumber ? <span className="font-mono text-sm text-on-surface-variant">{ticketNumber}</span> : null}
          </DialogTitle>
          <div className="flex items-center gap-2 mt-1 text-sm">
            <span className="px-2 py-0.5 rounded-md bg-surface-container text-on-surface-variant">{statusLabel(fromStatus)}</span>
            <ArrowRight className="w-4 h-4 text-on-surface-variant" />
            <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-semibold">{statusLabel(toStatus)}</span>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {fields.map((f) => (
            <div key={f.key}>
              <label className="block text-sm font-medium text-on-surface mb-1">
                {FIELD_LABELS[f.key]}
                {isRequired(f) ? <span className="text-error"> *</span> : <span className="text-on-surface-variant font-normal"> (optional)</span>}
              </label>
              {f.key === 'comment' && (
                <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} className={`${INPUT} resize-y`} placeholder="What was done…" />
              )}
              {f.key === 'reason' && (
                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} className={`${INPUT} resize-y`} placeholder="Why the status changes…" />
              )}
              {f.key === 'hours' && (
                <input type="number" min={0.25} max={24} step={0.25} value={hours} onChange={(e) => setHours(e.target.value)} className={`${INPUT} max-w-40`} placeholder="e.g. 1.5" />
              )}
              {f.key === 'attachment' && (
                <div className="space-y-2">
                  <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={busy}>
                    <Paperclip className="w-4 h-4 mr-1.5" /> Add files
                  </Button>
                  {files.length > 0 && (
                    <ul className="space-y-1">
                      {files.map((file, i) => (
                        <li key={`${file.name}-${i}`} className="flex items-center gap-2 text-xs text-on-surface">
                          <Paperclip className="w-3 h-3 text-on-surface-variant" />
                          <span className="truncate">{file.name}</span>
                          <button type="button" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} className="ml-auto text-on-surface-variant hover:text-error">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <p className={`text-xs mt-1 ${errorFor(f) || (f.key === 'hours' && hoursError) ? 'text-error' : 'text-on-surface-variant'}`}>
                {errorFor(f) || (f.key === 'hours' && hoursError) || (f.key === 'hours' && requireHours && !f.required ? "Required: the ticket has no duration yet" : FIELD_HINTS[f.key])}
              </p>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            Change to {statusLabel(toStatus)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
