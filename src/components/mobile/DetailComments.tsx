"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Loader2, MessageCirclePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import ConfirmDialog from "@/components/ConfirmDialog";
import LocalTime from "@/components/time/LocalTime";
import type { CreatorVisualMap } from "@/lib/creator-colors";
import { getInitials } from "@/lib/formatters";
import { CalendarTimeFormat } from "@/lib/calendar";

type Comment = {
  id: string;
  body: string;
  createdAt: string;
  author: {
    id: string;
    name: string | null;
    email: string;
  };
};

export type DetailCommentsProps = {
  initiallyOpen?: boolean;
  target: "idea" | "event";
  targetId: string;
  initialComments: Comment[];
  currentUserId: string;
  currentUser: {
    name: string | null;
    email: string;
  };
  memberVisuals: CreatorVisualMap;
  timeFormat?: CalendarTimeFormat;
  onSubmit: (formData: FormData) => Promise<void>;
  onDelete: (formData: FormData) => Promise<void>;
};

export default function DetailComments({
  initiallyOpen = false,
  target,
  targetId,
  initialComments,
  currentUserId,
  currentUser,
  memberVisuals,
  timeFormat = "24h",
  onSubmit,
  onDelete,
}: DetailCommentsProps) {
  const [isPending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [isComposerOpen, setIsComposerOpen] = useState(initiallyOpen);
  const [pendingDeleteComment, setPendingDeleteComment] = useState<Comment | null>(null);
  const [optimisticComments, updateOptimisticComments] = useOptimistic(
    initialComments,
    (
      state,
      action:
        | { type: "add"; comment: Comment }
        | { type: "remove"; commentId: string },
    ) => {
      if (action.type === "add") {
        return [...state, action.comment];
      }
      return state.filter((comment) => comment.id !== action.commentId);
    },
  );

  function handleSubmit(formData: FormData) {
    const content = formData.get("content")?.toString().trim() ?? "";
    if (!content) {
      return;
    }
    formRef.current?.reset();
    startTransition(async () => {
      updateOptimisticComments({
        type: "add",
        comment: {
          id: `optimistic-${Date.now()}`,
          body: content,
          createdAt: new Date().toISOString(),
          author: {
            id: currentUserId,
            name: currentUser.name,
            email: currentUser.email,
          },
        },
      });
      try {
        await onSubmit(formData);
        setIsComposerOpen(false);
        toast.success("Comment posted");
      } catch {
        toast.error("Failed to post comment");
      }
    });
  }

  async function handleDelete(comment: Comment) {
    const formData = new FormData();
    formData.set("commentId", comment.id);
    updateOptimisticComments({ type: "remove", commentId: comment.id });
    try {
      await onDelete(formData);
      setPendingDeleteComment(null);
      toast.success("Comment deleted");
    } catch {
      updateOptimisticComments({ type: "add", comment });
      toast.error("Failed to delete comment");
    }
  }

  useEffect(() => {
    if (!isComposerOpen) {
      return;
    }

    composerRef.current?.focus();
    composerRef.current?.scrollIntoView({ block: "center" });
  }, [isComposerOpen]);

  return (
    <section id={`${target}-comments`} className="scroll-mt-20">
      <h2 className="duet-section-title flex items-center gap-2">
        Comments
        {!!optimisticComments.length && <span className="text-sm font-medium text-[#715b51]">{optimisticComments.length}</span>}
      </h2>

      {!isComposerOpen ? (
        <button
          type="button"
          className="duet-card mt-3 flex min-h-12 w-full items-center gap-2 px-4 text-left text-sm text-[#715b51] hover:bg-[#fff6ef]"
          onClick={() => setIsComposerOpen(true)}
        >
          <MessageCirclePlus size={17} color="#ab2840" /> Write a comment...
        </button>
      ) : null}

      {isComposerOpen ? (
        <form ref={formRef} className="mt-4 flex flex-col gap-3" action={handleSubmit}>
          <input type="hidden" name={`${target}Id`} value={targetId} />
          <textarea
            ref={composerRef}
            className="min-h-[96px] rounded-2xl border border-[var(--panel-border)] bg-white/70 px-4 py-3 text-base text-[var(--text-primary)] outline-none focus:border-[var(--accent)] sm:text-sm"
            name="content"
            placeholder="Leave a comment..."
            required
          />
          <div className="flex justify-end gap-2">
            <button type="button" disabled={isPending} className="duet-action secondary min-w-24" onClick={() => setIsComposerOpen(false)}>Cancel</button>
            <button
              className="duet-action min-w-32"
              type="submit"
              disabled={isPending}
            >
              {isPending && <Loader2 className="h-3 w-3 animate-spin" />}
              {isPending ? "Posting..." : "Post comment"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="mt-2 divide-y divide-[#eddfd5]">
        {optimisticComments.map((comment) => {
          const isOwnComment = comment.author.id === currentUserId;
          const isOptimistic = comment.id.startsWith("optimistic-");
          const authorVisual = memberVisuals[comment.author.id];
          const authorName =
            authorVisual?.displayName || comment.author.name || comment.author.email;
          const authorInitials =
            authorVisual?.initials ||
            getInitials(comment.author.name, comment.author.email);
          return (
            <div
              key={comment.id}
              className="py-3.5 [overflow-wrap:anywhere]"
            >
              <div className="flex items-start gap-3">
                <div
                  aria-hidden="true"
                  className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    isOwnComment ? "bg-[#fbd1bf] text-[#84301c]" : "bg-[#bfe1db] text-[#175450]"
                  }`}
                >
                  {authorInitials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#776257]">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                      <span className="font-bold text-sm text-[#332822]">
                        {isOwnComment ? "You" : authorName}
                      </span>
                      <span>
                        <LocalTime
                          options={{
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          }}
                          timeFormat={timeFormat}
                          value={comment.createdAt}
                        />
                      </span>
                    </div>
                    {isOwnComment && !isOptimistic ? (
                      <button
                        className="-my-2 grid size-11 shrink-0 place-items-center rounded-full text-[#896d61] hover:bg-rose-50 hover:text-rose-700"
                        type="button"
                        onClick={() => setPendingDeleteComment(comment)}
                        aria-label="Delete comment"
                        title="Delete comment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">
                    {comment.body}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteComment)}
        onClose={() => setPendingDeleteComment(null)}
        onConfirm={async () => {
          if (pendingDeleteComment) {
            await handleDelete(pendingDeleteComment);
          }
        }}
        title="Delete comment?"
        message="This comment will be permanently removed."
        confirmLabel="Delete"
        variant="danger"
      />
    </section>
  );
}
