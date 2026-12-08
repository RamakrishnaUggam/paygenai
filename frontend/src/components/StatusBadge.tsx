import React from "react";

interface StatusBadgeProps {
  status: string;
}

const STYLES: Record<string, string> = {
  SUCCESS: "bg-[#00C2E8]/15 text-[#091E53] border-[#00C2E8]",
  APPROVED: "bg-[#00C2E8]/15 text-[#091E53] border-[#00C2E8]",
  SENT: "bg-[#00C2E8]/15 text-[#091E53] border-[#00C2E8]",
  PENDING: "bg-[#2476D2]/10 text-[#174EA6] border-[#2476D2]/40",
  FAILED: "bg-[#091E53]/10 text-[#091E53] border-[#091E53]/40",
  REJECTED: "bg-[#091E53]/10 text-[#091E53] border-[#091E53]/40",
  REFUNDED: "bg-[#174EA6]/10 text-[#174EA6] border-[#174EA6]/40",
  CANCELLED: "bg-[#F5F8FC] text-[#174EA6]/70 border-[#D5DFEA]",
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const cls = STYLES[status] || "bg-[#F5F8FC] text-[#091E53] border-[#D5DFEA]";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${cls}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === "SUCCESS" || status === "SENT" || status === "APPROVED"
            ? "bg-[#00C2E8]"
            : status === "PENDING"
            ? "bg-[#2476D2]"
            : "bg-[#091E53]"
        }`}
      />
      {status}
    </span>
  );
};
