export function BrandMark({ size = 36, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <rect width="64" height="64" rx="16" fill="#3B2A5C" />
      <path d="M12 20c6-3 13-3 19 1v29c-6-4-13-4-19-1V20z" fill="#F6EFE3" />
      <path d="M52 20c-6-3-13-3-19 1v29c6-4 13-4 19-1V20z" fill="#E9DCC6" />
      <path d="M31 20h3v30h-3z" fill="#C9B79A" />
      <path d="M40 14h8v22l-4-4-4 4V14z" fill="#E8A33D" />
      <path d="M17 28h9M17 34h9M17 40h6" stroke="#3B2A5C" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
