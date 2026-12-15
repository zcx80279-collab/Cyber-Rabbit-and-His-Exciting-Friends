import { useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { readAttachments, type CompanionAttachment } from '../utils/attachments';

interface AttachmentPickerProps {
  attachments: CompanionAttachment[];
  onChange: (next: CompanionAttachment[]) => void;
  disabled?: boolean;
}

/** 사진·파일을 골라 AI에게 같이 보내는 작은 선택기 */
export function AttachmentPicker({ attachments, onChange, disabled }: AttachmentPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length === 0) return;
          const result = await readAttachments(files, attachments);
          onChange(result.attachments);
          setError(result.errors.length > 0 ? result.errors.join(' ') : null);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 disabled:opacity-40"
      >
        <Paperclip className="h-3.5 w-3.5" /> 사진·파일 첨부
      </button>
      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {attachments.map((att) => (
            <li
              key={att.id}
              className="flex max-w-full items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] text-slate-100"
            >
              <span className="truncate">{att.name}</span>
              <button
                type="button"
                aria-label={`${att.name} 빼기`}
                onClick={() => onChange(attachments.filter((a) => a.id !== att.id))}
                className="text-slate-400"
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
}
