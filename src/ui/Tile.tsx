import { sizeClass } from './util';

export function Tile({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div class="tile">
      <div class="tile-label">{label}</div>
      <div class={'tile-value ' + cls + sizeClass(value)}>{value}</div>
    </div>
  );
}
