"use client";

import { Check, X } from "lucide-react";
import { ConfirmAction } from "./confirm-action";
import { decideLeaveAction } from "@/app/(app)/leave/actions";
import { decideOvertimeAction, reviewCorrectionAction } from "@/app/(app)/attendance/actions";

const ACTIONS = { leave: decideLeaveAction, overtime: decideOvertimeAction, correction: reviewCorrectionAction };

export function DecisionButtons({ kind, id, subject }: { kind: keyof typeof ACTIONS; id: string; subject: string }) {
  const act = ACTIONS[kind];
  return (
    <div className="flex justify-end gap-1.5">
      <ConfirmAction label={<><Check /> Approve</>} variant="default" size="xs" title={`Approve ${subject}?`} description="You can add an optional comment for the requester." note="optional" confirmLabel="Approve" action={(note) => act({ id, approve: true, comment: note })} />
      <ConfirmAction label={<><X /> Reject</>} variant="destructive" size="xs" title={`Reject ${subject}?`} description="The requester will see your reason." note="required" notePlaceholder="Reason for rejecting (required)" confirmLabel="Reject" action={(note) => act({ id, approve: false, comment: note })} />
    </div>
  );
}
