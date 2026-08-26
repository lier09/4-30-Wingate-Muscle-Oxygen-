import React from "react";
import { ProtocolType, AppSettings } from "../lib/parser";
import { Zap, Clock, Scissors, FileCode, Check, Info, Sparkles, Sliders, HelpCircle } from "lucide-react";

export const PROTOCOL_PRESETS: {
  id: ProtocolType;
  name: string;
  shortName: string;
  sprint: number;
  recovery: number;
  bouts: number;
  desc: string;
  icon: string;
  badge: string;
}[] = [
  {
    id: 'wingate_30_240',
    name: 'Wingate 经典 30s/240s 方案',
    shortName: 'Wingate 30s/240s',
    sprint: 30,
    recovery: 240,
    bouts: 4,
    desc: '4 轮 × 30秒全力冲刺 + 240秒/600秒恢复',
    icon: '⚡',
    badge: 'Wingate 经典'
  },
  {
    id: 'sprint_6_25',
    name: '重复冲刺 6s/25s 方案 (10轮)',
    shortName: '冲刺 6s/25s (10轮)',
    sprint: 6,
    recovery: 25,
    bouts: 10,
    desc: '10 轮 × 6秒全力冲刺 + 25秒恢复',
    icon: '🚀',
    badge: '6s/25s 重复冲刺'
  },
  {
    id: 'sprint_5_25',
    name: '短冲刺 5s/25s 方案 (10轮)',
    shortName: '冲刺 5s/25s (10轮)',
    sprint: 5,
    recovery: 25,
    bouts: 10,
    desc: '10 轮 × 5秒全力冲刺 + 25秒恢复',
    icon: '🔥',
    badge: '5s/25s 重复冲刺'
  },
  {
    id: 'custom',
    name: '自定义冲刺与间歇方案',
    shortName: '自定义方案',
    sprint: 10,
    recovery: 60,
    bouts: 5,
    desc: '自由滑动调节冲刺时长、恢复时长与数据截取区间',
    icon: '⚙️',
    badge: '自由定制'
  }
];

interface Props {
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onProtocolChange: (p: ProtocolType) => void;
  compact?: boolean;
  activeFileHeaderRow?: number;
}

export function ProtocolConfigPanel({
  settings,
  onUpdateSettings,
  onProtocolChange,
  compact = false,
  activeFileHeaderRow
}: Props) {
  const currentSprint = settings.sprint_duration ?? (settings.protocol === 'wingate_30_240' ? 30 : (settings.protocol === 'sprint_5_25' ? 5 : 6));
  const currentRecovery = settings.recovery_duration ?? (settings.protocol === 'wingate_30_240' ? 240 : 25);
  const currentBouts = settings.num_bouts ?? ((settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25') ? 10 : 4);
  const isCropEnabled = settings.max_data_duration !== null && settings.max_data_duration !== undefined && settings.max_data_duration > 0;
  const isManualHeader = settings.header_row_index !== null && settings.header_row_index !== undefined && settings.header_row_index > 0;

  const sprintPresets = [5, 6, 10, 15, 20, 30, 45, 60];
  const recoveryPresets = [20, 25, 30, 60, 120, 180, 240, 300, 600];
  const cropPresets = [
    { label: '300s (5分)', val: 300 },
    { label: '600s (10分)', val: 600 },
    { label: '900s (15分)', val: 900 },
    { label: '1200s (20分)', val: 1200 },
    { label: '1800s (30分)', val: 1800 }
  ];

  return (
    <div className={`space-y-5 ${compact ? 'text-xs' : ''}`}>
      {/* 1. Protocol Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <Zap size={14} className="text-indigo-600" />
            冲刺实验方案选择 (Sprint Protocol)
          </label>
          <span className="text-[11px] text-slate-500 font-medium">点击预设可快速加载标准参数</span>
        </div>

        <div className={`grid ${compact ? 'grid-cols-2 gap-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3'}`}>
          {PROTOCOL_PRESETS.map(opt => {
            const isSelected = (settings.protocol || 'wingate_30_240') === opt.id;
            return (
              <div
                key={opt.id}
                id={`protocol-card-${opt.id}`}
                onClick={() => onProtocolChange(opt.id)}
                className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all duration-200 text-left flex flex-col justify-between relative ${
                  isSelected
                    ? 'border-indigo-600 bg-gradient-to-br from-indigo-50/90 via-purple-50/30 to-white shadow-md shadow-indigo-500/10 ring-2 ring-indigo-500/20'
                    : 'border-slate-200/80 bg-white/70 hover:bg-white hover:border-indigo-300 shadow-2xs'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xl">{opt.icon}</span>
                    {isSelected ? (
                      <span className="bg-indigo-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-0.5 shadow-2xs">
                        <Check size={10} strokeWidth={3} /> 已选
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400">预设</span>
                    )}
                  </div>
                  <h4 className="text-xs font-black text-slate-900 line-clamp-1">{opt.name}</h4>
                  <p className="text-[11px] text-slate-500 mt-1 leading-snug line-clamp-2">{opt.desc}</p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-200/60 flex items-center justify-between text-[11px] font-mono font-bold text-indigo-700">
                  <span className="bg-indigo-100/70 px-1.5 py-0.5 rounded">冲:{opt.sprint}s</span>
                  <span className="bg-purple-100/70 px-1.5 py-0.5 rounded">恢:{opt.recovery}s</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Interactive Parameter Sliders */}
      <div className="bg-white/85 backdrop-blur-md rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
          <Sliders size={15} className="text-indigo-600" />
          <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
            方案参数精细调节 (可滑动调整)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* ① Sprint Duration Slider */}
          <div className="bg-slate-50/70 rounded-xl p-3.5 border border-slate-200/60 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block"></span>
                  冲刺时间 (Sprint Duration)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={currentSprint}
                    onChange={(e) => {
                      const val = Math.max(1, parseInt(e.target.value) || 1);
                      onUpdateSettings({ sprint_duration: val });
                    }}
                    className="w-14 text-center font-mono font-black text-xs bg-white border border-slate-300 rounded-lg py-1 px-1 text-slate-800 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-2xs outline-none"
                  />
                  <span className="text-xs font-extrabold text-slate-600">秒</span>
                </div>
              </div>

              {/* Slider control */}
              <input
                type="range"
                id="sprint-duration-slider"
                min={1}
                max={120}
                step={1}
                value={currentSprint}
                onChange={(e) => onUpdateSettings({ sprint_duration: parseInt(e.target.value) })}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-rose-500 focus:outline-none"
              />

              <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
                <span>1s</span>
                <span>30s</span>
                <span>60s</span>
                <span>120s</span>
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap gap-1.5 mt-3 pt-2 border-t border-slate-200/50">
              <span className="text-[10px] font-bold text-slate-400 self-center mr-0.5">常用:</span>
              {sprintPresets.map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onUpdateSettings({ sprint_duration: p })}
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md transition-all ${
                    currentSprint === p
                      ? 'bg-rose-500 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                  }`}
                >
                  {p}s
                </button>
              ))}
            </div>
          </div>

          {/* ② Recovery Duration Slider */}
          <div className="bg-slate-50/70 rounded-xl p-3.5 border border-slate-200/60 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-500 inline-block"></span>
                  恢复时间 (Recovery Duration)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={5}
                    max={1200}
                    value={currentRecovery}
                    onChange={(e) => {
                      const val = Math.max(5, parseInt(e.target.value) || 5);
                      onUpdateSettings({ recovery_duration: val });
                    }}
                    className="w-16 text-center font-mono font-black text-xs bg-white border border-slate-300 rounded-lg py-1 px-1 text-slate-800 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-2xs outline-none"
                  />
                  <span className="text-xs font-extrabold text-slate-600">秒</span>
                </div>
              </div>

              {/* Slider control */}
              <input
                type="range"
                id="recovery-duration-slider"
                min={5}
                max={600}
                step={5}
                value={currentRecovery}
                onChange={(e) => onUpdateSettings({ recovery_duration: parseInt(e.target.value) })}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600 focus:outline-none"
              />

              <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
                <span>5s</span>
                <span>25s</span>
                <span>240s</span>
                <span>600s</span>
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap gap-1.5 mt-3 pt-2 border-t border-slate-200/50">
              <span className="text-[10px] font-bold text-slate-400 self-center mr-0.5">常用:</span>
              {recoveryPresets.map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onUpdateSettings({ recovery_duration: p })}
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md transition-all ${
                    currentRecovery === p
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                  }`}
                >
                  {p}s
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ③ Data Duration Crop Slider */}
        <div className="bg-slate-50/70 rounded-xl p-3.5 border border-slate-200/60">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Scissors size={14} className="text-amber-600" />
              <label className="text-xs font-bold text-slate-800">
                截取原始数据时长 (Data Duration Slicing)
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdateSettings({ max_data_duration: null })}
                className={`text-xs font-bold px-2.5 py-1 rounded-lg transition-all ${
                  !isCropEnabled
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-100'
                }`}
              >
                全部数据 (全长)
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ max_data_duration: settings.max_data_duration || 600 })}
                className={`text-xs font-bold px-2.5 py-1 rounded-lg transition-all ${
                  isCropEnabled
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-100'
                }`}
              >
                截取前 N 秒
              </button>
            </div>
          </div>

          {isCropEnabled ? (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 font-medium">
                  仅分析前 <span className="font-mono font-bold text-amber-700">{settings.max_data_duration}</span> 秒数据（约 {((settings.max_data_duration || 0)/60).toFixed(1)} 分钟）
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={30}
                    max={7200}
                    step={10}
                    value={settings.max_data_duration || 600}
                    onChange={(e) => {
                      const val = Math.max(30, parseInt(e.target.value) || 30);
                      onUpdateSettings({ max_data_duration: val });
                    }}
                    className="w-20 text-center font-mono font-black text-xs bg-white border border-amber-300 rounded-lg py-1 px-1 text-amber-900 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 shadow-2xs outline-none"
                  />
                  <span className="text-xs font-extrabold text-slate-600">秒</span>
                </div>
              </div>

              <input
                type="range"
                id="max-data-duration-slider"
                min={30}
                max={3600}
                step={30}
                value={settings.max_data_duration || 600}
                onChange={(e) => onUpdateSettings({ max_data_duration: parseInt(e.target.value) })}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-amber-600 focus:outline-none"
              />

              <div className="flex justify-between text-[10px] font-mono text-slate-400">
                <span>30s (0.5分)</span>
                <span>600s (10分)</span>
                <span>1800s (30分)</span>
                <span>3600s (60分)</span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1.5">
                <span className="text-[10px] font-bold text-slate-400 self-center mr-0.5">快捷截取:</span>
                {cropPresets.map(p => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => onUpdateSettings({ max_data_duration: p.val })}
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md transition-all ${
                      settings.max_data_duration === p.val
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 mt-1">
              当前为【全部数据】模式，系统将完整解析 CSV 文件中记录的所有时间点。
            </p>
          )}
        </div>

        {/* ④ Header Row Line Starting Notice & Settings (PROMINENT CALLOUT) */}
        <div className="bg-gradient-to-br from-indigo-50/90 via-sky-50/60 to-purple-50/40 rounded-2xl p-4 border border-indigo-200/80 shadow-xs space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="bg-indigo-600 text-white p-1.5 rounded-xl shadow-2xs mt-0.5 shrink-0">
              <FileCode size={16} />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                  原始数据起始行说明 (Header Row Line Number)
                  <span className="bg-indigo-200/80 text-indigo-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                    关键设置
                  </span>
                </h4>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ header_row_index: null })}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition-all ${
                      !isManualHeader
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-white/80 border border-slate-300 text-slate-600 hover:bg-white'
                    }`}
                  >
                    ✨ 全自动智能探测 (推荐)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ header_row_index: settings.header_row_index || 1 })}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition-all ${
                      isManualHeader
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-white/80 border border-slate-300 text-slate-600 hover:bg-white'
                    }`}
                  >
                    ✏️ 手动指定行号
                  </button>
                </div>
              </div>

              {/* Notice text required by user */}
              <div className="mt-2.5 bg-white/90 rounded-xl p-3 border border-indigo-100/90 text-xs text-slate-700 leading-relaxed space-y-1.5 shadow-2xs">
                <p className="font-semibold text-indigo-950 flex items-center gap-1.5">
                  <Info size={14} className="text-indigo-600 shrink-0" />
                  💡 原始数据从第几行开始说明：
                </p>
                <p className="text-slate-600 pl-5 text-[11.5px]">
                  请确认或指定<span className="font-black text-indigo-900 underline underline-offset-2">第几行是横轴标题列名</span>（例如包含 <code className="bg-slate-100 text-indigo-700 px-1 py-0.5 rounded font-mono text-[11px]">Timestamp</code>, <code className="bg-slate-100 text-rose-700 px-1 py-0.5 rounded font-mono text-[11px]">SmO2 unfiltered</code>, <code className="bg-slate-100 text-blue-700 px-1 py-0.5 rounded font-mono text-[11px]">HHb</code>, <code className="bg-slate-100 text-emerald-700 px-1 py-0.5 rounded font-mono text-[11px]">THb</code>, <code className="bg-slate-100 text-purple-700 px-1 py-0.5 rounded font-mono text-[11px]">Lap/Event</code> 等），其<strong className="font-black text-rose-700">下一行必定是正式测量数据</strong>。
                </p>
                <p className="text-slate-500 pl-5 text-[11px]">
                  默认已开启<strong>全自动智能扫描</strong>，可自动过滤并跳过 Train.Red 导出的前几百行设备元数据与注释。如遇特殊格式亦可切换为手动指定行号。
                </p>
              </div>

              {/* Manual input controls if manual mode */}
              {isManualHeader && (
                <div className="mt-3 p-3 bg-white/90 rounded-xl border border-indigo-200 flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">表头列名所在行号：</span>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      value={settings.header_row_index || 1}
                      onChange={(e) => {
                        const val = Math.max(1, parseInt(e.target.value) || 1);
                        onUpdateSettings({ header_row_index: val });
                      }}
                      className="w-20 text-center font-mono font-black text-xs bg-indigo-50/80 border border-indigo-300 rounded-lg py-1 px-1 text-indigo-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-2xs outline-none"
                    />
                    <span className="text-xs font-bold text-slate-500">行</span>
                  </div>

                  <div className="text-[11px] text-indigo-800 font-mono font-semibold">
                    👉 测量数据将从第 <span className="font-black text-rose-600 underline">{(settings.header_row_index || 1) + 1}</span> 行开始读取
                  </div>
                </div>
              )}

              {!isManualHeader && activeFileHeaderRow && (
                <div className="mt-2 text-[11px] text-emerald-700 font-medium flex items-center gap-1">
                  <span>✓ 智能检测到当前文件表头位于第 <strong className="font-mono font-bold text-emerald-800">{activeFileHeaderRow}</strong> 行（测量数据从第 {activeFileHeaderRow + 1} 行开始）</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
