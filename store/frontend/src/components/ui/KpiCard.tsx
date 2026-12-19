export default function KpiCard({
  label,
  value,
  tone = "text-ink",
  sub,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  sub?: string;
}) {
  return (
    <div className="panel group relative overflow-hidden p-4 transition-colors hover:border-muted/60">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-ok/30 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
      <p className="label">{label}</p>
      <p className={`num mt-1 text-3xl font-semibold tracking-tight ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] text-muted">{sub}</p>}
    </div>
  );
}
