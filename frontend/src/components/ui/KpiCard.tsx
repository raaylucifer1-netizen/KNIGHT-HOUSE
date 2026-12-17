export default function KpiCard({ label, value, tone = "text-ink" }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="panel p-4">
      <p className="label">{label}</p>
      <p className={`num text-3xl font-semibold ${tone}`}>{value}</p>
    </div>
  );
}
