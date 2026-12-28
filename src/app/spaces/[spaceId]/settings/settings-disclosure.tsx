import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

type Props = {
  icon: ReactNode;
  label: string;
  previewValue?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
};

export default function SettingsDisclosure({ icon, label, previewValue, description, children }: Props) {
  return (
    <details className="group/row">
      <summary className="flex min-h-[53px] cursor-pointer list-none items-center gap-2.5 px-3.5 py-2 text-sm font-semibold hover:bg-[#fffcf8] focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 text-[#826a60]">{icon}</span>
        <span className="min-w-0 flex-1">
          {label}
          {description && <span className="mt-1 block text-[13px] font-normal leading-snug text-[#776257]">{description}</span>}
        </span>
        {previewValue && (
          <span className="flex max-w-[46%] items-center gap-1.5 text-[13px] font-medium text-[#755e54]">
            {previewValue}
          </span>
        )}
        <ChevronRight size={16} className="shrink-0 text-[#8d786c] transition-transform group-open/row:rotate-90" />
      </summary>
      <div className="px-3.5 pb-4 pt-1 text-sm [overflow-wrap:anywhere]">{children}</div>
    </details>
  );
}
