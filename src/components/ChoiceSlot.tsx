import { REQUIREMENT_BY_ID, SECTION_META, slotAllowedCodes } from "../lib/curriculum";
import type { SlotDef } from "../lib/curriculum";
import { CloseIcon, PlusIcon } from "./icons";

interface ChoiceSlotProps {
  slot: SlotDef;
  onOpen: () => void;
  onHide: () => void;
}

export function ChoiceSlot({ slot, onOpen, onHide }: ChoiceSlotProps) {
  const req = REQUIREMENT_BY_ID[slot.requirementId];
  const options = slotAllowedCodes(slot);
  const need = req?.count ?? 1;
  const legend = `${SECTION_META[slot.section].label} · ${slot.boxLabel}`;
  const hint =
    slot.note ??
    (need > 1
      ? `${options.length} options · ${need} courses needed for this requirement`
      : req?.minCredits !== undefined
        ? `${options.length} option${options.length === 1 ? "" : "s"} · ${req.minCredits} credits needed`
        : `${options.length} option${options.length === 1 ? "" : "s"} in this list`);

  return (
    <div className={`req-frame choice-frame section-${slot.section}`}>
      <div className="req-legend">
        <span className="req-dot" aria-hidden="true" />
        <span className="req-legend-text">{legend}</span>
        <button
          type="button"
          className="slot-hide"
          onClick={onHide}
          title="Hide this empty box (restore it from the summary)"
          aria-label={`Hide empty ${legend} box`}
        >
          <CloseIcon size={12} />
        </button>
      </div>
      <button
        type="button"
        className="choice-slot"
        onClick={onOpen}
        aria-label={`Choose a course for ${legend}`}
        title={req?.description}
      >
        <span className="choice-plus" aria-hidden="true">
          <PlusIcon size={18} />
        </span>
        <span className="choice-text">
          <strong>Choose a course</strong>
          <small>{hint}</small>
        </span>
      </button>
    </div>
  );
}
