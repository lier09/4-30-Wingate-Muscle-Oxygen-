import React from 'react';

interface Props {
  title: string;
  metrics: { label: string; value: string | number }[];
}

export function MetricCard({ title, metrics }: Props) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="bg-gray-50 border-b border-gray-200 px-4 py-3">
        <h3 className="font-semibold text-gray-800 text-sm">{title}</h3>
      </div>
      <div className="p-4 grid grid-cols-2 gap-4">
        {metrics.map((m, i) => (
          <div key={i} className="flex flex-col">
            <span className="text-xs text-gray-500 font-medium uppercase tracking-wider mb-1 line-clamp-1 truncate" title={m.label}>{m.label}</span>
            <span className="text-lg font-semibold text-gray-900 tracking-tight">
              {typeof m.value === 'number' && !isNaN(m.value) ? m.value.toFixed(1) : m.value || 'N/A'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
