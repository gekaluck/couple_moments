"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import ConfirmDialog from "@/components/ConfirmDialog";

type ActionResult = {
  ok: boolean;
  message?: string;
  redirectTo?: string;
};

type MembershipActionsProps = {
  isCreator: boolean;
  partnerLabel?: string;
  onRemovePartner: () => Promise<ActionResult>;
  onLeaveSpace: () => Promise<ActionResult>;
};

export default function MembershipActions({
  isCreator,
  partnerLabel,
  onRemovePartner,
  onLeaveSpace,
}: MembershipActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const [isLeaveOpen, setIsLeaveOpen] = useState(false);

  async function runAction(action: () => Promise<ActionResult>, close: () => void) {
    try {
      const result = await action();
      if (!result.ok) {
        toast.error(result.message ?? "Action failed.");
        return;
      }
      toast.success(result.message ?? "Done.");
      close();
      if (result.redirectTo) {
        router.push(result.redirectTo);
        router.refresh();
        return;
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      toast.error("Action failed.");
    }
  }

  if (!partnerLabel) {
    return (
      <p className="leading-relaxed text-[#776257]">
        Only you can access this space. Invite your partner from the space card above.
        You can leave once another member has joined.
      </p>
    );
  }

  const review = "min-h-11 w-full rounded-full border border-[#efdfd5] bg-white px-3 font-semibold text-[#a42f44] hover:bg-[#faeae8] disabled:opacity-50";

  return (
    <div className="grid gap-3 rounded-xl bg-[#fffcf8] p-3">
      <p className="leading-relaxed text-[#776257]">
        You and {partnerLabel} share plans, ideas and memories.
        If you leave, {partnerLabel} keeps access.
      </p>
      {isCreator && (
        <button type="button" onClick={() => setIsRemoveOpen(true)} disabled={isPending} className={review}>
          Stop sharing with {partnerLabel}…
        </button>
      )}
      <button type="button" onClick={() => setIsLeaveOpen(true)} disabled={isPending} className={review}>
        Leave this space…
      </button>

      <ConfirmDialog
        isOpen={isRemoveOpen}
        onClose={() => setIsRemoveOpen(false)}
        onConfirm={async () =>
          runAction(onRemovePartner, () => setIsRemoveOpen(false))
        }
        title={`Stop sharing with ${partnerLabel}?`}
        message={`${partnerLabel} will lose access to this space immediately. Your space and its contents will stay intact.`}
        confirmLabel="Stop sharing"
        variant="danger"
      />

      <ConfirmDialog
        isOpen={isLeaveOpen}
        onClose={() => setIsLeaveOpen(false)}
        onConfirm={async () =>
          runAction(onLeaveSpace, () => setIsLeaveOpen(false))
        }
        title="Leave this shared space?"
        message="You will lose access, while the other member and the shared space remain. You can rejoin later with a new invite."
        confirmLabel="Leave space"
        variant="danger"
      />
    </div>
  );
}
