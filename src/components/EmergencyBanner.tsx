"use client";

import { PhoneCall } from "lucide-react";

export function EmergencyBanner() {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 border-y border-[#b91c1c]/30 bg-[#fff7f5] px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-[#B91C1C]" />
          <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B91C1C]">
            Immediate Emergency Guidance
          </p>
        </div>
        <p className="text-sm leading-relaxed text-[#141715]">
          If you experience chest pain, severe shortness of breath, or
          uncontrolled bleeding, call{" "}
          <span className="font-semibold text-[#B91C1C]">
            911 / 999 / 112 (local emergency services)
          </span>{" "}
          immediately rather than waiting for a platform or clinician response.
        </p>
      </div>

      <div className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] shrink-0 sm:self-center">
        <PhoneCall className="h-3.5 w-3.5" />
        Call Local EMS First
      </div>
    </div>
  );
}
