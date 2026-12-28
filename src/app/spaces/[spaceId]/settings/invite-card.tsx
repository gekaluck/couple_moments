"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

function subscribeNoop() {
  return () => {};
}

type InviteCardProps = {
  inviteCode: string;
};

const CopyIcon = () => (
  <svg
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
  >
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </svg>
);

const CheckIcon = () => (
  <svg
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ShareIcon = () => (
  <svg
    className="h-4 w-4"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
  >
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
  </svg>
);

export default function InviteCard({ inviteCode }: InviteCardProps) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);

  // Reading window.location during render makes the server (relative) and
  // client (absolute) markup disagree → hydration mismatch. The store snapshot
  // pattern keeps SSR on the relative path and upgrades to the absolute URL on
  // the client without a setState-in-effect (same approach as BetaNoticeBar).
  const relativeInvitePath = `/spaces/onboarding?invite=${inviteCode}`;
  const inviteUrl = useSyncExternalStore(
    subscribeNoop,
    () => `${window.location.origin}${relativeInvitePath}`,
    () => relativeInvitePath,
  );

  const copyToClipboard = async (text: string, type: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      toast.success(type === "link" ? "Link copied!" : "Code copied!");
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join my space on Duet",
          text: "I'm inviting you to join our Duet space!",
          url: inviteUrl,
        });
      } catch {
        // User cancelled or share failed
      }
    } else {
      copyToClipboard(inviteUrl, "link");
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      {/* Invite Link */}
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
          Invite Link
        </label>
        <div className="flex min-w-0 gap-2">
          <div className="min-w-0 flex-1 truncate rounded-xl border border-[var(--panel-border)] bg-white px-4 py-3 text-sm text-[var(--text-primary)]">
            {inviteUrl}
          </div>
          <button
            aria-label={copied === "link" ? "Invite link copied" : "Copy invite link"}
            onClick={() => copyToClipboard(inviteUrl, "link")}
            className={`flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--action-primary)]/35 sm:h-auto sm:w-auto sm:px-4 sm:py-3 ${
              copied === "link"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {copied === "link" ? <CheckIcon /> : <CopyIcon />}
            <span className="hidden sm:inline">
              {copied === "link" ? "Copied" : "Copy"}
            </span>
          </button>
        </div>
      </div>

      {/* Invite Code */}
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
          Invite Code
        </label>
        <div className="flex min-w-0 gap-2">
          <div className="min-w-0 flex-1 truncate rounded-xl border border-[var(--panel-border)] bg-white px-4 py-3 font-mono text-lg font-bold tracking-widest text-[var(--text-primary)]">
            {inviteCode}
          </div>
          <button
            aria-label={copied === "code" ? "Invite code copied" : "Copy invite code"}
            onClick={() => copyToClipboard(inviteCode, "code")}
            className={`flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--action-primary)]/35 sm:h-auto sm:w-auto sm:px-4 sm:py-3 ${
              copied === "code"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {copied === "code" ? <CheckIcon /> : <CopyIcon />}
            <span className="hidden sm:inline">
              {copied === "code" ? "Copied" : "Copy"}
            </span>
          </button>
        </div>
      </div>

      {/* Share Button */}
      <button
        onClick={handleShare}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--action-primary)] px-6 py-3 text-sm font-semibold text-white shadow-[var(--shadow-md)] transition hover:bg-[var(--action-primary-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--action-primary)]/40"
      >
        <ShareIcon />
        Share with partner
      </button>
      <p className="text-[13px] text-[#776257]">
        Your partner can follow the link or enter the code after signing in.
      </p>
    </div>
  );
}
