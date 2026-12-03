"use client";

import { AlertCircle, ShieldCheck } from "lucide-react";

interface TwoFactorFormProps {
  code: string;
  onCodeChange: (code: string) => void;
  error: string;
  loading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onBack: () => void;
}

// Code step of a 2FA login, shared by /login and /partner-login.
export function TwoFactorForm({ code, onCodeChange, error, loading, onSubmit, onBack }: TwoFactorFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="flex items-center gap-3 bg-brand-50 border border-brand-100 rounded-xl px-4 py-3 mb-2">
        <ShieldCheck className="w-5 h-5 text-brand-600 shrink-0" />
        <div>
          <p className="text-sm font-semibold text-brand-900">Two-factor authentication</p>
          <p className="text-xs text-brand-600">Enter the 6-digit code from your authenticator app</p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm flex items-center gap-2 animate-slide-up">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div>
        <label htmlFor="totp-code" className="block text-sm font-medium text-gray-700 mb-1.5">Authentication code</label>
        <input
          id="totp-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9A-Fa-f]*"
          value={code}
          onChange={(e) => onCodeChange(e.target.value.replace(/\s/g, ""))}
          required
          autoFocus
          maxLength={8}
          className="input text-center tracking-[0.3em] text-lg font-mono"
          placeholder="000000"
        />
        <p className="text-xs text-gray-400 mt-1.5">You can also enter a backup code</p>
      </div>

      <button
        type="submit"
        disabled={loading || code.length < 6}
        className="btn-primary w-full mt-2 py-2.5 justify-center"
      >
        {loading ? (
          <>
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Verifying…
          </>
        ) : "Verify"}
      </button>

      <button
        type="button"
        onClick={onBack}
        className="w-full text-center text-sm text-gray-500 hover:text-gray-700"
      >
        ← Back to login
      </button>
    </form>
  );
}
