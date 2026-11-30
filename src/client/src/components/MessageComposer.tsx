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
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/bmp',
  'image/x-ms-bmp',
]);
const ALLOWED_IMAGE_EXTENSIONS = /\.(png|jpe?g|heic|heif|tiff?|bmp)$/i;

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
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const linkTextInputRef = useRef<HTMLInputElement | null>(null);
  const handleSubmitRef = useRef<() => Promise<void>>(async () => {});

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
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          void handleSubmitRef.current();
          return true;
        }
        return false;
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

    const mime = file.type.toLowerCase();
    const isAllowedMime = mime ? ALLOWED_IMAGE_MIME_TYPES.has(mime) : ALLOWED_IMAGE_EXTENSIONS.test(file.name);
    if (!isAllowedMime) {
      setError(
        'Only PNG, JPEG, HEIC, HEIF, TIFF, and BMP images are allowed (GIF, WebP, and SVG are not accepted).'
      );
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

  const closeLinkPopup = () => {
    setShowLinkInput(false);
    setLinkText('');
    setLinkUrl('');
    setLinkError(null);
  };

  const toggleLinkPopup = () => {
    if (showLinkInput) {
      closeLinkPopup();
      return;
    }

    if (editor) {
      const { from, to } = editor.state.selection;
      const selectedText = from !== to ? editor.state.doc.textBetween(from, to, ' ') : '';
      const existingHref = (editor.getAttributes('link').href as string | undefined) ?? '';
      setLinkText(selectedText);
      setLinkUrl(existingHref);
    }
    setLinkError(null);
    setShowLinkInput(true);
    setTimeout(() => {
      linkTextInputRef.current?.focus();
    }, 0);
  };

  const applyLink = () => {
    if (!editor) return;
    const trimmedText = linkText.trim();
    const trimmedUrl = linkUrl.trim();

    if (!trimmedText) {
      setLinkError('Please enter the text content for the hyperlink.');
      return;
    }

    if (!trimmedUrl) {
      setLinkError('Please enter a link URL.');
      return;
    }

    if (!isSafeLinkUrl(trimmedUrl)) {
      setLinkError('Please enter a valid link starting with http:// or https://.');
      return;
    }

    editor
      .chain()
      .focus()
      .insertContent({
        type: 'text',
        text: trimmedText,
        marks: [{ type: 'link', attrs: { href: trimmedUrl } }],
      })
      .run();

    closeLinkPopup();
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

  handleSubmitRef.current = () => handleSubmit();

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

      <div className="rounded-xl border border-slate-700 bg-slate-950">
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5 bg-slate-900/60 rounded-t-xl">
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
            <div className="sm:relative">
              <button
                type="button"
                onClick={toggleLinkPopup}
                className={`rounded p-1.5 text-xs transition-colors ${
                  editor?.isActive('link') || showLinkInput
                    ? 'bg-sky-500/20 text-sky-400'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
                title="Hyperlink"
              >
                <LinkIcon className="h-4 w-4" />
              </button>

              {showLinkInput && (
                <div
                  role="dialog"
                  aria-label="Insert hyperlink"
                  className="absolute bottom-full left-0 right-0 sm:right-auto mb-2 sm:w-80 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl z-20 space-y-2.5"
                >
                  <div>
                    <label
                      htmlFor="hyperlink-text"
                      className="block text-[11px] font-medium text-slate-300 mb-1"
                    >
                      Text content
                    </label>
                    <input
                      ref={linkTextInputRef}
                      id="hyperlink-text"
                      type="text"
                      value={linkText}
                      onChange={(e) => {
                        setLinkText(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyLink();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          closeLinkPopup();
                        }
                      }}
                      placeholder="Display text..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="hyperlink-url"
                      className="block text-[11px] font-medium text-slate-300 mb-1"
                    >
                      Link
                    </label>
                    <input
                      id="hyperlink-url"
                      type="url"
                      value={linkUrl}
                      onChange={(e) => {
                        setLinkUrl(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyLink();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          closeLinkPopup();
                        }
                      }}
                      placeholder="https://example.com"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {linkError && (
                    <p
                      role="alert"
                      className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300"
                    >
                      {linkError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={closeLinkPopup}
                      className="rounded-lg px-2.5 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={applyLink}
                      className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors"
                    >
                      Submit
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="mx-1 h-4 w-px bg-slate-800" />

            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.heic,.heif,.tif,.tiff,.bmp,image/png,image/jpeg,image/heic,image/heif,image/tiff,image/bmp"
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

        <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 px-3 py-2 bg-slate-900/40">
          <span className="min-w-0 truncate text-[11px] text-slate-500">
            <span className="hidden sm:inline">Supports bold, italic, lists, links &amp; 1 picture (max 10 MB)</span>
          </span>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={!canSend}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending...' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
