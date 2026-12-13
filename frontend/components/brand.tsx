import clsx from "clsx";

export function Brand({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={clsx("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
        <path d="M16 2.5 28.5 9.6v12.8L16 29.5 3.5 22.4V9.6L16 2.5Z" fill="#111827" />
        <path d="M3.5 9.6 16 16.8l12.5-7.2M16 16.8v12.7" stroke="#fff" strokeWidth="1.6" fill="none" />
      </svg>
      {!compact && (
        <span className="text-[22px] font-extrabold tracking-tight text-gray-900">
          Outbox
        </span>
      )}
    </div>
  );
}
