import React from 'react';

interface Props {
  title: string;
  metrics: { label: string; value: string | number }[];
}

export function MetricCard({ title, metrics }: Props) {
  return (
    <div className="glass-card glass-card-hover rounded-2xl overflow-hidden border border-white/80 shadow-md">
      <div className="bg-gradient-to-r from-slate-100/80 to-indigo-50/50 backdrop-blur-md border-b border-slate-200/60 px-4 py-3">
        <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">{title}</h3>
      </div>
      <div className="p-4 grid grid-cols-2 gap-4">
        {metrics.map((m, i) => (
          <div key={i} className="flex flex-col">
            <span className="text-[11px] text-slate-500 font-semibold tracking-tight mb-0.5 line-clamp-1 truncate" title={m.label}>{m.label}</span>
            <span className="text-lg font-bold text-slate-900 font-mono tracking-tight">
              {typeof m.value === 'number' && !isNaN(m.value) ? m.value.toFixed(1) : m.value || 'N/A'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

