import { memo } from "react";
import type { RibbonCommandId } from "./ribbonCommands";

interface RibbonButtonProps {
  /** Id for the help search (issue #148); lands on the element as `data-help-id`. */
  helpId: RibbonCommandId;
  icon: string;
  label: string;
  title?: string;
  size?: "large" | "small" | "medium";
  active?: boolean;
  /** For a button that opens a menu: whether that menu is open now. */
  menuOpen?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

/** Without memo React writes the SVG again on every render of the button, also when the icon stayed the same. */
const RibbonIcon = memo(function RibbonIcon({ icon }: { icon: string }) {
  return <div className="ribbon-btn-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon }} />;
});

export default function RibbonButton({
  helpId,
  icon,
  label,
  title,
  size = "large",
  active,
  menuOpen,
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
      aria-haspopup={menuOpen === undefined ? undefined : "menu"}
      aria-expanded={menuOpen}
      disabled={disabled}
      onClick={onClick}
    >
      <RibbonIcon icon={icon} />
      <span className="ribbon-btn-label">{label}</span>
    </button>
  );
}
