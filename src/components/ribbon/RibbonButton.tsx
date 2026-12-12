import type { RibbonCommandId } from "./ribbonCommands";

interface RibbonButtonProps {
  /** Id for the help search (issue #148); lands on the element as `data-help-id`. */
  helpId: RibbonCommandId;
  icon: string;
  label: string;
  title?: string;
  size?: "large" | "small" | "medium";
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export default function RibbonButton({
  helpId,
  icon,
  label,
  title,
  size = "large",
  active,
  disabled,
  onClick,
}: RibbonButtonProps) {
  return (
    <button
      className={`ribbon-btn${size === "small" ? " small" : ""}${size === "medium" ? " medium" : ""}${active ? " active" : ""}`}
      title={title || label}
      data-help-id={helpId}
      // Aan/uit-knoppen melden hun stand ook aan een schermlezer.
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
    >
      <div
        className="ribbon-btn-icon"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: icon }}
      />
      <span className="ribbon-btn-label">{label}</span>
    </button>
  );
}
