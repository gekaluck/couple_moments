"use client";

import { useState } from "react";
import { toast } from "sonner";
import Modal from "@/components/Modal";
import { confirmPlan, suggestTime } from "@/lib/plan-replies";
import ReactionButton from "./ReactionButton";

export default function PlanReplies({ plan, today, confirmed, onPosted }: {
  plan: { id: string; date: string; label: string; timeIsSet: boolean };
  today: string;
  confirmed: boolean;
  onPosted?: (body: string) => void;
}) {
  const prompt = plan.timeIsSet ? "Suggest another time" : "Suggest a time";
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <div className="duet-actions duet-replies">
      <ReactionButton active={confirmed} onToggle={() => confirmPlan(plan.id)} />
      <button className="duet-action secondary text-balance" onClick={() => { setError(false); setOpen(true); }}>{prompt}</button>
      <Modal isOpen={open} title={prompt} onClose={() => setOpen(false)}>
        <form className="grid grid-cols-1 gap-4 text-sm font-medium text-[#332822]" onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setError(false);
          setPending(true);
          try {
            const body = await suggestTime(plan.id, String(data.get("date")), String(data.get("time")));
            if (onPosted) onPosted(body);
            else toast.success("Suggestion added to comments");
            setOpen(false);
          } catch {
            setError(true);
          } finally {
            setPending(false);
          }
        }}>
          <div className="rounded-2xl bg-[#fff5ed] p-3">
            <strong>{plan.label}</strong>
            <p className="mt-1 font-normal text-[#715b51]">This adds a comment and keeps the plan unchanged.</p>
          </div>
          <label>Suggested day
            <input type="date" name="date" className="mt-1 block w-full rounded-xl border border-[#decec4] bg-white p-3"
              defaultValue={plan.date < today ? today : plan.date} min={today} required />
          </label>
          <label>Suggested time
            <input type="time" name="time" className="mt-1 block w-full rounded-xl border border-[#decec4] bg-white p-3" required />
          </label>
          {error && <p role="alert">Couldn’t post that time. Check the date and try again.</p>}
          <button className="duet-action" disabled={pending}>Send suggestion</button>
        </form>
      </Modal>
    </div>
  );
}
