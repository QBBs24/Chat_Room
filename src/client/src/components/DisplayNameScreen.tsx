import { useState, type FormEvent } from 'react';
import { MessageSquare } from 'lucide-react';

const MAX_DISPLAY_NAME_LENGTH = 30;

interface DisplayNameScreenProps {
  onConfirm: (displayName: string) => void;
}

export function DisplayNameScreen({ onConfirm }: DisplayNameScreenProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const trimmedLength = name.trim().length;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('You must type in a display name before joining a chat room.');
      return;
    }
    if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
      setError(`Display name must be between 1 and ${MAX_DISPLAY_NAME_LENGTH} characters.`);
      return;
    }
    setError(null);
    onConfirm(trimmed);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <MessageSquare className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">Welcome to Chat Rooms</h1>
            <p className="text-sm text-slate-400">Choose a display name to get started</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="displayName" className="block text-sm font-medium text-slate-300 mb-1.5">
              Display Name
            </label>
            <input
              id="displayName"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter your display name..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-slate-500">1–{MAX_DISPLAY_NAME_LENGTH} characters</span>
              <span
                className={
                  trimmedLength > MAX_DISPLAY_NAME_LENGTH
                    ? 'text-rose-400 font-medium'
                    : 'text-slate-500'
                }
              >
                {trimmedLength} / {MAX_DISPLAY_NAME_LENGTH}
              </span>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="w-full rounded-lg bg-sky-500 px-4 py-2.5 font-medium text-slate-950 hover:bg-sky-400 transition-colors focus:outline-none focus:ring-2 focus:ring-sky-400/50"
          >
            Enter
          </button>
        </form>
      </div>
    </div>
  );
}
