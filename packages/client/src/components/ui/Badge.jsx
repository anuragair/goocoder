const colorMap = {
  brand: 'bg-brand-500/15 text-brand-400 border-brand-500/25',
  accent: 'bg-accent-500/15 text-accent-400 border-accent-500/25',
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  warning: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  error: 'bg-red-500/15 text-red-400 border-red-500/25',
  neutral: 'bg-slate-500/15 text-slate-400 border-slate-500/25',
};

export default function Badge({ children, color = 'brand', dot = false, className = '' }) {
  return (
    <span
      className={`
        inline-flex items-center gap-1.5 px-2.5 py-0.5
        text-xs font-medium rounded-full border
        ${colorMap[color]}
        ${className}
      `}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            color === 'success' ? 'bg-emerald-400' :
            color === 'warning' ? 'bg-amber-400' :
            color === 'error' ? 'bg-red-400' :
            color === 'accent' ? 'bg-cyan-400' :
            'bg-brand-400'
          }`}
        />
      )}
      {children}
    </span>
  );
}
