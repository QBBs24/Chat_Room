import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Link as LinkIcon,
  ImagePlus,
  Send,
  X,
  RotateCcw,
} from 'lucide-react';
import { isSafeLinkUrl, sanitizeMessageHtml } from '../utils/sanitize';

const MAX_TEXT_LENGTH = 2000;
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

interface MessageComposerProps {
  onSend: (payload: {
    clientMessageId: string;
    html: string;
    image: File | null;
  }) => Promise<void>;
}

export function MessageComposer({ onSend }: MessageComposerProps) {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [charCount, setCharCount] = useState(0);
  const [hasNonWhitespaceText, setHasNonWhitespaceText] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingRetryId, setPendingRetryId] = useState<string | null>(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          target: '_blank',
          rel: 'noopener noreferrer nofollow',
        },
        validate: (href) => isSafeLinkUrl(href),
      }),
    ],
    editorProps: {
      attributes: {
        class:
          'tiptap-content min-h-[72px] max-h-44 overflow-y-auto px-3 py-2 text-sm text-slate-100',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      const text = currentEditor.getText();
      setCharCount(text.length);
      setHasNonWhitespaceText(text.trim().length > 0);
      setPendingRetryId(null);
      if (error) setError(null);
    },
  });

  useEffect(() => {
    return () => {
      if (imagePreview) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
      setError('Only picture attachments (JPEG, PNG, GIF, WebP, etc.) are allowed.');
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('Image attachment must be 10 MB or smaller.');
      return;
    }

    if (imagePreview) {
      URL.revokeObjectURL(imagePreview);
    }

    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setPendingRetryId(null);
    setError(null);
  };

  const removeImage = () => {
    if (imagePreview) {
      URL.revokeObjectURL(imagePreview);
    }
    setImageFile(null);
    setImagePreview(null);
    setPendingRetryId(null);
  };

  const applyLink = () => {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      setShowLinkInput(false);
      setLinkUrl('');
      return;
    }
    if (!isSafeLinkUrl(trimmed)) {
      setError('Links must start with http://, https://, or mailto:.');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
    setShowLinkInput(false);
    setLinkUrl('');
    setError(null);
  };

  const handleSubmit = async (retryId?: string) => {
    if (!editor || sending) return;

    const plainText = editor.getText();
    if (plainText.length > MAX_TEXT_LENGTH) {
      setError(`Message text cannot exceed ${MAX_TEXT_LENGTH} characters.`);
      return;
    }

    const hasText = plainText.trim().length > 0;
    if (!hasText && !imageFile) {
      setError('Empty messages or messages with only whitespace are not allowed.');
      return;
    }

    const clientMessageId = retryId ?? pendingRetryId ?? crypto.randomUUID();
    const sanitizedHtml = hasText ? sanitizeMessageHtml(editor.getHTML()) : '';

    setSending(true);
    setError(null);

    try {
      await onSend({
        clientMessageId,
        html: sanitizedHtml,
        image: imageFile,
      });

      editor.commands.clearContent(true);
      setCharCount(0);
      setHasNonWhitespaceText(false);
      removeImage();
      setPendingRetryId(null);
    } catch (err) {
      setPendingRetryId(clientMessageId);
      setError(err instanceof Error ? err.message : 'Failed to send message. You can retry.');
    } finally {
      setSending(false);
    }
  };

  const isOverLimit = charCount > MAX_TEXT_LENGTH;
  const canSend = (hasNonWhitespaceText || imageFile !== null) && !isOverLimit && !sending;

  return (
    <div className="border-t border-slate-800 bg-slate-900/95 p-3 sm:p-4">
      {error && (
        <div
          role="alert"
          className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          <span>{error}</span>
          {pendingRetryId && (
            <button
              type="button"
              onClick={() => handleSubmit(pendingRetryId)}
              disabled={sending}
              className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-1 font-medium text-rose-200 hover:bg-rose-500/30"
            >
              <RotateCcw className="h-3 w-3" />
              Retry
            </button>
          )}
        </div>
      )}

      {imagePreview && imageFile && (
        <div className="mb-2.5 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 p-2">
          <img
            src={imagePreview}
            alt="Attachment preview"
            className="h-14 w-14 rounded object-cover"
          />
          <div className="text-xs text-slate-300 max-w-[180px] truncate">
            <div className="truncate font-medium">{imageFile.name}</div>
            <div className="text-slate-500">
              {(imageFile.size / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
          <button
            type="button"
            onClick={removeImage}
            aria-label="Remove image"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showLinkInput && (
        <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 p-2">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              }
            }}
          />
          <button
            type="button"
            onClick={applyLink}
            className="rounded bg-sky-500 px-2.5 py-1 text-xs font-medium text-slate-950 hover:bg-sky-400"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={() => {
              setShowLinkInput(false);
              setLinkUrl('');
            }}
            className="rounded px-2 py-1 text-xs text-slate-400 hover:text-slate-200"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="rounded-xl border border-slate-700 bg-slate-950 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5 bg-slate-900/60">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBold().run()}
              className={`rounded p-1.5 text-xs transition-colors ${
                editor?.isActive('bold')
                  ? 'bg-sky-500/20 text-sky-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="Bold"
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleItalic().run()}
              className={`rounded p-1.5 text-xs transition-colors ${
                editor?.isActive('italic')
                  ? 'bg-sky-500/20 text-sky-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="Italic"
            >
              <Italic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
              className={`rounded p-1.5 text-xs transition-colors ${
                editor?.isActive('bulletList')
                  ? 'bg-sky-500/20 text-sky-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="Bullet List"
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
              className={`rounded p-1.5 text-xs transition-colors ${
                editor?.isActive('orderedList')
                  ? 'bg-sky-500/20 text-sky-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="Ordered List"
            >
              <ListOrdered className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowLinkInput((prev) => !prev)}
              className={`rounded p-1.5 text-xs transition-colors ${
                editor?.isActive('link') || showLinkInput
                  ? 'bg-sky-500/20 text-sky-400'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="Hyperlink"
            >
              <LinkIcon className="h-4 w-4" />
            </button>

            <div className="mx-1 h-4 w-px bg-slate-800" />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded p-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              title="Attach 1 picture (max 10 MB)"
            >
              <ImagePlus className="h-4 w-4" />
            </button>
          </div>

          <span
            className={`text-xs ${
              isOverLimit ? 'text-rose-400 font-medium' : 'text-slate-500'
            }`}
          >
            {charCount} / {MAX_TEXT_LENGTH}
          </span>
        </div>

        <EditorContent editor={editor} />

        <div className="flex items-center justify-between border-t border-slate-800/80 px-3 py-2 bg-slate-900/40">
          <span className="text-[11px] text-slate-500">
            Supports bold, italic, lists, links &amp; 1 picture (max 10 MB)
          </span>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={!canSend}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending...' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
