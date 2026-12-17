import type { VramEstimate } from '../repo/types';

interface VramMeterProps {
  vram: VramEstimate;
  compact?: boolean;
}

export function VramMeter({ vram, compact = false }: VramMeterProps) {
  const denom = Math.max(vram.availableGpuGb, vram.totalGpuGb, 1);
  const weightsW = Math.max(0, (vram.weightsOnGpuGb / denom) * 100);
  const kvW = Math.max(0, (vram.kvCacheGb / denom) * 100);
  const overheadW = Math.max(0, (vram.runtimeOverheadGb / denom) * 100);
  const capacityX = vram.availableGpuGb > 0 ? Math.min(100, (vram.availableGpuGb / denom) * 100) : 100;

  const fitText =
    vram.availableGpuGb === 0
      ? 'CPU mode'
      : vram.fit === 'overflow'
        ? 'Exceeds VRAM'
        : vram.fit === 'tight'
          ? 'Tight headroom'
          : 'Fits comfortably';

  const fitColor =
    vram.availableGpuGb === 0
      ? 'text-slate-600 dark:text-slate-400'
      : vram.fit === 'overflow'
        ? 'text-red-600 dark:text-red-400'
        : vram.fit === 'tight'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-emerald-700 dark:text-emerald-400';

  const weightsFill =
    vram.fit === 'overflow' ? 'fill-red-600 dark:fill-red-500' : 'fill-blue-600 dark:fill-blue-500';

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <div className="font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-slate-100">
          {vram.totalGpuGb.toFixed(1)} GB
          <span className="text-slate-500 dark:text-slate-400">
            {' '}
            / {vram.availableGpuGb > 0 ? `${vram.availableGpuGb} GB` : 'RAM'}
          </span>
        </div>
        <div className={`text-xs font-medium tabular-nums ${fitColor}`}>
          {fitText}
          {vram.availableGpuGb > 0 ? ` · ${vram.utilizationPct}%` : ''}
        </div>
      </div>

      <svg
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-200 dark:bg-slate-800"
        role="img"
        aria-label={`VRAM usage ${vram.totalGpuGb.toFixed(1)} of ${vram.availableGpuGb} GB`}
      >
        <rect x={0} y={0} width={weightsW} height={8} className={weightsFill} />
        <rect x={weightsW} y={0} width={kvW} height={8} className="fill-sky-400 dark:fill-sky-400" />
        <rect x={weightsW + kvW} y={0} width={overheadW} height={8} className="fill-slate-400 dark:fill-slate-500" />
        {vram.fit === 'overflow' && (
          <line
            x1={capacityX}
            y1={0}
            x2={capacityX}
            y2={8}
            strokeWidth={0.8}
            className="stroke-slate-950 dark:stroke-white"
          />
        )}
      </svg>

      {!compact && (
        <dl className="grid grid-cols-3 gap-3 pt-1 text-xs">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Weights (GPU)</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {vram.weightsOnGpuGb.toFixed(1)} GB
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">KV cache</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {vram.kvCacheGb.toFixed(1)} GB
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">CUDA overhead</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {vram.runtimeOverheadGb.toFixed(1)} GB
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
