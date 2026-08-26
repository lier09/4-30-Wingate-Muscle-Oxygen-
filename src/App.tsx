import React, { useState, useMemo, useEffect } from "react";
import { UploadDropzone } from "./components/UploadDropzone";
import { MetricCard } from "./components/MetricCard";
import { processTrainRedFile, ProcessedResult, AppSettings, DataRow, ProtocolType } from "./lib/parser";
import { ProtocolConfigPanel, PROTOCOL_PRESETS } from "./components/ProtocolConfigPanel";
import Plot from 'react-plotly.js';
import * as XLSX from "xlsx";
import { FileText, Download, Activity, CheckCircle, BarChart3, Settings, Zap, Compass, RotateCcw, Sliders, Scissors, FileCode } from "lucide-react";

function getRowStyle(k: any) {
  let h = k.highlight;
  if (!h && k.isCore) {
    h = 'red';
  }
  
  if (h === 'red') {
    return {
      trClass: "bg-rose-50/70 hover:bg-rose-100/80 transition-colors font-semibold border-b border-rose-100/60",
      labelClass: "whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-bold text-rose-950 sm:pl-6 bg-rose-100/30",
      valClass: "whitespace-nowrap px-3 py-2.5 text-xs font-mono text-rose-700 font-extrabold",
      bullet: <span className="text-rose-500 mr-1.5 text-xs">🔴</span>
    };
  } else if (h === 'orange') {
    return {
      trClass: "bg-amber-50/60 hover:bg-amber-100/70 transition-colors font-medium border-b border-amber-100/50",
      labelClass: "whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-semibold text-amber-950 sm:pl-6 bg-amber-100/20",
      valClass: "whitespace-nowrap px-3 py-2.5 text-xs font-mono text-amber-700 font-bold",
      bullet: <span className="text-amber-500 mr-1.5 text-xs">🟠</span>
    };
  } else if (h === 'blue') {
    return {
      trClass: "bg-indigo-50/50 hover:bg-indigo-100/60 transition-colors border-b border-indigo-100/40",
      labelClass: "whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-semibold text-indigo-950 sm:pl-6 bg-indigo-100/20",
      valClass: "whitespace-nowrap px-3 py-2.5 text-xs font-mono text-indigo-700 font-semibold",
      bullet: <span className="text-indigo-500 mr-1.5 text-xs">🔹</span>
    };
  } else {
    return {
      trClass: "hover:bg-slate-100/50 transition-colors border-b border-slate-100/60",
      labelClass: "whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-medium text-slate-800 sm:pl-6 bg-slate-50/30",
      valClass: "whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-700",
      bullet: null
    };
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>({
    protocol: 'wingate_30_240',
    sprint_duration: 30,
    recovery_duration: 240,
    num_bouts: 4,
    max_data_duration: null,
    header_row_index: null,
    baseline_window_w1: 5.0,
    baseline_window: 10.0,
    end_window: 3.0,
    recovery_point_window: 2.5,
    rec30: 30.0,
    rec60: 60.0,
    rec120: 120.0,
    final_recovery_end_window: 10.0,
    use_lap: true
  });

  const updateSettings = (partial: Partial<AppSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...partial };
      if (files.length > 0) {
        setFiles(prevFiles => prevFiles.map(f => ({
          ...f,
          result: processTrainRedFile(f.content, f.name, next)
        })));
      }
      return next;
    });
  };

  const handleProtocolChange = (newProtocol: ProtocolType) => {
    const preset = PROTOCOL_PRESETS.find(p => p.id === newProtocol);
    const newSprint = preset ? preset.sprint : (settings.sprint_duration || 10);
    const newRec = preset ? preset.recovery : (settings.recovery_duration || 60);
    const newBouts = preset ? preset.bouts : (settings.num_bouts || 5);

    updateSettings({
      protocol: newProtocol,
      sprint_duration: newSprint,
      recovery_duration: newRec,
      num_bouts: newBouts
    });
  };

  const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25' || ((settings.sprint_duration ?? 30) <= 10);
  const numBouts = settings.num_bouts ?? (is6sProtocol ? 10 : (settings.protocol === 'custom' ? 5 : 4));
  const boutsList = useMemo(() => Array.from({ length: numBouts }, (_, i) => i + 1), [numBouts]);

  const [files, setFiles] = useState<{name: string, content: string, condition?: string, result?: ProcessedResult}[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("TREND");
  const [zoomSprint, setZoomSprint] = useState(1);
  const [compareVar, setCompareVar] = useState<"SmO2_raw"|"HHb_raw"|"THb_raw"|"HR">("SmO2_raw");
  const [qcSprint, setQcSprint] = useState<number>(1);

  const [multiCompareFiles, setMultiCompareFiles] = useState<string[]>([]);
  const [multiCompareSprint, setMultiCompareSprint] = useState<number>(1);
  const [multiCompareVar, setMultiCompareVar] = useState<"SmO2_raw"|"HHb_raw"|"THb_raw"|"HR">("SmO2_raw");
  const [multiCompareMode, setMultiCompareMode] = useState<"plot"|"metrics">("plot");
  const [groupCompareMetric, setGroupCompareMetric] = useState<"min_5s" | "max_5s" | "rec_rate_5s">("min_5s");

  const groupAverages = useMemo(() => {
    const groups: Record<string, { count: number; metrics: Record<string, number[]> }> = {
      'CON': { count: 0, metrics: {} },
      'HBO': { count: 0, metrics: {} },
      'Other': { count: 0, metrics: {} }
    };

    const keysToAverage = [
      'overall_baseline_SmO2',
      'overall_avg_sprint_min_5s',
      'overall_avg_recovery_max_5s',
      'overall_avg_recovery_rate_5s',
      
      'W1_SmO2_min_5s', 'W2_SmO2_min_5s', 'W3_SmO2_min_5s', 'W4_SmO2_min_5s',
      'W1_SmO2_max_5s', 'W2_SmO2_max_5s', 'W3_SmO2_max_5s', 'W4_SmO2_max_5s',
      'W1_SmO2_rec_rate_5s', 'W2_SmO2_rec_rate_5s', 'W3_SmO2_rec_rate_5s', 'W4_SmO2_rec_rate_5s',

      // Core Heart Rate Averages
      'mean_hr_peak_5s', 'mean_hr_increase_amplitude', 'mean_hrr_60s', 'mean_hrr_120s',
      'final_recovery_hr_10min', 'final_hrr_600s',

      // Heart Rate Sprint Metrics
      'W1_hr_peak_5s', 'W2_hr_peak_5s', 'W3_hr_peak_5s', 'W4_hr_peak_5s',
      'W1_hrr_60s', 'W2_hrr_60s', 'W3_hrr_60s', 'W4_hrr_60s',
      'W1_pre_bout_hr', 'W2_pre_bout_hr', 'W3_pre_bout_hr', 'W4_pre_bout_hr',
      'W1_hrr_fraction_60s', 'W2_hrr_fraction_60s', 'W3_hrr_fraction_60s', 'W4_hrr_fraction_60s'
    ];

    files.forEach(f => {
      if (!f.result || !f.result.metrics) return;
      const cond = f.condition || 'CON';
      if (!groups[cond]) {
        groups[cond] = { count: 0, metrics: {} };
      }
      groups[cond].count++;
      
      keysToAverage.forEach(key => {
        const val = f.result!.metrics[key];
        if (val !== undefined && val !== null && !isNaN(val)) {
          if (!groups[cond].metrics[key]) {
            groups[cond].metrics[key] = [];
          }
          groups[cond].metrics[key].push(val);
        }
      });
    });

    const results: Record<string, { count: number; averages: Record<string, number> }> = {};
    Object.entries(groups).forEach(([cond, data]) => {
      results[cond] = {
        count: data.count,
        averages: {}
      };
      Object.entries(data.metrics).forEach(([key, vals]) => {
        if (vals.length > 0) {
          results[cond].averages[key] = vals.reduce((a, b) => a + b, 0) / vals.length;
        } else {
          results[cond].averages[key] = NaN;
        }
      });
    });

    return results;
  }, [files]);

  useEffect(() => {
    // Keep only valid files
    setMultiCompareFiles(prev => prev.filter(f => files.some(file => file.name === f)));
  }, [files]);

  const [processing, setProcessing] = useState(false);

  const handleFilesAdded = async (newFiles: File[]) => {
    setProcessing(true);
    try {
      const readers = newFiles.map(file => {
        return new Promise<{name: string, content: string}>((resolve) => {
          const isXlsx = file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls');
          if (isXlsx) {
            const reader = new FileReader();
            reader.onload = (e) => {
              try {
                const data = new Uint8Array(e.target?.result as ArrayBuffer);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const csvText = XLSX.utils.sheet_to_csv(worksheet);
                resolve({ name: file.name, content: csvText });
              } catch (err) {
                console.error("XLSX read error:", err);
                resolve({ name: file.name, content: "" });
              }
            };
            reader.readAsArrayBuffer(file);
          } else {
            const reader = new FileReader();
            reader.onload = (e) => resolve({ name: file.name, content: e.target?.result as string });
            reader.readAsText(file);
          }
        });
      });
      const readFiles = await Promise.all(readers);
      
      const processed = readFiles.map(f => {
        const nameUpper = f.name.toUpperCase();
        let condition = 'CON';
        if (nameUpper.includes('HBO')) condition = 'HBO';
        else if (nameUpper.includes('CON')) condition = 'CON';
        else if (nameUpper.includes('OTHER')) condition = 'Other';
        return {
          ...f,
          condition,
          result: processTrainRedFile(f.content, f.name, settings)
        };
      });

      setFiles(prev => [...prev, ...processed]);
      if (!activeFile && processed.length > 0) {
        setActiveFile(processed[0].name);
      }
    } catch (e) {
      console.error(e);
    }
    setProcessing(false);
  };

  const currentResult = useMemo(() => files.find(f => f.name === activeFile)?.result, [files, activeFile]);

  const exportExcel = () => {
    if (files.length === 0) return;
    const wb = XLSX.utils.book_new();
    
    // 1. Unified Metrics (Each row = 1 file/subject)
    const metricsData = files.map(f => ({
      Protocol: settings.protocol === 'sprint_5_25' ? '5s_Sprint_25s_Recovery' : '30s_Sprint_240s_Recovery',
      Condition: f.condition || 'CON',
      File_name: f.name,
      Subject_ID: f.name.split('_')[0] || 'Unknown',
      ...f.result?.metrics
    })).filter(Boolean);
    const wsMetrics = XLSX.utils.json_to_sheet(metricsData);
    XLSX.utils.book_append_sheet(wb, wsMetrics, "All_Subjects_Metrics");

    // 2. QC Data (Add identifiers)
    const qcData = files.flatMap(f => (f.result?.qc || []).map(q => ({
      Subject_ID: f.name.split('_')[0] || 'Unknown',
      File_name: f.name,
      ...q
    })));
    const wsQc = XLSX.utils.json_to_sheet(qcData);
    XLSX.utils.book_append_sheet(wb, wsQc, "QC_Flags");

    // 3. Raw Time Series (All data concatenated)
    const rawData = files.flatMap(f => (f.result?.data || []).map(d => ({
      Subject_ID: f.name.split('_')[0] || 'Unknown',
      File_name: f.name,
      ...d
    })));
    const wsRaw = XLSX.utils.json_to_sheet(rawData);
    XLSX.utils.book_append_sheet(wb, wsRaw, "Raw_Time_Series");

    // 4. Logs
    const logData = files.map(f => f.result?.log).filter(Boolean);
    const wsLog = XLSX.utils.json_to_sheet(logData);
    XLSX.utils.book_append_sheet(wb, wsLog, "Logs");

    XLSX.writeFile(wb, "TrainRed_Wingate_MultiSubject_Analysis.xlsx");
  };

  const tabs = [
    { id: 'TREND', label: 'Dynamic Trend', icon: Activity },
    { id: 'ZOOM', label: 'Wingate Zoom', icon: BarChart3 },
    { id: 'COMPARE', label: 'Sprint Compare', icon: BarChart3 },
    { id: 'MULTI_COMPARE', label: 'Subject Compare', icon: BarChart3 },
    { id: 'GROUP_COMPARE', label: 'Condition Compare (CON/HBO)', icon: BarChart3 },
    { id: 'METRICS', label: 'Metrics', icon: BarChart3 },
    { id: 'QC', label: 'Quality Control', icon: CheckCircle }
  ];

  const renderTrendPlot = () => {
    if (!currentResult) return null;
    const { data, segments } = currentResult;

    // Build shaded regions for sprints
    const shapes: any[] = [];
    Object.entries(segments).forEach(([name, segData]) => {
      if (!segData || segData.length === 0) return;
      if (name.includes('sprint')) {
        shapes.push({
          type: 'rect',
          xref: 'x',
          yref: 'paper',
          x0: segData[0].time,
          x1: segData[segData.length-1].time,
          y0: 0,
          y1: 1,
          fillcolor: 'rgba(255, 69, 0, 0.1)',
          line: { width: 0 }
        });
      }
    });

    return (
      <Plot
        data={[
          {
            x: data.map(d => d.time),
            y: data.map(d => d.SmO2_raw),
            type: 'scatter',
            mode: 'lines',
            name: 'SmO2',
            line: { color: '#ff4500' }
          },
          {
            x: data.map(d => d.time),
            y: data.map(d => d.HHb_raw),
            type: 'scatter',
            mode: 'lines',
            name: 'HHb',
            line: { color: '#3b82f6' },
            yaxis: 'y2'
          }
        ]}
        layout={{
          autosize: true,
          margin: { l: 50, r: 50, t: 30, b: 40 },
          hovermode: 'x unified',
          shapes,
          xaxis: { title: { text: 'Time (s)' }, showgrid: true, gridcolor: '#f0f0f0' },
          yaxis: { title: { text: 'SmO2 (%)', font: {color: '#ff4500'} }, tickfont: {color: '#ff4500'}, showgrid: true, gridcolor: '#f0f0f0' },
          yaxis2: { title: { text: 'HHb (μM)', font: {color: '#3b82f6'} }, tickfont: {color: '#3b82f6'}, overlaying: 'y', side: 'right', showgrid: false },
          legend: { orientation: 'h', y: 1.1, x: 0.5, xanchor: 'center' }
        }}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
      />
    );
  };

  const renderZoomPlot = () => {
    if (!currentResult) return null;
    const { data, segments } = currentResult;
    
    const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25';
    const numBouts = is6sProtocol ? 10 : 4;
    const safeZoomSprint = Math.min(zoomSprint, numBouts);

    const sprintName = `W${safeZoomSprint}_sprint`;
    const recName = `W${safeZoomSprint}_recovery`;
    const sprintData = segments[sprintName] || [];
    
    if (sprintData.length === 0) return <div className="p-8 text-gray-500">Sprint data not found for W{safeZoomSprint}</div>;

    const tStart = sprintData[0].time;
    const preWindow = is6sProtocol ? 5 : 10;
    const postWindow = is6sProtocol ? 35 : 120;
    const plotData = data.filter(d => d.time >= tStart - preWindow && d.time <= tStart + postWindow);

    return (
      <Plot
        data={[
          {
            x: plotData.map(d => d.time),
            y: plotData.map(d => d.SmO2_raw),
            type: 'scatter',
            mode: 'lines+markers',
            name: 'SmO2',
            line: { color: '#ff4500' },
            marker: { size: 4 }
          },
          {
            x: plotData.map(d => d.time),
            y: plotData.map(d => d.HHb_raw),
            type: 'scatter',
            mode: 'lines+markers',
            name: 'HHb',
            line: { color: '#3b82f6' },
            yaxis: 'y2',
            marker: { size: 4 }
          }
        ]}
        layout={{
          autosize: true,
          margin: { l: 50, r: 50, t: 30, b: 40 },
          hovermode: 'x unified',
          shapes: [
            {
              type: 'rect',
              xref: 'x',
              yref: 'paper',
              x0: sprintData[0].time,
              x1: sprintData[sprintData.length-1].time,
              y0: 0,
              y1: 1,
              fillcolor: 'rgba(255, 69, 0, 0.1)',
              line: { width: 0 }
            }
          ],
          xaxis: { title: { text: 'Time (s)' } },
          yaxis: { title: { text: 'SmO2 (%)', font: {color: '#ff4500'} }, tickfont: {color: '#ff4500'} },
          yaxis2: { title: { text: 'HHb (μM)', font: {color: '#3b82f6'} }, tickfont: {color: '#3b82f6'}, overlaying: 'y', side: 'right' }
        }}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
      />
    );
  };

  const renderComparePlot = () => {
    if (!currentResult) return null;
    const { data, segments } = currentResult;
    
    const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25';
    const numBouts = is6sProtocol ? 10 : 4;
    const plotData: any[] = [];
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#f97316', '#06b6d4', '#14b8a6', '#6366f1'];
    const preWindow = is6sProtocol ? 5 : 10;
    const postWindow = is6sProtocol ? 35 : 120;
    
    for(let i=1; i<=numBouts; i++) {
        const sprintData = segments[`W${i}_sprint`];
        if (!sprintData || sprintData.length === 0) continue;
        const tStart = sprintData[0].time;
        
        const subset = data.filter(d => d.time >= tStart - preWindow && d.time <= tStart + postWindow);
        
        plotData.push({
            x: subset.map(d => d.time - tStart), // relative time
            y: subset.map(d => d[compareVar]),
            type: 'scatter',
            mode: 'lines',
            name: `W${i} Sprint`,
            line: { color: colors[(i-1) % colors.length] }
        });
    }

    return (
      <Plot
        data={plotData}
        layout={{
          autosize: true,
          margin: { l: 50, r: 50, t: 30, b: 40 },
          hovermode: 'x unified',
          xaxis: { title: { text: 'Relative Time (s)' }, range: [-preWindow, postWindow] },
          yaxis: { title: { text: compareVar } }
        }}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
      />
    );
  };

  const renderMultiComparePlot = () => {
    if (multiCompareFiles.length === 0) {
       return <div className="p-8 text-gray-500 flex justify-center items-center h-full">Select files to compare</div>;
    }
    
    const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25';
    const numBouts = is6sProtocol ? 10 : 4;
    const safeMultiCompareSprint = Math.min(multiCompareSprint, numBouts);

    const plotData: any[] = [];
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#f97316', '#06b6d4'];
    const preWindow = is6sProtocol ? 5 : 10;
    const postWindow = is6sProtocol ? 35 : 120;
    
    multiCompareFiles.forEach((fileName, i) => {
        const fileObj = files.find(f => f.name === fileName);
        if (!fileObj || !fileObj.result) return;

        const { data, segments } = fileObj.result;
        const sprintData = segments[`W${safeMultiCompareSprint}_sprint`];
        
        if (!sprintData || sprintData.length === 0) return;
        
        const tStart = sprintData[0].time;
        const subset = data.filter(d => d.time >= tStart - preWindow && d.time <= tStart + postWindow);
        
        plotData.push({
            x: subset.map(d => d.time - tStart), // relative time
            y: subset.map(d => d[multiCompareVar]),
            type: 'scatter',
            mode: 'lines',
            name: fileName.length > 20 ? fileName.substring(0, 17) + '...' : fileName,
            line: { color: colors[i % colors.length] }
        });
    });

    return (
      <Plot
        data={plotData}
        layout={{
          autosize: true,
          margin: { l: 50, r: 50, t: 30, b:40 },
          hovermode: 'x unified',
          xaxis: { title: { text: 'Relative Time (s)' }, range: [-preWindow, postWindow] },
          yaxis: { title: { text: multiCompareVar } }
        }}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
      />
    );
  };

  const renderMultiCompareMetrics = () => {
    if (multiCompareFiles.length === 0) {
       return <div className="p-8 text-gray-500 flex justify-center items-center h-full">Select files to compare</div>;
    }

    const formatVal = (val: any) => {
      if (val === undefined || val === null || (typeof val === 'number' && isNaN(val))) return 'NA';
      if (typeof val === 'boolean') return val ? '是' : '否';
      return typeof val === 'number' ? val.toFixed(2) : val;
    };

    const varGroups = [
      {
        name: 'SmO₂ Parameters',
        keys: [
          { key: 'pre_bout_baseline_smo2', label: '每次冲刺前基线 SmO₂ (pre_bout_baseline_smo2)', highlight: 'red' },
          { key: 'smo2_nadir_5s', label: '冲刺最低 SmO₂，5s平均 (smo2_nadir_5s)', highlight: 'red' },
          { key: 'smo2_nadir_time_abs', label: '最低点绝对时间 (smo2_nadir_time_abs)' },
          { key: 'smo2_nadir_time_from_sprint_onset', label: '最低点相对冲刺开始时间 (smo2_nadir_time_from_sprint_onset)' },
          { key: 'desaturation_amplitude', label: '脱氧幅度 (desaturation_amplitude)', highlight: 'red' },
          { key: 'desaturation_slope', label: '脱氧斜率 (desaturation_slope)' },
          { key: 'desaturation_rate_abs', label: '脱氧绝对速率 (desaturation_rate_abs)' },
          { key: 'sprint_mean_smo2', label: '冲刺均值 (sprint_mean_smo2)' },
          { key: 'sprint_end_smo2_5s', label: '冲刺结束前5s均值 (sprint_end_smo2_5s)' },
          { key: 'sprint_smo2_auc', label: '冲刺SmO₂曲线面积 (sprint_smo2_auc)' },
          { key: 'desaturation_deficit_auc', label: '缺氧累计负荷面积 (desaturation_deficit_auc)' },
          { key: 'reoxygenation_slope_30s', label: '30s复氧斜率 (reoxygenation_slope_30s)' },
          { key: 'reoxygenation_slope_60s', label: '60s复氧斜率 (reoxygenation_slope_60s)', highlight: 'red' },
          { key: 'reoxygenation_slope_60s_r2', label: '60s复氧拟合度 R² (reoxygenation_slope_60s_r2)', highlight: 'blue' },
          { key: 'reoxygenation_slope_120s', label: '120s复氧斜率 (reoxygenation_slope_120s)' },
          { key: 't50_reoxygenation', label: '半恢复时间 T50 (t50_reoxygenation)', highlight: 'red' },
          { key: 'target_50_smo2', label: '半恢复目标值 (target_50_smo2)' },
          { key: 't50_within_60s', label: '60s内完成T50判定 (t50_within_60s)', highlight: 'blue' },
          { key: 'reoxygenation_amplitude_30s', label: '30s复氧幅度 (reoxygenation_amplitude_30s)' },
          { key: 'reoxygenation_amplitude_60s', label: '60s复氧幅度 (reoxygenation_amplitude_60s)', highlight: 'orange' },
          { key: 'reoxygenation_amplitude_120s', label: '120s复氧幅度 (reoxygenation_amplitude_120s)' },
          { key: 'recovery_fraction_60s', label: '60s恢复百分比 (recovery_fraction_60s)', highlight: 'red' },
          { key: 'recovery_fraction_120s', label: '120s恢复百分比 (recovery_fraction_120s)' },
          { key: 'reoxygenation_auc_60s', label: '60s复氧面积 (reoxygenation_auc_60s)', highlight: 'orange' },
          { key: 'reoxygenation_auc_120s', label: '120s复氧面积 (reoxygenation_auc_120s)' },
          { key: 'peak_recovery_smo2_5s', label: '恢复最高连续5s均值 (peak_recovery_smo2_5s)' },
          { key: 'peak_recovery_smo2_time_abs', label: '恢复最高点绝对时间 (peak_recovery_smo2_time_abs)' },
          { key: 'peak_recovery_time_from_recovery_onset', label: '恢复最高点相对恢复开始时间 (peak_recovery_time_from_recovery_onset)' },
          { key: 'recovery_smo2_30s', label: '恢复 30s 均值 (recovery_smo2_30s)' },
          { key: 'recovery_smo2_60s', label: '恢复 60s 均值 (recovery_smo2_60s)' },
          { key: 'recovery_smo2_120s', label: '恢复 120s 均值 (recovery_smo2_120s)' },
        ]
      },
      {
        name: 'HHb Parameters',
        keys: [
          { key: 'pre_bout_baseline_hhb', label: '冲刺前基线 HHb (pre_bout_baseline_hhb)' },
          { key: 'hhb_peak_5s', label: '冲刺最高 HHb，5s平均 (hhb_peak_5s)' },
          { key: 'hhb_delta', label: '脱氧幅度 ΔHHb (hhb_delta)' },
          { key: 'hhb_slope', label: '冲刺增加斜率 (hhb_slope)' },
          { key: 'hhb_recovery_slope_60s', label: '恢复 60s 减少斜率 (hhb_recovery_slope_60s)' },
        ]
      },
      {
        name: 'O₂Hb Parameters',
        keys: [
          { key: 'o2hb_nadir_5s', label: '冲刺最低 O₂Hb，5s平均 (o2hb_nadir_5s)' },
          { key: 'o2hb_recovery_slope_60s', label: '恢复 60s 增加斜率 (o2hb_recovery_slope_60s)' }
        ]
      },
      {
        name: 'THb Parameters',
        keys: [
          { key: 'pre_bout_baseline_thb', label: '冲刺前基线 THb (pre_bout_baseline_thb)' },
          { key: 'THb_min', label: 'Sprint Min (THb_min)' },
          { key: 'THb_max', label: 'Sprint Max (THb_max)' },
          { key: 'THb_mean', label: 'Sprint Mean (THb_mean)' },
          { key: 'THb_end', label: 'Sprint End (THb_end)' },
          { key: 'THb_delta_min', label: 'Delta Min (THb_delta_min)' },
          { key: 'THb_delta_max', label: 'Delta Max (THb_delta_max)' },
          { key: 'THb_range', label: 'Range (THb_range)' },
          { key: 'THb_slope', label: 'Slope (THb_slope)' },
          { key: 'THb_AUC', label: 'AUC (THb_AUC)' },
          { key: 'THb_change_AUC', label: 'Change AUC (THb_change_AUC)' },
          { key: 'thb_delta', label: '相对基线最大振幅 (thb_delta)' },
          { key: 'thb_auc', label: '相对变化积分面积 (thb_auc)' },
        ]
      },
      {
        name: 'HR Parameters',
        keys: [
          { key: 'pre_bout_hr', label: '每次冲刺前HR基线 (pre_bout_hr)', isCore: true },
          { key: 'sprint_mean_hr', label: '冲刺期平均HR (sprint_mean_hr)' },
          { key: 'sprint_end_hr_5s', label: '冲刺末端HR (sprint_end_hr_5s)' },
          { key: 'hr_peak_5s', label: 'HR峰值 (hr_peak_5s)', isCore: true },
          { key: 'hr_peak_time', label: 'HR峰值出现时间 (hr_peak_time)' },
          { key: 'hr_increase_amplitude', label: 'HR上升幅度 (hr_increase_amplitude)', isCore: true },
          { key: 'hr_rise_slope', label: 'HR上升速率 (hr_rise_slope)' },
          { key: 'recovery_hr_30s', label: '恢复30s HR (recovery_hr_30s)' },
          { key: 'recovery_hr_60s', label: '恢复60s HR (recovery_hr_60s)' },
          { key: 'recovery_hr_120s', label: '恢复120s HR (recovery_hr_120s)' },
          { key: 'recovery_hr_240s', label: '恢复240s HR (recovery_hr_240s)' },
          { key: 'hrr_60s', label: 'HRR60 (hrr_60s)', isCore: true },
          { key: 'hrr_120s', label: 'HRR120 (hrr_120s)', isCore: true },
          { key: 'hrr_240s', label: 'HRR240 (hrr_240s)' },
          { key: 'hrr_fraction_60s', label: 'HR恢复百分比60s (hrr_fraction_60s)' },
          { key: 'hrr_fraction_120s', label: 'HR恢复百分比120s (hrr_fraction_120s)' },
          { key: 'hr_recovery_slope_120s', label: 'HR恢复斜率0–120s (hr_recovery_slope_120s)' },
          { key: 'final_recovery_hr_3min', label: '最终恢复 3min HR (final_recovery_hr_3min)' },
          { key: 'final_recovery_hr_5min', label: '最终恢复 5min HR (final_recovery_hr_5min)' },
          { key: 'final_recovery_hr_10min', label: '最终恢复 10min HR (final_recovery_hr_10min)', isCore: true },
          { key: 'final_hrr_600s', label: '最终恢复 HRR600 (final_hrr_600s)' }
        ]
      }
    ];

    const selectedFileObjs = multiCompareFiles
      .map(fileName => files.find(f => f.name === fileName))
      .filter(f => f && f.result) as NonNullable<typeof files[0]>[];

    return (
      <div className="flex flex-col gap-6 overflow-y-auto pr-2 pb-8 h-full relative" style={{ zIndex: 0 }}>
        {varGroups.map(group => (
          <div key={group.name} className="overflow-x-auto shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 bg-white overflow-hidden">
            <h3 className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900 border-l-4 border-l-blue-500">
              {group.name} (Sprint {multiCompareSprint})
            </h3>
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-[#fafafa]">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider sm:pl-6 w-1/5">Variable</th>
                  {selectedFileObjs.map((fileObj, i) => (
                     <th key={fileObj.name} scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-blue-600 uppercase tracking-wider">
                       {fileObj.name.length > 20 ? fileObj.name.substring(0, 17) + '...' : fileObj.name}
                     </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {group.keys.map((k, i) => {
                  const style = getRowStyle(k);
                  return (
                    <tr key={i} className={style.trClass}>
                      <td className={style.labelClass}>
                        {style.bullet}
                        {k.label}
                      </td>
                      {selectedFileObjs.map((fileObj) => {
                         const metrics = fileObj.result!.metrics;
                         return (
                           <td key={fileObj.name} className={style.valClass}>
                             {formatVal(metrics[`W${multiCompareSprint}_${k.key}`])}
                           </td>
                         );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  };

  const renderGroupCompare = () => {
    if (files.length === 0) {
      return (
        <div className="p-8 text-gray-500 flex flex-col justify-center items-center h-full gap-2">
          <Activity size={40} className="text-gray-300 animate-pulse" />
          <p className="font-medium text-gray-600">Please import files first to see group comparisons</p>
          <p className="text-xs text-gray-400">Ensure some files contain "CON" or "HBO" in their names or set their conditions in the sidebar.</p>
        </div>
      );
    }

    const formatVal = (val: any) => {
      if (val === undefined || val === null || isNaN(val)) return '-';
      return typeof val === 'number' ? val.toFixed(2) : val;
    };

    const formatPct = (val: any) => {
      if (val === undefined || val === null || isNaN(val)) return '-';
      const sign = val > 0 ? '+' : '';
      return `${sign}${val.toFixed(1)}%`;
    };

    // Calculate diff and percent change
    const getDiffStats = (conVal: number, hboVal: number) => {
      if (isNaN(conVal) || isNaN(hboVal)) return { diff: NaN, pct: NaN };
      const diff = hboVal - conVal;
      const pct = conVal !== 0 ? (diff / conVal) * 100 : NaN;
      return { diff, pct };
    };

    const coreMetrics = [
      { key: 'overall_baseline_SmO2', label: '基线 SmO₂ (Baseline)', unit: '%' },
      { key: 'overall_avg_sprint_min_5s', label: '四次冲刺最低的平均值 (Sprint Min 5s Avg)', unit: '%' },
      { key: 'overall_avg_recovery_max_5s', label: '恢复最高值的平均值 (Recovery Max 5s Avg)', unit: '%' },
      { key: 'overall_avg_recovery_rate_5s', label: '恢复速率的平均值 (Recovery Rate Avg)', unit: '%/s' },
      
      // Core Heart Rate Summary
      { key: 'mean_hr_peak_5s', label: '🔴 心率峰值平均值 (HR Peak Avg)', unit: 'bpm' },
      { key: 'mean_hr_increase_amplitude', label: '🔴 心率上升幅度平均值 (HR Increase Avg)', unit: 'bpm' },
      { key: 'mean_hrr_60s', label: '🔴 HRR60 平均值 (HRR60 Avg)', unit: 'bpm' },
      { key: 'mean_hrr_120s', label: '🔴 HRR120 平均值 (HRR120 Avg)', unit: 'bpm' },
      { key: 'final_recovery_hr_10min', label: '🔴 最终 10min 恢复心率 (10min Recovery HR)', unit: 'bpm' },
      { key: 'final_hrr_600s', label: '最终 10min HRR600 (HRR600)', unit: 'bpm' },
    ];

    const sprintDetails = [
      {
        section: '每次冲刺最低点前5秒均值 (Sprint Min 5s Avg)',
        keys: [
          { key: 'W1_SmO2_min_5s', label: 'W1 Sprint Min (5s)' },
          { key: 'W2_SmO2_min_5s', label: 'W2 Sprint Min (5s)' },
          { key: 'W3_SmO2_min_5s', label: 'W3 Sprint Min (5s)' },
          { key: 'W4_SmO2_min_5s', label: 'W4 Sprint Min (5s)' },
        ]
      },
      {
        section: '每次恢复最高点前5秒均值 (Recovery Peak 5s Avg)',
        keys: [
          { key: 'W1_SmO2_max_5s', label: 'W1 Recovery Peak (5s)' },
          { key: 'W2_SmO2_max_5s', label: 'W2 Recovery Peak (5s)' },
          { key: 'W3_SmO2_max_5s', label: 'W3 Recovery Peak (5s)' },
          { key: 'W4_SmO2_max_5s', label: 'W4 Recovery Peak (5s)' },
        ]
      },
      {
        section: '每次恢复速率 (Recovery Rate 5s Avg)',
        keys: [
          { key: 'W1_SmO2_rec_rate_5s', label: 'W1 Recovery Rate' },
          { key: 'W2_SmO2_rec_rate_5s', label: 'W2 Recovery Rate' },
          { key: 'W3_SmO2_rec_rate_5s', label: 'W3 Recovery Rate' },
          { key: 'W4_SmO2_rec_rate_5s', label: 'W4 Recovery Rate' },
        ]
      },
      {
        section: '每次冲刺心率峰值 (HR Peak 5s)',
        keys: [
          { key: 'W1_hr_peak_5s', label: 'W1 HR Peak (5s)' },
          { key: 'W2_hr_peak_5s', label: 'W2 HR Peak (5s)' },
          { key: 'W3_hr_peak_5s', label: 'W3 HR Peak (5s)' },
          { key: 'W4_hr_peak_5s', label: 'W4 HR Peak (5s)' },
        ]
      },
      {
        section: '每次恢复 60s 心率绝对降低 (HRR60)',
        keys: [
          { key: 'W1_hrr_60s', label: 'W1 HRR60' },
          { key: 'W2_hrr_60s', label: 'W2 HRR60' },
          { key: 'W3_hrr_60s', label: 'W3 HRR60' },
          { key: 'W4_hrr_60s', label: 'W4 HRR60' },
        ]
      },
      {
        section: '每次恢复 60s 心率百分比恢复率 (HRR%60)',
        keys: [
          { key: 'W1_hrr_fraction_60s', label: 'W1 HRR%60' },
          { key: 'W2_hrr_fraction_60s', label: 'W2 HRR%60' },
          { key: 'W3_hrr_fraction_60s', label: 'W3 HRR%60' },
          { key: 'W4_hrr_fraction_60s', label: 'W4 HRR%60' },
        ]
      }
    ];

    // Build chart data based on active groupCompareMetric selection
    const sprints = ['W1', 'W2', 'W3', 'W4'];
    let conVals: number[] = [];
    let hboVals: number[] = [];
    let yTitle = 'SmO₂ (%)';

    if (groupCompareMetric === 'min_5s') {
      conVals = sprints.map(w => groupAverages['CON']?.averages[`${w}_SmO2_min_5s`] || NaN);
      hboVals = sprints.map(w => groupAverages['HBO']?.averages[`${w}_SmO2_min_5s`] || NaN);
      yTitle = 'Sprint Min 5s Avg (%)';
    } else if (groupCompareMetric === 'max_5s') {
      conVals = sprints.map(w => groupAverages['CON']?.averages[`${w}_SmO2_max_5s`] || NaN);
      hboVals = sprints.map(w => groupAverages['HBO']?.averages[`${w}_SmO2_max_5s`] || NaN);
      yTitle = 'Recovery Peak 5s Avg (%)';
    } else {
      conVals = sprints.map(w => groupAverages['CON']?.averages[`${w}_SmO2_rec_rate_5s`] || NaN);
      hboVals = sprints.map(w => groupAverages['HBO']?.averages[`${w}_SmO2_rec_rate_5s`] || NaN);
      yTitle = 'Recovery Rate (%/s)';
    }

    const chartData: any[] = [
      {
        x: sprints,
        y: conVals,
        name: `CON (N=${groupAverages['CON']?.count || 0})`,
        type: 'bar',
        marker: { color: '#3b82f6' }
      },
      {
        x: sprints,
        y: hboVals,
        name: `HBO (N=${groupAverages['HBO']?.count || 0})`,
        type: 'bar',
        marker: { color: '#10b981' }
      }
    ];

    return (
      <div className="flex flex-col xl:flex-row gap-6 h-full overflow-y-auto pr-2 pb-8">
        {/* Left side: Tables */}
        <div className="flex-1 flex flex-col gap-6">
          {/* Core Summary */}
          <div className="overflow-hidden shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 bg-white">
            <h3 className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900 border-l-4 border-l-indigo-600 flex justify-between items-center">
              <span>环境条件核心指标汇总 (Core Group Summary)</span>
              <span className="text-xs text-gray-500 font-normal">
                CON (N={groupAverages['CON']?.count || 0}) vs HBO (N={groupAverages['HBO']?.count || 0})
              </span>
            </h3>
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-[#fafafa]">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider sm:pl-6">指标 (Metric)</th>
                  <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-blue-600 uppercase tracking-wider">CON 组均值</th>
                  <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-emerald-600 uppercase tracking-wider">HBO 组均值</th>
                  <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">绝对差值 (HBO-CON)</th>
                  <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">变化百分比 (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {coreMetrics.map((item, idx) => {
                  const conVal = groupAverages['CON']?.averages[item.key] || NaN;
                  const hboVal = groupAverages['HBO']?.averages[item.key] || NaN;
                  const { diff, pct } = getDiffStats(conVal, hboVal);

                  return (
                    <tr key={idx} className="hover:bg-indigo-50/20 transition-colors">
                      <td className="whitespace-nowrap py-3 pl-4 pr-3 text-xs font-medium text-gray-900 sm:pl-6 bg-gray-50/20">{item.label}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-700 font-mono">{formatVal(conVal)}{item.unit}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-700 font-mono">{formatVal(hboVal)}{item.unit}</td>
                      <td className={`whitespace-nowrap px-3 py-3 text-xs font-mono font-semibold ${isNaN(diff) ? 'text-gray-400' : diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {isNaN(diff) ? '-' : (diff > 0 ? '+' : '') + diff.toFixed(2)}{item.unit}
                      </td>
                      <td className={`whitespace-nowrap px-3 py-3 text-xs font-mono font-semibold ${isNaN(pct) ? 'text-gray-400' : pct > 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {formatPct(pct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Detailed Sections */}
          {sprintDetails.map((sec, secIdx) => (
            <div key={secIdx} className="overflow-hidden shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 bg-white">
              <h3 className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900 border-l-4 border-l-blue-500">
                {sec.section}
              </h3>
              <table className="min-w-full divide-y divide-gray-300">
                <thead className="bg-[#fafafa]">
                  <tr>
                    <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider sm:pl-6">阶段</th>
                    <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-blue-600 uppercase tracking-wider">CON 组均值</th>
                    <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-emerald-600 uppercase tracking-wider">HBO 组均值</th>
                    <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">差值</th>
                    <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">变化 (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {sec.keys.map((k, i) => {
                    const conVal = groupAverages['CON']?.averages[k.key] || NaN;
                    const hboVal = groupAverages['HBO']?.averages[k.key] || NaN;
                    const { diff, pct } = getDiffStats(conVal, hboVal);

                    return (
                      <tr key={i} className="hover:bg-blue-50/20 transition-colors">
                        <td className="whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-medium text-gray-900 sm:pl-6 bg-gray-50/20">{k.label}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-gray-700 font-mono">{formatVal(conVal)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-gray-700 font-mono">{formatVal(hboVal)}</td>
                        <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-semibold ${isNaN(diff) ? 'text-gray-400' : diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {isNaN(diff) ? '-' : (diff > 0 ? '+' : '') + diff.toFixed(2)}
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-semibold ${isNaN(pct) ? 'text-gray-400' : pct > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {formatPct(pct)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        {/* Right side: Chart comparison */}
        <div className="w-full xl:w-[480px] flex flex-col gap-4">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 h-[450px] flex flex-col">
            <h3 className="font-semibold text-gray-800 text-sm mb-3">CON vs HBO 柱状比较图 (Group Chart)</h3>
            
            <div className="flex gap-1.5 bg-gray-100 p-1 rounded-lg mb-4">
              <button
                onClick={() => setGroupCompareMetric('min_5s')}
                className={`flex-1 text-center py-1.5 text-xs font-medium rounded-md transition-colors ${
                  groupCompareMetric === 'min_5s' ? 'bg-white shadow text-blue-600' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Sprint Min
              </button>
              <button
                onClick={() => setGroupCompareMetric('max_5s')}
                className={`flex-1 text-center py-1.5 text-xs font-medium rounded-md transition-colors ${
                  groupCompareMetric === 'max_5s' ? 'bg-white shadow text-blue-600' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Recovery Peak
              </button>
              <button
                onClick={() => setGroupCompareMetric('rec_rate_5s')}
                className={`flex-1 text-center py-1.5 text-xs font-medium rounded-md transition-colors ${
                  groupCompareMetric === 'rec_rate_5s' ? 'bg-white shadow text-blue-600' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Recovery Rate
              </button>
            </div>

            <div className="flex-1 w-full h-full relative">
              <Plot
                data={chartData}
                layout={{
                  autosize: true,
                  margin: { l: 45, r: 20, t: 20, b: 40 },
                  barmode: 'group',
                  xaxis: { title: { text: 'Sprints' } },
                  yaxis: { title: { text: yTitle } },
                  legend: { orientation: 'h', y: -0.15 }
                }}
                useResizeHandler
                style={{ width: '100%', height: '100%' }}
              />
            </div>
          </div>

          <div className="bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl p-5 text-white shadow-md">
            <h4 className="font-bold text-sm mb-2 flex items-center gap-1.5">💡 环境对照解析 (Grouping Context)</h4>
            <p className="text-xs leading-relaxed opacity-90">
              这里针对 <strong>CON (对照条件)</strong> 与 <strong>HBO (高压氧环境条件)</strong> 的指标进行了自动组间均值汇总。 
            </p>
            <p className="text-xs leading-relaxed opacity-90 mt-2 font-medium">
              支持手动归类：
            </p>
            <p className="text-xs leading-relaxed opacity-90 mt-1">
              您可以在侧边栏 <strong>Files</strong> 列表中，点击每个文件下方的 <strong>Condition</strong> 选择器，自由更改、微调每个测试者对应的试验环境。更改后此页面的组间均值会自动重新计算。
            </p>
          </div>
        </div>
      </div>
    );
  };

  const renderComprehensiveMetrics = () => {
    if (!currentResult) return null;
    const { metrics } = currentResult;

    const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25';
    const numBouts = is6sProtocol ? 10 : 4;
    const boutsList = Array.from({ length: numBouts }, (_, i) => i + 1);

    const formatVal = (val: any) => {
      if (val === undefined || val === null || (typeof val === 'number' && isNaN(val))) return 'NA';
      if (typeof val === 'boolean') return val ? '是' : '否';
      return typeof val === 'number' ? val.toFixed(2) : val;
    };

    const varGroups = [
      {
        name: 'SmO₂ Parameters',
        keys: [
          { key: 'pre_bout_baseline_smo2', label: '每次冲刺前基线 SmO₂ (pre_bout_baseline_smo2)', highlight: 'red' },
          { key: 'smo2_nadir_5s', label: '冲刺最低 SmO₂，5s平均 (smo2_nadir_5s)', highlight: 'red' },
          { key: 'smo2_nadir_time_abs', label: '最低点绝对时间 (smo2_nadir_time_abs)' },
          { key: 'smo2_nadir_time_from_sprint_onset', label: '最低点相对冲刺开始时间 (smo2_nadir_time_from_sprint_onset)' },
          { key: 'desaturation_amplitude', label: '脱氧幅度 (desaturation_amplitude)', highlight: 'red' },
          { key: 'desaturation_slope', label: '脱氧斜率 (desaturation_slope)' },
          { key: 'desaturation_rate_abs', label: '脱氧绝对速率 (desaturation_rate_abs)' },
          { key: 'sprint_mean_smo2', label: '冲刺均值 (sprint_mean_smo2)' },
          { key: 'sprint_end_smo2_5s', label: '冲刺结束前5s均值 (sprint_end_smo2_5s)' },
          { key: 'sprint_smo2_auc', label: '冲刺SmO₂曲线面积 (sprint_smo2_auc)' },
          { key: 'desaturation_deficit_auc', label: '缺氧累计负荷面积 (desaturation_deficit_auc)' },
          { key: 'reoxygenation_slope_30s', label: '30s复氧斜率 (reoxygenation_slope_30s)' },
          { key: 'reoxygenation_slope_60s', label: '60s复氧斜率 (reoxygenation_slope_60s)', highlight: 'red' },
          { key: 'reoxygenation_slope_60s_r2', label: '60s复氧拟合度 R² (reoxygenation_slope_60s_r2)', highlight: 'blue' },
          { key: 'reoxygenation_slope_120s', label: '120s复氧斜率 (reoxygenation_slope_120s)' },
          { key: 't50_reoxygenation', label: '半恢复时间 T50 (t50_reoxygenation)', highlight: 'red' },
          { key: 'target_50_smo2', label: '半恢复目标值 (target_50_smo2)' },
          { key: 't50_within_60s', label: '60s内完成T50判定 (t50_within_60s)', highlight: 'blue' },
          { key: 'reoxygenation_amplitude_30s', label: '30s复氧幅度 (reoxygenation_amplitude_30s)' },
          { key: 'reoxygenation_amplitude_60s', label: '60s复氧幅度 (reoxygenation_amplitude_60s)', highlight: 'orange' },
          { key: 'reoxygenation_amplitude_120s', label: '120s复氧幅度 (reoxygenation_amplitude_120s)' },
          { key: 'recovery_fraction_60s', label: '60s恢复百分比 (recovery_fraction_60s)', highlight: 'red' },
          { key: 'recovery_fraction_120s', label: '120s恢复百分比 (recovery_fraction_120s)' },
          { key: 'reoxygenation_auc_60s', label: '60s复氧面积 (reoxygenation_auc_60s)', highlight: 'orange' },
          { key: 'reoxygenation_auc_120s', label: '120s复氧面积 (reoxygenation_auc_120s)' },
          { key: 'peak_recovery_smo2_5s', label: '恢复最高连续5s均值 (peak_recovery_smo2_5s)' },
          { key: 'peak_recovery_smo2_time_abs', label: '恢复最高点绝对时间 (peak_recovery_smo2_time_abs)' },
          { key: 'peak_recovery_time_from_recovery_onset', label: '恢复最高点相对恢复开始时间 (peak_recovery_time_from_recovery_onset)' },
          { key: 'recovery_smo2_30s', label: '恢复 30s 均值 (recovery_smo2_30s)' },
          { key: 'recovery_smo2_60s', label: '恢复 60s 均值 (recovery_smo2_60s)' },
          { key: 'recovery_smo2_120s', label: '恢复 120s 均值 (recovery_smo2_120s)' },
        ]
      },
      {
        name: 'HHb Parameters',
        keys: [
          { key: 'pre_bout_baseline_hhb', label: '冲刺前基线 HHb (pre_bout_baseline_hhb)' },
          { key: 'hhb_peak_5s', label: '冲刺最高 HHb，5s平均 (hhb_peak_5s)' },
          { key: 'hhb_delta', label: '脱氧幅度 ΔHHb (hhb_delta)' },
          { key: 'hhb_slope', label: '冲刺增加斜率 (hhb_slope)' },
          { key: 'hhb_recovery_slope_60s', label: '恢复 60s 减少斜率 (hhb_recovery_slope_60s)' },
        ]
      },
      {
        name: 'O₂Hb Parameters',
        keys: [
          { key: 'o2hb_nadir_5s', label: '冲刺最低 O₂Hb，5s平均 (o2hb_nadir_5s)' },
          { key: 'o2hb_recovery_slope_60s', label: '恢复 60s 增加斜率 (o2hb_recovery_slope_60s)' }
        ]
      },
      {
        name: 'THb Parameters',
        keys: [
          { key: 'pre_bout_baseline_thb', label: '冲刺前基线 THb (pre_bout_baseline_thb)' },
          { key: 'THb_min', label: 'Sprint Min (THb_min)' },
          { key: 'THb_max', label: 'Sprint Max (THb_max)' },
          { key: 'THb_mean', label: 'Sprint Mean (THb_mean)' },
          { key: 'THb_end', label: 'Sprint End (THb_end)' },
          { key: 'THb_delta_min', label: 'Delta Min (THb_delta_min)' },
          { key: 'THb_delta_max', label: 'Delta Max (THb_delta_max)' },
          { key: 'THb_range', label: 'Range (THb_range)' },
          { key: 'THb_slope', label: 'Slope (THb_slope)' },
          { key: 'THb_AUC', label: 'AUC (THb_AUC)' },
          { key: 'THb_change_AUC', label: 'Change AUC (THb_change_AUC)' },
          { key: 'thb_delta', label: '相对基线最大振幅 (thb_delta)' },
          { key: 'thb_auc', label: '相对变化积分面积 (thb_auc)' },
        ]
      },
      {
        name: 'HR Parameters',
        keys: [
          { key: 'pre_bout_hr', label: '每次冲刺前HR基线 (pre_bout_hr)', isCore: true },
          { key: 'sprint_mean_hr', label: '冲刺期平均HR (sprint_mean_hr)' },
          { key: 'sprint_end_hr_5s', label: '冲刺末端HR (sprint_end_hr_5s)' },
          { key: 'hr_peak_5s', label: 'HR峰值 (hr_peak_5s)', isCore: true },
          { key: 'hr_peak_time', label: 'HR峰值出现时间 (hr_peak_time)' },
          { key: 'hr_increase_amplitude', label: 'HR上升幅度 (hr_increase_amplitude)', isCore: true },
          { key: 'hr_rise_slope', label: 'HR上升速率 (hr_rise_slope)' },
          { key: 'recovery_hr_30s', label: '恢复30s HR (recovery_hr_30s)' },
          { key: 'recovery_hr_60s', label: '恢复60s HR (recovery_hr_60s)' },
          { key: 'recovery_hr_120s', label: '恢复120s HR (recovery_hr_120s)' },
          { key: 'recovery_hr_240s', label: '恢复240s HR (recovery_hr_240s)' },
          { key: 'hrr_60s', label: 'HRR60 (hrr_60s)', isCore: true },
          { key: 'hrr_120s', label: 'HRR120 (hrr_120s)', isCore: true },
          { key: 'hrr_240s', label: 'HRR240 (hrr_240s)' },
          { key: 'hrr_fraction_60s', label: 'HR恢复百分比60s (hrr_fraction_60s)' },
          { key: 'hrr_fraction_120s', label: 'HR恢复百分比120s (hrr_fraction_120s)' },
          { key: 'hr_recovery_slope_120s', label: 'HR恢复斜率0–120s (hr_recovery_slope_120s)' },
          { key: 'final_recovery_hr_3min', label: '最终恢复 3min HR (final_recovery_hr_3min)' },
          { key: 'final_recovery_hr_5min', label: '最终恢复 5min HR (final_recovery_hr_5min)' },
          { key: 'final_recovery_hr_10min', label: '最终恢复 10min HR (final_recovery_hr_10min)', isCore: true },
          { key: 'final_hrr_600s', label: '最终恢复 HRR600 (final_hrr_600s)' }
        ]
      }
    ];

    return (
      <div className="flex flex-col gap-6 overflow-y-auto pr-2 pb-8 h-full relative" style={{ zIndex: 0 }}>
        {/* Bento Grid for Averages & Trends */}
        <div className="glass-panel-subtle border border-white/90 rounded-2xl p-5 shadow-lg shadow-slate-200/40 backdrop-blur-md">
          <h3 className="text-sm font-extrabold text-slate-900 mb-4 flex items-center gap-2">
            <Activity size={17} className="text-indigo-600" /> 四次 Wingate 总体均值与趋势指标 (Overall Averages & Trends)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">初始基线 SmO₂</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.initial_baseline_smo2)}%</p>
              </div>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">第一次 Wingate 前 10s 平均值</p>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-rose-50/70 to-red-50/40 border border-rose-200/80">
              <div>
                <p className="text-xs text-rose-800 font-extrabold flex items-center gap-1">🔴 冲刺最低 SmO₂ 均值</p>
                <p className="text-2xl font-black font-mono text-rose-600 mt-1">{formatVal(metrics.mean_smo2_nadir_5s)}%</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-rose-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">下滑趋势:</span>
                <span className={`font-mono font-bold ${metrics.smo2_nadir_trend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {metrics.smo2_nadir_trend > 0 ? '+' : ''}{formatVal(metrics.smo2_nadir_trend)}/bout
                </span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-rose-50/70 to-red-50/40 border border-rose-200/80">
              <div>
                <p className="text-xs text-rose-800 font-extrabold flex items-center gap-1">🔴 脱氧幅度平均值</p>
                <p className="text-2xl font-black font-mono text-rose-600 mt-1">{formatVal(metrics.mean_desaturation_amplitude)}%</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-rose-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">幅度趋势:</span>
                <span className={`font-mono font-bold ${metrics.desaturation_amplitude_trend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {metrics.desaturation_amplitude_trend > 0 ? '+' : ''}{formatVal(metrics.desaturation_amplitude_trend)}/bout
                </span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">脱氧斜率平均值</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_desaturation_slope)}%/s</p>
              </div>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">反映冲刺期间脱氧速度</p>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-indigo-50/70 to-blue-50/40 border border-indigo-200/80">
              <div>
                <p className="text-xs text-indigo-800 font-extrabold">60s 复氧斜率均值 (Slope Avg)</p>
                <p className="text-2xl font-black font-mono text-indigo-600 mt-1">{formatVal(metrics.mean_reoxygenation_slope_60s)}%/s</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-indigo-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">斜率趋势 | 变异(CV):</span>
                <span className="font-mono text-slate-700 font-bold">
                  {formatVal(metrics.reoxygenation_slope_60s_trend)} | {formatVal(metrics.reox_slope_60s_cv)}%
                </span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">30s / 120s 复氧斜率均值</p>
                <p className="text-lg font-black font-mono text-slate-800 mt-1">
                  {formatVal(metrics.mean_reoxygenation_slope_30s)} / {formatVal(metrics.mean_reoxygenation_slope_120s)} %/s
                </p>
              </div>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">短周期与长周期动力学对比</p>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">半恢复时间 T50 平均值</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_t50_reoxygenation)} s</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-slate-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">T50趋势:</span>
                <span className="font-mono text-slate-700 font-bold">{formatVal(metrics.t50_reoxygenation_trend)}/bout</span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">60s 恢复百分比均值</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_recovery_fraction_60s)}%</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-slate-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">恢复率趋势:</span>
                <span className="font-mono text-slate-700 font-bold">{formatVal(metrics.recovery_fraction_60s_trend)}/bout</span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">60s 复氧面积均值 (AUC)</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_reoxygenation_auc_60s)}%·s</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-slate-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">AUC趋势:</span>
                <span className="font-mono text-slate-700 font-bold">{formatVal(metrics.reoxygenation_auc_60s_trend)}/bout</span>
              </div>
            </div>

            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">恢复期最高 SmO₂ 平均值</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_peak_recovery_smo2_5s)}%</p>
              </div>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">每次恢复段最高连续5s均值的均值</p>
            </div>

            {/* Divider */}
            <div className="col-span-full border-t border-slate-200/80 my-2"></div>

            {/* Sub-header for HR Metrics */}
            <div className="col-span-full">
              <h4 className="text-xs font-black text-indigo-800 uppercase tracking-wider flex items-center gap-1.5 mt-1">
                💓 心率恢复与应激均值/趋势 (Heart Rate Averages & Trends)
              </h4>
            </div>

            {/* HR Card 1: HR peak 5s */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-rose-50/70 to-red-50/40 border border-rose-200/80">
              <div>
                <p className="text-xs text-rose-800 font-extrabold flex items-center gap-1">🔴 四次 HR 峰值均值</p>
                <p className="text-2xl font-black font-mono text-rose-600 mt-1">{formatVal(metrics.mean_hr_peak_5s)} bpm</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-rose-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">峰值趋势:</span>
                <span className={`font-mono font-bold ${metrics.hr_peak_trend >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {metrics.hr_peak_trend > 0 ? '+' : ''}{formatVal(metrics.hr_peak_trend)} bpm/bout
                </span>
              </div>
            </div>

            {/* HR Card 2: HR increase amplitude */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-rose-50/70 to-red-50/40 border border-rose-200/80">
              <div>
                <p className="text-xs text-rose-800 font-extrabold flex items-center gap-1">🔴 四次 HR 升幅均值</p>
                <p className="text-2xl font-black font-mono text-rose-600 mt-1">{formatVal(metrics.mean_hr_increase_amplitude)} bpm</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-rose-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">升幅趋势:</span>
                <span className={`font-mono font-bold ${metrics.hr_increase_trend >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {metrics.hr_increase_trend > 0 ? '+' : ''}{formatVal(metrics.hr_increase_trend)} bpm/bout
                </span>
              </div>
            </div>

            {/* HR Card 3: HRR60 */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-indigo-50/70 to-blue-50/40 border border-indigo-200/80">
              <div>
                <p className="text-xs text-indigo-800 font-extrabold flex items-center gap-1">🔴 四次 HRR60 均值</p>
                <p className="text-2xl font-black font-mono text-indigo-600 mt-1">{formatVal(metrics.mean_hrr_60s)} bpm</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-indigo-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">HRR60趋势:</span>
                <span className={`font-mono font-bold ${metrics.hrr_60s_trend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {metrics.hrr_60s_trend > 0 ? '+' : ''}{formatVal(metrics.hrr_60s_trend)} bpm/bout
                </span>
              </div>
            </div>

            {/* HR Card 4: HRR120 */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-indigo-50/70 to-blue-50/40 border border-indigo-200/80">
              <div>
                <p className="text-xs text-indigo-800 font-extrabold flex items-center gap-1">🔴 四次 HRR120 均值</p>
                <p className="text-2xl font-black font-mono text-indigo-600 mt-1">{formatVal(metrics.mean_hrr_120s)} bpm</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-indigo-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">HRR120趋势:</span>
                <span className={`font-mono font-bold ${metrics.hrr_120s_trend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {metrics.hrr_120s_trend > 0 ? '+' : ''}{formatVal(metrics.hrr_120s_trend)} bpm/bout
                </span>
              </div>
            </div>

            {/* HR Card 5: HRR240 */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">四次 HRR240 均值</p>
                <p className="text-2xl font-black font-mono text-slate-800 mt-1">{formatVal(metrics.mean_hrr_240s)} bpm</p>
              </div>
              <div className="flex justify-between items-center mt-2 border-t border-slate-200/60 pt-2 text-[10px]">
                <span className="text-slate-500 font-semibold">HR恢复斜率趋势:</span>
                <span className="font-mono text-slate-700 font-bold">
                  {metrics.hr_recovery_slope_120s_trend > 0 ? '+' : ''}{formatVal(metrics.hr_recovery_slope_120s_trend)} bpm/s²
                </span>
              </div>
            </div>

            {/* HR Card 6: HRR fraction 60s / 120s */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between border border-white/90">
              <div>
                <p className="text-xs text-slate-500 font-bold">四次 HR 恢复百分比均值</p>
                <p className="text-sm font-black font-mono text-slate-800 mt-1">
                  60s: {formatVal(metrics.mean_hrr_fraction_60s)}% / 120s: {formatVal(metrics.mean_hrr_fraction_120s)}%
                </p>
              </div>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">比HRR绝对值更标准化的指标</p>
            </div>

            {/* HR Card 7: final_recovery_hr_10min */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-rose-50/70 to-red-50/40 border border-rose-200/80">
              <div>
                <p className="text-xs text-rose-800 font-extrabold flex items-center gap-1">🔴 W4后 10 min HR</p>
                <p className="text-2xl font-black font-mono text-rose-600 mt-1">{formatVal(metrics.final_recovery_hr_10min)} bpm</p>
              </div>
              <p className="text-[10px] text-slate-500 mt-2 font-medium">对应运动后10min的HRV/乳酸等</p>
            </div>

            {/* HR Card 8: final_hrr_600s */}
            <div className="glass-card glass-card-hover p-4 rounded-2xl flex flex-col justify-between bg-gradient-to-br from-indigo-50/70 to-blue-50/40 border border-indigo-200/80">
              <div>
                <p className="text-xs text-indigo-800 font-extrabold flex items-center gap-1">最终恢复能力 HRR600</p>
                <p className="text-2xl font-black font-mono text-indigo-600 mt-1">{formatVal(metrics.final_hrr_600s)} bpm</p>
              </div>
              <p className="text-[10px] text-slate-500 mt-2 font-medium">W4_hr_peak_5s 与最终HR的差值</p>
            </div>

          </div>
        </div>

        {/* Trend Indicators Table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-slate-50 to-amber-50/30 border-b border-slate-200 px-5 py-3 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Activity size={16} className="text-amber-600" /> 趋势变化指标 (Trend Indicators)
            </h4>
            <span className="text-xs text-gray-400 font-mono">X = Sprints (1, 2, 3, 4)</span>
          </div>
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-[#fafafa]">
              <tr>
                <th scope="col" className="py-2.5 pl-5 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider w-1/3">指标名称</th>
                <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider w-1/4">变量名</th>
                <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider w-1/5">一元回归斜率</th>
                <th scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">说明</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              <tr className="hover:bg-amber-50/10 transition-colors">
                <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs font-medium text-slate-900">
                  <span className="text-red-500 mr-1">🔴</span>5s最低 SmO₂ 变化趋势
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">slope_smo2_nadir_5s</td>
                <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-bold ${metrics.slope_smo2_nadir_5s >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.slope_smo2_nadir_5s > 0 ? '+' : ''}{formatVal(metrics.slope_smo2_nadir_5s)}
                </td>
                <td className="px-3 py-2.5 text-xs text-gray-500">反映冲刺最低肌氧随冲刺次数增加的整体走势</td>
              </tr>
              <tr className="hover:bg-amber-50/10 transition-colors">
                <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs font-medium text-slate-900">
                  <span className="text-red-500 mr-1">🔴</span>脱氧幅度变化趋势
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">slope_desaturation_amplitude</td>
                <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-bold ${metrics.slope_desaturation_amplitude >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.slope_desaturation_amplitude > 0 ? '+' : ''}{formatVal(metrics.slope_desaturation_amplitude)}
                </td>
                <td className="px-3 py-2.5 text-xs text-gray-500">反映脱氧幅度（单次冲刺下降程度）的变化方向</td>
              </tr>
              <tr className="hover:bg-amber-50/10 transition-colors">
                <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs font-medium text-slate-900">
                  <span className="text-red-500 mr-1">🔴</span>60s复氧斜率变化趋势
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">slope_reoxygenation_slope_60s</td>
                <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-bold ${metrics.slope_reoxygenation_slope_60s >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.slope_reoxygenation_slope_60s > 0 ? '+' : ''}{formatVal(metrics.slope_reoxygenation_slope_60s)}
                </td>
                <td className="px-3 py-2.5 text-xs text-gray-500">反映60s快速恢复速率的衰减/提升程度（以 %/min / bout 计）</td>
              </tr>
              <tr className="hover:bg-amber-50/10 transition-colors">
                <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs font-medium text-slate-900">
                  <span className="text-red-500 mr-1">🔴</span>T50 变化趋势
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">slope_t50_reoxygenation</td>
                <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-bold ${metrics.slope_t50_reoxygenation <= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.slope_t50_reoxygenation > 0 ? '+' : ''}{formatVal(metrics.slope_t50_reoxygenation)}
                </td>
                <td className="px-3 py-2.5 text-xs text-gray-500">反应半恢复时间（T50）的变化走势（缩短为绿，延长为红）</td>
              </tr>
              <tr className="hover:bg-amber-50/10 transition-colors">
                <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs font-medium text-slate-900">
                  <span className="text-red-500 mr-1">🔴</span>60s恢复百分比变化趋势
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">slope_recovery_fraction_60s</td>
                <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-mono font-bold ${metrics.slope_recovery_fraction_60s >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {metrics.slope_recovery_fraction_60s > 0 ? '+' : ''}{formatVal(metrics.slope_recovery_fraction_60s)}
                </td>
                <td className="px-3 py-2.5 text-xs text-gray-500">反映60s恢复程度（Fraction）随冲刺次数推进的整体趋势</td>
              </tr>
            </tbody>
          </table>
        </div>

        {varGroups.map(group => (
          <div key={group.name} className="overflow-x-auto shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 bg-white overflow-hidden">
            <h3 className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900 border-l-4 border-l-blue-500">
              {group.name}
            </h3>
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-[#fafafa]">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider sm:pl-6 w-1/5">Variable</th>
                  {boutsList.map(w => (
                     <th key={w} scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-blue-600 uppercase tracking-wider">W{w} Sprint</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {group.keys.map((k, i) => {
                  const style = getRowStyle(k);
                  return (
                    <tr key={i} className={style.trClass}>
                      <td className={style.labelClass}>
                        {style.bullet}
                        {k.label}
                      </td>
                      {boutsList.map(w => (
                         <td key={w} className={style.valClass}>
                           {formatVal(metrics[`W${w}_${k.key}`])}
                         </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  };

  const renderReoxygenationFitQC = () => {
    if (!currentResult) return null;
    const { metrics, data } = currentResult;

    const is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25';
    const numBouts = is6sProtocol ? 10 : 4;
    const boutsList = Array.from({ length: numBouts }, (_, i) => i + 1);
    const safeQcSprint = Math.min(qcSprint, numBouts);

    // Get the absolute nadir time for the selected sprint
    const nadirTime = metrics[`W${safeQcSprint}_smo2_nadir_time_abs`];
    if (nadirTime === undefined || nadirTime === null || isNaN(nadirTime)) {
      return (
        <div className="bg-white p-6 rounded-lg border border-gray-200 mt-6 shadow-sm">
          <p className="text-gray-500 text-center">无法加载 W{qcSprint} 的 Nadir 时间，数据不完整。</p>
        </div>
      );
    }

    // Filter points from nadir to +120s
    const points = data.filter(d => d.time >= nadirTime && d.time <= nadirTime + 120);
    if (points.length === 0) {
      return (
        <div className="bg-white p-6 rounded-lg border border-gray-200 mt-6 shadow-sm">
          <p className="text-gray-500 text-center">W{qcSprint} 在 Nadir 后的时间区间 [0, 120s] 内没有有效数据点。</p>
        </div>
      );
    }

    // Prepare points with relative time x and SmO2_smooth y
    const curvePoints = points
      .map(d => ({
        x: d.time - nadirTime,
        y: d.SmO2_smooth !== undefined ? d.SmO2_smooth : d.SmO2_raw
      }))
      .filter(p => p.y !== undefined && p.y !== null && !isNaN(p.y));

    // Simple helper to compute linear fit: y = intercept + slope * x
    const getLinearFit = (fitPoints: { x: number; y: number }[]) => {
      if (fitPoints.length < 2) return null;
      const n = fitPoints.length;
      let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
      for (const p of fitPoints) {
        sumX += p.x;
        sumY += p.y;
        sumXY += p.x * p.y;
        sumXX += p.x * p.x;
      }
      const denominator = (n * sumXX - sumX * sumX);
      if (denominator === 0) return null;
      const slope = (n * sumXY - sumX * sumY) / denominator;
      const intercept = (sumY - slope * sumX) / n;
      return { slope, intercept };
    };

    // Calculate fits
    const fit30Points = curvePoints.filter(p => p.x <= 30);
    const fit60Points = curvePoints.filter(p => p.x <= 60);
    const fit120Points = curvePoints.filter(p => p.x <= 120);

    const fit30 = getLinearFit(fit30Points);
    const fit60 = getLinearFit(fit60Points);
    const fit120 = getLinearFit(fit120Points);

    // Prepare data for plotting
    const plotData: any[] = [
      // 1. Actual SmO2 smooth curve
      {
        x: curvePoints.map(p => p.x),
        y: curvePoints.map(p => p.y),
        type: 'scatter',
        mode: 'lines',
        name: `Actual SmO₂ (W${qcSprint})`,
        line: { color: '#0f172a', width: 3 }
      }
    ];

    // 2. 0-30s fit line
    if (fit30) {
      plotData.push({
        x: [0, 30],
        y: [fit30.intercept, fit30.intercept + fit30.slope * 30],
        type: 'scatter',
        mode: 'lines',
        name: `0-30 s Fit (Slope: ${(fit30.slope * 60).toFixed(2)} %/min)`,
        line: { color: '#f59e0b', width: 2, dash: 'dash' }
      });
    }

    // 3. 0-60s fit line
    if (fit60) {
      plotData.push({
        x: [0, 60],
        y: [fit60.intercept, fit60.intercept + fit60.slope * 60],
        type: 'scatter',
        mode: 'lines',
        name: `0-60 s Fit (Slope: ${(fit60.slope * 60).toFixed(2)} %/min)`,
        line: { color: '#ef4444', width: 2, dash: 'dash' }
      });
    }

    // 4. 0-120s fit line
    if (fit120) {
      plotData.push({
        x: [0, 120],
        y: [fit120.intercept, fit120.intercept + fit120.slope * 120],
        type: 'scatter',
        mode: 'lines',
        name: `0-120 s Fit (Slope: ${(fit120.slope * 60).toFixed(2)} %/min)`,
        line: { color: '#3b82f6', width: 2, dash: 'dash' }
      });
    }

    // Get slope metrics from the result to display
    const m30 = metrics[`W${safeQcSprint}_reoxygenation_slope_30s`] ?? (fit30 ? fit30.slope * 60 : NaN);
    const m60 = metrics[`W${safeQcSprint}_reoxygenation_slope_60s`] ?? (fit60 ? fit60.slope * 60 : NaN);
    const m120 = metrics[`W${safeQcSprint}_reoxygenation_slope_120s`] ?? (fit120 ? fit120.slope * 60 : NaN);
    const r2_60 = metrics[`W${safeQcSprint}_reoxygenation_slope_60s_r2`] ?? NaN;

    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mt-6 flex flex-col">
        <div className="bg-slate-50 border-b border-slate-200 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Activity size={16} className="text-indigo-600" /> W{safeQcSprint} Reoxygenation Fit QC (复氧斜率拟合质控图)
            </h4>
            <p className="text-xs text-gray-500 mt-1">
              展示最低点后 0-120 s 的实际 SmO₂ 变化趋势，对比 30 s、60 s 和 120 s 的线性拟合直线（斜率以 %/min 表示）
            </p>
          </div>
          <div className="flex gap-1.5 self-start sm:self-auto flex-wrap">
            {boutsList.map(w => (
              <button
                key={w}
                onClick={() => setQcSprint(w)}
                className={`px-3 py-1 text-xs font-semibold rounded-md border transition-colors ${
                  safeQcSprint === w
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                W{w}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 flex flex-col lg:flex-row gap-6">
          <div className="flex-1 min-h-[350px] bg-slate-50/50 rounded-lg p-2 border border-slate-100 relative">
            <Plot
              data={plotData}
              layout={{
                autosize: true,
                margin: { l: 50, r: 25, t: 25, b: 45 },
                hovermode: 'x unified',
                xaxis: { 
                  title: { text: 'Relative Time from Nadir (s)', font: { size: 11, color: '#64748b' } }, 
                  showgrid: true, 
                  gridcolor: '#e2e8f0',
                  range: [0, 120]
                },
                yaxis: { 
                  title: { text: 'SmO₂ (%)', font: { size: 11, color: '#64748b' } }, 
                  showgrid: true, 
                  gridcolor: '#e2e8f0' 
                },
                legend: { orientation: 'h', y: -0.18, x: 0.5, xanchor: 'center', font: { size: 10 } },
                plot_bgcolor: 'rgba(0,0,0,0)',
                paper_bgcolor: 'rgba(0,0,0,0)'
              }}
              useResizeHandler
              style={{ width: '100%', height: '100%' }}
            />
          </div>

          <div className="w-full lg:w-80 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-slate-100 pt-5 lg:pt-0 lg:pl-5">
            <div className="space-y-4">
              <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider">拟合斜率对比统计 (%/min)</h5>
              <div className="space-y-2.5">
                <div className="flex justify-between items-center bg-amber-50/40 p-2.5 rounded-lg border border-amber-100">
                  <span className="text-xs font-semibold text-amber-800">30 s 复氧斜率:</span>
                  <span className="text-xs font-mono font-bold text-amber-700">{typeof m30 === 'number' && !isNaN(m30) ? `${m30.toFixed(2)}` : 'NA'}</span>
                </div>
                <div className="flex justify-between items-center bg-red-50/40 p-2.5 rounded-lg border border-red-100">
                  <div>
                    <span className="text-xs font-semibold text-red-800">60 s 复氧斜率:</span>
                    <span className="block text-[10px] text-red-500">拟合度 R²: {typeof r2_60 === 'number' && !isNaN(r2_60) ? r2_60.toFixed(4) : 'NA'}</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-red-700">{typeof m60 === 'number' && !isNaN(m60) ? `${m60.toFixed(2)}` : 'NA'}</span>
                </div>
                <div className="flex justify-between items-center bg-blue-50/40 p-2.5 rounded-lg border border-blue-100">
                  <span className="text-xs font-semibold text-blue-800">120 s 复氧斜率:</span>
                  <span className="text-xs font-mono font-bold text-blue-700">{typeof m120 === 'number' && !isNaN(m120) ? `${m120.toFixed(2)}` : 'NA'}</span>
                </div>
              </div>
            </div>

            <div className="mt-4 bg-slate-50 p-3 rounded-lg border border-slate-100">
              <h6 className="text-[11px] font-bold text-slate-600 mb-1">💡 质控分析提示：</h6>
              <p className="text-[10px] leading-relaxed text-gray-500">
                如果 30 s 复氧斜率<b>小于</b> 60 s 复氧斜率，通常表明在最低点（Nadir）刚结束后的前 30 秒内，组织仍处于轻微延迟复氧状态（拐点较缓），而到了 30-60 秒期间肌肉血流出现爆发性反弹，从而使 60 秒的整体斜率更陡。
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-indigo-100/70 via-slate-50 to-purple-100/50 flex flex-col font-sans relative overflow-x-hidden selection:bg-indigo-500 selection:text-white">
      {/* Background Ambient Glowing Orbs */}
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-indigo-400/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 -right-32 w-96 h-96 bg-purple-400/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 left-1/3 w-96 h-96 bg-rose-300/20 rounded-full blur-3xl pointer-events-none" />

      {/* Glass Header */}
      <header className="glass-header sticky top-0 z-30 px-6 py-3.5 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="bg-gradient-to-br from-indigo-600 via-indigo-700 to-purple-700 text-white p-2.5 rounded-2xl font-black text-xs uppercase tracking-wider shadow-md shadow-indigo-500/25 flex items-center justify-center">
            TR
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-slate-900 via-indigo-950 to-purple-900">
                Train.Red NIRS Analysis
              </h1>
              <span className={`border text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-2xs ${
                settings.protocol === 'sprint_5_25' 
                  ? 'bg-purple-50/90 text-purple-700 border-purple-200' 
                  : 'bg-indigo-50/90 text-indigo-700 border-indigo-200'
              }`}>
                {settings.protocol === 'sprint_5_25' ? '🚀 5s / 25s 冲刺方案' : '⚡ Wingate 30s 方案'}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium">Physiological Muscle Oxygen & Recovery Analytics</p>
          </div>
        </div>

        {/* Top Protocol Switcher Pill */}
        <div className="hidden md:flex items-center gap-1.5 bg-slate-100/80 backdrop-blur-md p-1 rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider px-2 flex items-center gap-1">
            <Compass size={12} className="text-indigo-600" /> 实验方案:
          </span>
          {PROTOCOL_PRESETS.map(opt => {
            const isSelected = (settings.protocol || 'wingate_30_240') === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => handleProtocolChange(opt.id)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-extrabold transition-all duration-200 ${
                  isSelected
                    ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-indigo-500/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <span>{opt.icon}</span>
                <span>{opt.shortName}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <button 
            disabled={files.length === 0} 
            onClick={exportExcel}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-xl shadow-md shadow-indigo-500/20 hover:shadow-lg hover:shadow-indigo-500/30 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-xs tracking-wide"
          >
            <Download size={15} /> 导出 Excel 报告
          </button>
        </div>
      </header>

      <div className="flex-1 max-w-[1700px] w-full mx-auto p-4 sm:p-6 flex flex-col lg:flex-row gap-6 h-[calc(100vh-73px)] overflow-hidden relative z-10">
        {/* Sidebar */}
        <aside className="w-full lg:w-80 flex flex-col gap-5 h-full flex-shrink-0">
          <div className="glass-panel rounded-2xl shadow-xl shadow-slate-200/50 border border-white/80 flex flex-col flex-1 overflow-hidden">
            <div className="p-3.5 border-b border-slate-200/60 bg-gradient-to-br from-indigo-50/50 to-purple-50/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-900 flex items-center gap-1">
                  <Compass size={13} className="text-indigo-600" /> 分析方案 (Protocol)
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-mono shadow-2xs">
                  {PROTOCOL_PRESETS.find(p => p.id === settings.protocol)?.shortName || '自定义'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PROTOCOL_PRESETS.map(opt => {
                  const isSelected = (settings.protocol || 'wingate_30_240') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => handleProtocolChange(opt.id)}
                      className={`p-2 rounded-xl text-left border transition-all duration-200 ${
                        isSelected
                          ? 'bg-white border-indigo-500 text-indigo-950 shadow-xs ring-2 ring-indigo-500/20 font-bold'
                          : 'bg-white/40 border-slate-200/60 text-slate-600 hover:bg-white/80 font-medium'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-xs">
                        <span>{opt.icon}</span>
                        <span className="truncate">{opt.shortName}</span>
                      </div>
                      <p className="text-[9px] text-slate-400 mt-0.5 font-mono">{opt.sprint}s / {opt.recovery}s</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-[14px] border-b border-slate-200/60 bg-white/40 backdrop-blur-md flex justify-between items-center">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-indigo-600" />
                <h2 className="font-bold text-slate-800 text-sm">导入数据文件</h2>
              </div>
              <span className="bg-indigo-100/80 text-indigo-700 font-bold text-xs px-2.5 py-0.5 rounded-full shadow-2xs">
                {files.length} 个
              </span>
            </div>

            <div className="p-3.5 flex-1 overflow-y-auto space-y-2.5">
              {files.map((file, i) => (
                <div 
                  key={i} 
                  onClick={() => setActiveFile(file.name)}
                  className={`p-3 rounded-xl border cursor-pointer transition-all duration-200 ${
                    activeFile === file.name 
                      ? 'border-indigo-400/90 bg-indigo-50/80 ring-2 ring-indigo-500/20 shadow-md shadow-indigo-500/10' 
                      : 'border-white/80 bg-white/50 hover:bg-white/90 hover:border-indigo-200 shadow-xs'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <FileText size={16} className={activeFile === file.name ? "text-indigo-600 mt-0.5" : "text-slate-400 mt-0.5"} />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-800 break-all line-clamp-1" title={file.name}>{file.name}</p>
                      {file.result?.metrics?.Total_duration && (
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          {Math.round(file.result.metrics.Total_duration)}s • {file.result.metrics.N_samples} pts
                        </p>
                      )}
                      <div className="flex items-center gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">组别:</span>
                        <select
                          value={file.condition || 'CON'}
                          onChange={(e) => {
                            const newCond = e.target.value;
                            setFiles(prev => prev.map((f, idx) => idx === i ? { ...f, condition: newCond } : f));
                          }}
                          className="text-[11px] font-bold bg-white/80 border border-slate-200 rounded-lg px-2 py-0.5 text-slate-700 hover:border-indigo-300 cursor-pointer focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-2xs outline-none"
                        >
                          <option value="CON">CON (对照组)</option>
                          <option value="HBO">HBO (高压氧组)</option>
                          <option value="Other">Other (其他)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              {files.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-10 font-medium">
                  暂无数据，请在下方拖拽上传 CSV 文件
                </div>
              )}
            </div>

            <div className="p-3.5 border-t border-slate-200/60 bg-white/30 backdrop-blur-md">
              <UploadDropzone onFilesAdded={handleFilesAdded} />
            </div>
          </div>
          
          <div className="glass-panel rounded-2xl shadow-lg shadow-slate-200/40 border border-white/80 p-4">
            <div className="flex items-center gap-2 mb-3 text-slate-800 font-bold text-xs uppercase tracking-wider">
              <Settings size={15} className="text-indigo-600" />
              <h3>实验方案与数据参数 (Protocol & Data Settings)</h3>
            </div>
            
            <div className="space-y-3.5">
              {/* Active Protocol Pill */}
              <div className="flex items-center justify-between bg-white/80 p-2.5 rounded-xl border border-slate-200/60 shadow-2xs">
                <span className="text-[11px] font-extrabold text-slate-500">当前方案:</span>
                <span className="text-xs font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/60">
                  {PROTOCOL_PRESETS.find(p => p.id === settings.protocol)?.shortName || '自定义方案'}
                </span>
              </div>

              {/* Sprint & Recovery Sliders in Sidebar */}
              <div className="bg-slate-50/70 p-2.5 rounded-xl border border-slate-200/60 space-y-2.5">
                <div>
                  <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 mb-1">
                    <span>⚡ 冲刺时间:</span>
                    <span className="font-mono font-black text-rose-600">
                      {settings.sprint_duration ?? (is6sProtocol ? 6 : 30)} 秒
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={120}
                    value={settings.sprint_duration ?? (is6sProtocol ? 6 : 30)}
                    onChange={(e) => updateSettings({ sprint_duration: parseInt(e.target.value) })}
                    className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-rose-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 mb-1">
                    <span>🌿 恢复时间:</span>
                    <span className="font-mono font-black text-indigo-600">
                      {settings.recovery_duration ?? (is6sProtocol ? 25 : 240)} 秒
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={600}
                    step={5}
                    value={settings.recovery_duration ?? (is6sProtocol ? 25 : 240)}
                    onChange={(e) => updateSettings({ recovery_duration: parseInt(e.target.value) })}
                    className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 mb-1">
                    <span>✂️ 截取时长:</span>
                    <span className="font-mono font-black text-amber-700">
                      {settings.max_data_duration ? `${settings.max_data_duration}s` : '全部'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateSettings({ max_data_duration: settings.max_data_duration ? null : 600 })}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded transition-all ${
                        settings.max_data_duration
                          ? 'bg-amber-600 text-white'
                          : 'bg-white border border-slate-300 text-slate-600'
                      }`}
                    >
                      {settings.max_data_duration ? '已截取' : '未截取'}
                    </button>
                    {settings.max_data_duration && (
                      <input
                        type="range"
                        min={30}
                        max={3600}
                        step={30}
                        value={settings.max_data_duration}
                        onChange={(e) => updateSettings({ max_data_duration: parseInt(e.target.value) })}
                        className="flex-1 h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-amber-600"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Baseline Window */}
              <div>
                <label className="text-xs text-slate-600 font-medium block mb-1">冲刺前基线窗口 (Baseline Window W2+)</label>
                <div className="flex items-center gap-2">
                  <input 
                    type="number" 
                    value={settings.baseline_window} 
                    onChange={e => updateSettings({ baseline_window: parseFloat(e.target.value) || 10 })}
                    className="flex-1 bg-white/80 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all shadow-2xs"
                  />
                  <span className="text-xs font-bold text-slate-500">秒</span>
                </div>
              </div>
            </div>
            {files.length > 0 && <p className="text-[10px] font-semibold text-emerald-600 mt-2">✓ 调节参数将实时同步更新所有图表与指标</p>}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 glass-panel rounded-2xl shadow-xl shadow-slate-200/50 border border-white/90 flex flex-col overflow-hidden min-w-0">
          {!currentResult ? (
            <div className="flex-1 p-5 sm:p-8 overflow-y-auto max-w-5xl mx-auto w-full space-y-6">
              {/* Header Title Banner */}
              <div className="text-center space-y-1.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-100/80 text-indigo-700 text-xs font-black shadow-2xs mb-1">
                  <Activity size={14} /> Train.Red 肌氧动力学智能分析系统
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  选择实验方案、调节参数并导入数据
                </h2>
                <p className="text-xs text-slate-500 max-w-2xl mx-auto leading-relaxed">
                  系统支持 Wingate 经典方案、重复冲刺 6s/25s 与 5s/25s 方案，以及任意自定义冲刺时长、恢复时长与数据截取区间。
                </p>
              </div>

              {/* Protocol Config Panel with Sliders & Header Row Notice */}
              <ProtocolConfigPanel
                settings={settings}
                onUpdateSettings={updateSettings}
                onProtocolChange={handleProtocolChange}
              />

              {/* Upload Dropzone Container */}
              <div className="bg-white/90 backdrop-blur-md border-2 border-indigo-100 rounded-2xl p-6 shadow-md shadow-indigo-500/5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <FileText size={15} className="text-indigo-600" />
                    拖拽或点击导入 Train.Red 原始数据文件 (.csv)
                  </p>
                  <span className="text-[11px] text-slate-400 font-medium">支持批量多文件导入</span>
                </div>
                <UploadDropzone onFilesAdded={handleFilesAdded} />
              </div>
            </div>
          ) : (
            <>
              {/* Tab Navigation */}
              <div className="border-b border-slate-200/60 bg-white/40 backdrop-blur-md px-2 flex gap-1 overflow-x-auto">
                {tabs.map(tab => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex items-center gap-2 px-5 py-3.5 text-xs font-bold border-b-2 transition-all whitespace-nowrap rounded-t-xl ${
                        isActive
                          ? 'border-indigo-600 text-indigo-600 bg-white/90 shadow-2xs'
                          : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/40'
                      }`}
                    >
                      <Icon size={15} className={isActive ? "text-indigo-600" : "text-slate-400"} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="flex-1 p-5 overflow-hidden flex flex-col bg-white/40 backdrop-blur-xs">
                {activeTab === 'TREND' && (
                  <div className="flex-1 glass-card rounded-2xl overflow-hidden border border-white/90 shadow-md h-full w-full relative p-2">
                    {renderTrendPlot()}
                  </div>
                )}
                
                {activeTab === 'ZOOM' && (
                  <div className="flex flex-col h-full gap-4">
                    <div className="flex items-center gap-3 glass-panel-subtle p-2.5 rounded-xl border border-white/80">
                      <label className="text-xs font-bold text-slate-700">选择冲刺轮次:</label>
                      <div className="flex bg-slate-200/60 p-1 rounded-xl gap-1 flex-wrap">
                        {boutsList.map(w => (
                          <button
                            key={w}
                            onClick={() => setZoomSprint(w)}
                            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                              Math.min(zoomSprint, numBouts) === w ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Sprint {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex-1 glass-card rounded-2xl overflow-hidden border border-white/90 shadow-md w-full relative p-2">
                      {renderZoomPlot()}
                    </div>
                  </div>
                )}

                {activeTab === 'COMPARE' && (
                  <div className="flex flex-col h-full gap-4">
                    <div className="flex items-center gap-3 glass-panel-subtle p-2.5 rounded-xl border border-white/80">
                      <label className="text-xs font-bold text-slate-700">选择对比指标:</label>
                      <select 
                        value={compareVar} 
                        onChange={(e) => setCompareVar(e.target.value as any)}
                        className="bg-white/90 border border-slate-200 text-slate-800 text-xs font-bold rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 p-2 shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="SmO2_raw">肌肉氧饱和度 (SmO2)</option>
                        <option value="HHb_raw">脱氧血红蛋白 (HHb)</option>
                        <option value="THb_raw">总血红蛋白 (THb)</option>
                        <option value="HR">心率 (Heart Rate)</option>
                      </select>
                    </div>
                    <div className="flex-1 glass-card rounded-2xl overflow-hidden border border-white/90 shadow-md w-full relative p-2">
                      {renderComparePlot()}
                    </div>
                  </div>
                )}

                {activeTab === 'MULTI_COMPARE' && (
                  <div className="flex flex-col h-full gap-4">
                    <div className="flex flex-wrap items-center gap-4 justify-between glass-panel-subtle p-3 rounded-2xl border border-white/80">
                      <div className="flex flex-wrap items-center gap-4">
                         {multiCompareMode === 'plot' && (
                           <div className="flex items-center gap-2">
                            <label className="text-xs font-bold text-slate-700">对比指标:</label>
                            <select 
                              value={multiCompareVar} 
                              onChange={(e) => setMultiCompareVar(e.target.value as any)}
                              className="bg-white/90 border border-slate-200 text-slate-800 text-xs font-bold rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 p-2 shadow-2xs outline-none cursor-pointer"
                            >
                              <option value="SmO2_raw">肌肉氧饱和度 (SmO2)</option>
                              <option value="HHb_raw">脱氧血红蛋白 (HHb)</option>
                              <option value="THb_raw">总血红蛋白 (THb)</option>
                              <option value="HR">心率 (Heart Rate)</option>
                            </select>
                          </div>
                         )}

                        <div className="flex items-center gap-2">
                          <label className="text-xs font-bold text-slate-700">冲刺轮次:</label>
                          <div className="flex bg-slate-200/60 p-1 rounded-xl gap-1 flex-wrap">
                            {boutsList.map(w => (
                              <button
                                key={w}
                                onClick={() => setMultiCompareSprint(w)}
                                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                                  Math.min(multiCompareSprint, numBouts) === w ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Sprint {w}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Mode Toggle */}
                      <div className="flex bg-slate-200/60 p-1 rounded-xl gap-1">
                        <button
                          onClick={() => setMultiCompareMode('plot')}
                          className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                            multiCompareMode === 'plot' ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          曲线图
                        </button>
                        <button
                          onClick={() => setMultiCompareMode('metrics')}
                          className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                            multiCompareMode === 'metrics' ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          数据表
                        </button>
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2 flex-wrap px-1">
                       <span className="text-xs font-bold text-slate-600">包含受试者:</span>
                       {files.map(f => (
                         <label key={f.name} className="flex items-center gap-1.5 bg-white/70 backdrop-blur-md border border-white/90 px-3 py-1 rounded-xl cursor-pointer hover:bg-white shadow-2xs">
                           <input type="checkbox" checked={multiCompareFiles.includes(f.name)} onChange={(e) => {
                             if (e.target.checked) setMultiCompareFiles(p => [...p, f.name]);
                             else setMultiCompareFiles(p => p.filter(n => n !== f.name));
                           }} className="rounded text-indigo-600 focus:ring-indigo-500" />
                           <span className="text-xs font-bold text-slate-700 max-w-[150px] truncate" title={f.name}>{f.name}</span>
                         </label>
                       ))}
                    </div>

                    <div className="flex-1 overflow-hidden w-full relative">
                      {multiCompareMode === 'plot' ? (
                        <div className="h-full w-full glass-card rounded-2xl overflow-hidden border border-white/90 shadow-md p-2">
                          {renderMultiComparePlot()}
                        </div>
                      ) : (
                        <div className="h-full w-full">
                          {renderMultiCompareMetrics()}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'GROUP_COMPARE' && (
                  <div className="flex-1 w-full h-full relative">
                    {renderGroupCompare()}
                  </div>
                )}

                {activeTab === 'METRICS' && (
                  <div className="flex-1 w-full h-full relative">
                    {renderComprehensiveMetrics()}
                  </div>
                )}

                {activeTab === 'QC' && (
                  <div className="flex flex-col gap-6 w-full">
                    <div className="overflow-x-auto shadow-md rounded-2xl border border-white/90 glass-card">
                      <table className="min-w-full divide-y divide-slate-200/70">
                        <thead className="bg-slate-100/80 backdrop-blur-md">
                          <tr>
                            <th scope="col" className="py-3.5 pl-4 pr-3 text-left text-xs font-bold text-slate-800 uppercase tracking-wider sm:pl-6">分段名称 (Segment)</th>
                            <th scope="col" className="px-3 py-3.5 text-left text-xs font-bold text-slate-800 uppercase tracking-wider">时长 (Duration s)</th>
                            <th scope="col" className="px-3 py-3.5 text-left text-xs font-bold text-slate-800 uppercase tracking-wider">质控状态 (Status)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60 bg-white/60">
                          {currentResult.qc.map((q, i) => (
                            <tr key={i} className="hover:bg-indigo-50/30 transition-colors">
                              <td className="whitespace-nowrap py-3.5 pl-4 pr-3 text-xs font-bold text-slate-900 sm:pl-6">{q.Segment_name}</td>
                              <td className="whitespace-nowrap px-3 py-3.5 text-xs font-mono font-semibold text-slate-600">{q.Segment_duration.toFixed(1)}s</td>
                              <td className="whitespace-nowrap px-3 py-3.5 text-xs">
                                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold shadow-2xs ${
                                  q.Segment_QC_flag === 'OK' 
                                    ? 'bg-emerald-100/80 text-emerald-800 border border-emerald-300/80' 
                                    : 'bg-rose-100/80 text-rose-800 border border-rose-300/80'
                                }`}>
                                  {q.Segment_QC_flag}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {renderReoxygenationFitQC()}
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
