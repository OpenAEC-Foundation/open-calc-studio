import { memo } from "react";
import { shortcutText, type RibbonCommandId } from "./ribbonCommands";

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

/** The small arrow of a control that opens a list. */
export function RibbonCaret() {
  return (
    <svg className="ribbon-caret" width="7" height="5" viewBox="0 0 7 5" fill="currentColor" aria-hidden="true">
      <path d="M0 .5h7L3.5 4.5z" />
    </svg>
  );
}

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
  const shortcut = shortcutText(helpId);
  return (
    <button
      className={`ribbon-btn${size === "small" ? " small" : ""}${size === "medium" ? " medium" : ""}${active ? " active" : ""}`}
      title={shortcut ? `${title || label} (${shortcut})` : title || label}
      data-help-id={helpId}
      // Aan/uit-knoppen melden hun stand ook aan een schermlezer.
      aria-pressed={active === undefined ? undefined : active}
      aria-haspopup={menuOpen === undefined ? undefined : "menu"}
      aria-expanded={menuOpen}
      disabled={disabled}
      onClick={onClick}
    >
      <RibbonIcon icon={icon} />
      <span className="ribbon-btn-label" data-label={active === undefined ? undefined : label}>{label}</span>
      {menuOpen !== undefined && <RibbonCaret />}
    </button>
  );
}
