export function ChiptuneLogoMark({ size = 36, variant = "ink" }: { size?: number; variant?: "ink" | "paper" | "ringed" }) {
  const tileFill = variant === "paper" ? "#FDFDFD" : "#0F0F0F";
  const lFill = variant === "paper" ? "#0F0F0F" : "#FDFDFD";
  const strokeProps = variant === "ringed" ? { stroke: "#8A8A8A", strokeWidth: 1 } : {};
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Chiptune Studio by LUDUS" className="shrink-0">
      <rect x="0.5" y="0.5" width="23" height="23" rx="2.88" fill={tileFill} {...strokeProps} />
      <path d="M8 5h3v11h6v3H8V5z" fill={lFill} />
      <path d="M13 5h4v1h-1v1h-1v1h-1v1h-1V5z" fill="#EF3B3B" />
    </svg>
  );
}
