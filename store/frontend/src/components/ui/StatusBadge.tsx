const STYLES = {
  IN: "text-ok border-ok/40", OUT: "text-out border-out/40", DAMAGE: "text-crit border-crit/40",
  ADJUSTMENT: "text-warn border-warn/40", LOW: "text-warn border-warn/40", OK: "text-ok border-ok/40",
  TRANSFER_IN: "text-ok border-ok/40", TRANSFER_OUT: "text-out border-out/40", SALE: "text-out border-out/40",
  RETURN: "text-warn border-warn/40",
};
export default function StatusBadge({ status }: { status: keyof typeof STYLES }) {
  return <span className={`num inline-block rounded border px-1.5 py-0.5 text-[11px] font-semibold ${STYLES[status]}`}>{status}</span>;
}
