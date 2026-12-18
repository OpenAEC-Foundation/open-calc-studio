interface RibbonTabProps {
  label: string;
  isActive?: boolean;
  isFileTab?: boolean;
  onClick: () => void;
}

export default function RibbonTab({ label, isActive, isFileTab, onClick }: RibbonTabProps) {
  return (
    <button
      className={`ribbon-tab${isActive ? " active" : ""}${isFileTab ? " file-tab" : ""}`}
      // Bestand opent het Backstage-scherm en is dus geen tabblad met een stand.
      role={isFileTab ? undefined : "tab"}
      aria-selected={isFileTab ? undefined : !!isActive}
      onClick={onClick}
    >
      {label}
    </button>
  );
}
