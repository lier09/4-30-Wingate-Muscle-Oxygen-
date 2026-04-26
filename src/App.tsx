import React, { useState, useMemo } from "react";
import { UploadDropzone } from "./components/UploadDropzone";
import { MetricCard } from "./components/MetricCard";
import { processTrainRedFile, ProcessedResult, AppSettings, DataRow } from "./lib/parser";
import Plot from 'react-plotly.js';
import * as XLSX from "xlsx";
import { FileText, Download, Activity, CheckCircle, BarChart3, Settings } from "lucide-react";

export default function App() {
  const [settings, setSettings] = useState<AppSettings>({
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

  const [files, setFiles] = useState<{name: string, content: string, result?: ProcessedResult}[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("TREND");
  const [zoomSprint, setZoomSprint] = useState(1);
  const [compareVar, setCompareVar] = useState<"SmO2_raw"|"HHb_raw"|"THb_raw"|"HR">("SmO2_raw");

  const [processing, setProcessing] = useState(false);

  const handleFilesAdded = async (newFiles: File[]) => {
    setProcessing(true);
    try {
      const readers = newFiles.map(file => {
        return new Promise<{name: string, content: string}>((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve({ name: file.name, content: e.target?.result as string });
          reader.readAsText(file);
        });
      });
      const readFiles = await Promise.all(readers);
      
      const processed = readFiles.map(f => ({
        ...f,
        result: processTrainRedFile(f.content, f.name, settings)
      }));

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
    
    const metricsData = files.map(f => f.result?.metrics).filter(Boolean);
    const wsMetrics = XLSX.utils.json_to_sheet(metricsData);
    XLSX.utils.book_append_sheet(wb, wsMetrics, "Metrics");

    const qcData = files.flatMap(f => f.result?.qc || []);
    const wsQc = XLSX.utils.json_to_sheet(qcData);
    XLSX.utils.book_append_sheet(wb, wsQc, "QC");

    const logData = files.map(f => f.result?.log).filter(Boolean);
    const wsLog = XLSX.utils.json_to_sheet(logData);
    XLSX.utils.book_append_sheet(wb, wsLog, "Logs");

    XLSX.writeFile(wb, "TrainRed_Wingate_Analysis_Output.xlsx");
  };

  const tabs = [
    { id: 'TREND', label: 'Dynamic Trend', icon: Activity },
    { id: 'ZOOM', label: 'Wingate Zoom', icon: BarChart3 },
    { id: 'COMPARE', label: 'Sprint Compare', icon: BarChart3 },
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
    
    const sprintName = `W${zoomSprint}_sprint`;
    const recName = `W${zoomSprint}_recovery`;
    const sprintData = segments[sprintName] || [];
    
    if (sprintData.length === 0) return <div className="p-8 text-gray-500">Sprint data not found</div>;

    const tStart = sprintData[0].time;
    const plotData = data.filter(d => d.time >= tStart - 10 && d.time <= tStart + 120);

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
    
    const plotData: any[] = [];
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444'];
    
    for(let i=1; i<=4; i++) {
        const sprintData = segments[`W${i}_sprint`];
        if (!sprintData || sprintData.length === 0) continue;
        const tStart = sprintData[0].time;
        
        const subset = data.filter(d => d.time >= tStart - 10 && d.time <= tStart + 120);
        
        plotData.push({
            x: subset.map(d => d.time - tStart), // relative time
            y: subset.map(d => d[compareVar]),
            type: 'scatter',
            mode: 'lines',
            name: `W${i} Sprint`,
            line: { color: colors[i-1] }
        });
    }

    return (
      <Plot
        data={plotData}
        layout={{
          autosize: true,
          margin: { l: 50, r: 50, t: 30, b: 40 },
          hovermode: 'x unified',
          xaxis: { title: { text: 'Relative Time (s)' }, range: [-10, 120] },
          yaxis: { title: { text: compareVar } }
        }}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
      />
    );
  };

  const renderComprehensiveMetrics = () => {
    if (!currentResult) return null;
    const { metrics } = currentResult;

    const formatVal = (val: any) => {
      if (val === undefined || val === null || isNaN(val)) return '-';
      return typeof val === 'number' ? val.toFixed(2) : val;
    };

    const varGroups = [
      {
        name: 'SmO₂ Parameters',
        keys: [
          { key: 'SmO2_baseline', label: 'Baseline' },
          { key: 'SmO2_min', label: 'Sprint Min' },
          { key: 'SmO2_mean', label: 'Sprint Mean' },
          { key: 'SmO2_end', label: 'Sprint End' },
          { key: 'SmO2_delta', label: 'Sprint Delta' },
          { key: 'SmO2_slope', label: 'Sprint Slope' },
          { key: 'SmO2_AUC', label: 'Sprint AUC' },
          { key: 'SmO2_deficit_AUC', label: 'Deficit AUC' },
          { key: 'SmO2_rec30', label: 'Recovery 30s' },
          { key: 'SmO2_rec60', label: 'Recovery 1m' },
          { key: 'SmO2_rec120', label: 'Recovery 2m' },
          { key: 'SmO2_rec180', label: 'Recovery 3m' },
          { key: 'SmO2_rec300', label: 'Recovery 5m' },
          { key: 'SmO2_rec600', label: 'Recovery 10m' },
          { key: 'SmO2_pre_next', label: 'Pre-Next Sprint' },
          { key: 'SmO2_reoxy_slope', label: 'Reoxy Slope' },
          { key: 'SmO2_recovery_percent', label: 'Recovery %' },
        ]
      },
      {
        name: 'HHb Parameters',
        keys: [
          { key: 'HHb_baseline', label: 'Baseline' },
          { key: 'HHb_peak', label: 'Sprint Peak' },
          { key: 'HHb_mean', label: 'Sprint Mean' },
          { key: 'HHb_end', label: 'Sprint End' },
          { key: 'HHb_delta', label: 'Sprint Delta' },
          { key: 'HHb_slope', label: 'Sprint Slope' },
          { key: 'HHb_AUC', label: 'Sprint AUC' },
          { key: 'HHb_excess_AUC', label: 'Excess AUC' },
          { key: 'HHb_rec30', label: 'Recovery 30s' },
          { key: 'HHb_rec60', label: 'Recovery 1m' },
          { key: 'HHb_rec120', label: 'Recovery 2m' },
          { key: 'HHb_rec180', label: 'Recovery 3m' },
          { key: 'HHb_rec300', label: 'Recovery 5m' },
          { key: 'HHb_rec600', label: 'Recovery 10m' },
          { key: 'HHb_pre_next', label: 'Pre-Next Sprint' },
          { key: 'HHb_recovery_slope', label: 'Recovery Slope' },
          { key: 'HHb_recovery_percent', label: 'Recovery %' },
        ]
      },
      {
        name: 'THb Parameters',
        keys: [
          { key: 'THb_baseline', label: 'Baseline' },
          { key: 'THb_min', label: 'Sprint Min' },
          { key: 'THb_max', label: 'Sprint Max' },
          { key: 'THb_mean', label: 'Sprint Mean' },
          { key: 'THb_end', label: 'Sprint End' },
          { key: 'THb_delta_min', label: 'Sprint Delta Min' },
          { key: 'THb_delta_max', label: 'Sprint Delta Max' },
          { key: 'THb_range', label: 'Sprint Range' },
          { key: 'THb_slope', label: 'Sprint Slope' },
          { key: 'THb_AUC', label: 'Sprint AUC' },
          { key: 'THb_change_AUC', label: 'Change AUC' },
          { key: 'THb_rec30', label: 'Recovery 30s' },
          { key: 'THb_rec60', label: 'Recovery 1m' },
          { key: 'THb_rec120', label: 'Recovery 2m' },
          { key: 'THb_rec180', label: 'Recovery 3m' },
          { key: 'THb_rec300', label: 'Recovery 5m' },
          { key: 'THb_rec600', label: 'Recovery 10m' },
          { key: 'THb_pre_next', label: 'Pre-Next Sprint' },
          { key: 'THb_recovery_peak', label: 'Recovery Peak' },
          { key: 'THb_recovery_slope', label: 'Recovery Slope' },
        ]
      },
      {
        name: 'HR Parameters',
        keys: [
          { key: 'HR_baseline', label: 'Baseline' },
          { key: 'HR_peak', label: 'Sprint Peak' },
          { key: 'HR_pre_next', label: 'Pre-Next Sprint' },
          { key: 'HR_rec60', label: 'Recovery 1m' },
          { key: 'HR_rec180', label: 'Recovery 3m' },
          { key: 'HR_rec300', label: 'Recovery 5m' },
          { key: 'HR_rec600', label: 'Recovery 10m' },
        ]
      }
    ];

    return (
      <div className="flex flex-col gap-6 overflow-y-auto pr-2 pb-8 h-full relative" style={{ zIndex: 0 }}>
        {varGroups.map(group => (
          <div key={group.name} className="overflow-x-auto shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 bg-white overflow-hidden">
            <h3 className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900 border-l-4 border-l-blue-500">
              {group.name}
            </h3>
            <table className="min-w-full divide-y divide-gray-300">
              <thead className="bg-[#fafafa]">
                <tr>
                  <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider sm:pl-6 w-1/5">Variable</th>
                  {[1,2,3,4].map(w => (
                     <th key={w} scope="col" className="px-3 py-2.5 text-left text-xs font-semibold text-blue-600 uppercase tracking-wider">W{w} Sprint</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {group.keys.map((k, i) => (
                  <tr key={i} className="hover:bg-blue-50/30 transition-colors">
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-medium text-gray-900 sm:pl-6 bg-gray-50/30">{k.label}</td>
                    {[1,2,3,4].map(w => (
                       <td key={w} className="whitespace-nowrap px-3 py-2.5 text-xs text-gray-700 font-mono">
                         {formatVal(metrics[`W${w}_${k.key}`])}
                       </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between shadow-sm z-10 sticky top-0">
        <div className="flex items-center gap-3">
          <div className="bg-red-500 text-white p-2 rounded-lg font-bold text-xs uppercase tracking-widest shadow-sm">
            TR
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">Train.Red Analysis</h1>
            <p className="text-xs text-gray-500 font-medium">Wingate Protocol Processor</p>
          </div>
        </div>
        <div className="flex gap-3">
          <button 
            disabled={files.length === 0} 
            onClick={exportExcel}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed font-medium text-sm"
          >
            <Download size={16} /> Export All
          </button>
        </div>
      </header>

      <div className="flex-1 max-w-[1600px] w-full mx-auto p-6 flex flex-col lg:flex-row gap-6 h-[calc(100vh-80px)] overflow-hidden">
        {/* Sidebar */}
        <aside className="w-full lg:w-80 flex flex-col gap-6 h-full flex-shrink-0">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 flex flex-col flex-1 overflow-hidden">
            <div className="p-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
              <h2 className="font-semibold text-gray-800">Files</h2>
              <span className="bg-gray-200 text-gray-600 text-xs px-2 py-0.5 rounded-full font-medium">{files.length}</span>
            </div>
            <div className="p-4 flex-1 overflow-y-auto space-y-2">
              {files.map((file, i) => (
                <div 
                  key={i} 
                  onClick={() => setActiveFile(file.name)}
                  className={`p-3 rounded-lg border cursor-pointer transition-all ${
                    activeFile === file.name 
                      ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-200' 
                      : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <FileText size={16} className={activeFile === file.name ? "text-blue-500 mt-1" : "text-gray-400 mt-1"} />
                    <div>
                      <p className="text-sm font-medium text-gray-800 break-all line-clamp-1" title={file.name}>{file.name}</p>
                      {file.result?.metrics?.Total_duration && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          {Math.round(file.result.metrics.Total_duration)}s • {file.result.metrics.N_samples} pts
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {files.length === 0 && (
                <div className="text-sm text-gray-500 text-center py-8">
                  No files imported yet
                </div>
              )}
            </div>
            <div className="p-4 border-t border-gray-200 bg-gray-50">
              <UploadDropzone onFilesAdded={handleFilesAdded} />
            </div>
          </div>
          
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
            <div className="flex items-center gap-2 mb-3 text-gray-800 font-semibold">
              <Settings size={16} className="text-gray-500" />
              <h3>Global Settings</h3>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-gray-600 font-medium block mb-1">Baseline Window (W2-W4)</label>
                <div className="flex items-center gap-2">
                  <input 
                    type="number" 
                    value={settings.baseline_window} 
                    onChange={e => setSettings({...settings, baseline_window: parseFloat(e.target.value) || 10})}
                    className="flex-1 bg-gray-50 border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                    disabled={files.length > 0}
                  />
                  <span className="text-sm text-gray-500">sec</span>
                </div>
              </div>
            </div>
            {files.length > 0 && <p className="text-xs text-amber-600 mt-2">Settings are locked after processing.</p>}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 bg-white rounded-xl shadow-sm border border-gray-200 flex flex-col overflow-hidden min-w-0">
          {!currentResult ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-12 text-center">
              <Activity size={48} className="text-gray-300 mb-4" />
              <h2 className="text-xl font-medium text-gray-600 mb-2">Workspace Empty</h2>
              <p className="max-w-md">Import Train.Red CSV files from the sidebar to visualize dynamic trends, analyze Wingate parameters, and generate data quality reports.</p>
            </div>
          ) : (
            <>
              {/* Tab Navigation */}
              <div className="border-b border-gray-200 bg-gray-50/50 flex overflow-x-auto">
                {tabs.map(tab => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex items-center gap-2 px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                        activeTab === tab.id
                          ? 'border-blue-500 text-blue-600 bg-blue-50/50'
                          : 'border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                      }`}
                    >
                      <Icon size={16} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="flex-1 p-6 overflow-hidden flex flex-col bg-white">
                {activeTab === 'TREND' && (
                  <div className="flex-1 border border-gray-200 rounded-xl overflow-hidden shadow-sm h-full w-full relative">
                    {renderTrendPlot()}
                  </div>
                )}
                
                {activeTab === 'ZOOM' && (
                  <div className="flex flex-col h-full gap-4">
                    <div className="flex items-center gap-4">
                      <label className="text-sm font-medium text-gray-700">Select Sprint:</label>
                      <div className="flex bg-gray-100 p-1 rounded-lg">
                        {[1, 2, 3, 4].map(w => (
                          <button
                            key={w}
                            onClick={() => setZoomSprint(w)}
                            className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
                              zoomSprint === w ? 'bg-white shadow text-blue-600' : 'text-gray-600 hover:text-gray-900'
                            }`}
                          >
                            Sprint {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex-1 border border-gray-200 rounded-xl overflow-hidden shadow-sm w-full relative">
                      {renderZoomPlot()}
                    </div>
                  </div>
                )}

                {activeTab === 'COMPARE' && (
                  <div className="flex flex-col h-full gap-4">
                     <div className="flex items-center gap-4">
                      <label className="text-sm font-medium text-gray-700">Display Metric:</label>
                      <select 
                        value={compareVar} 
                        onChange={(e) => setCompareVar(e.target.value as any)}
                        className="bg-gray-50 border border-gray-300 text-gray-900 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2 outline-none"
                      >
                        <option value="SmO2_raw">Muscle Oxygen (SmO2)</option>
                        <option value="HHb_raw">Deoxygenated Hemoglobin (HHb)</option>
                        <option value="THb_raw">Total Hemoglobin (THb)</option>
                        <option value="HR">Heart Rate</option>
                      </select>
                    </div>
                    <div className="flex-1 border border-gray-200 rounded-xl overflow-hidden shadow-sm w-full relative">
                      {renderComparePlot()}
                    </div>
                  </div>
                )}

                {activeTab === 'METRICS' && (
                  <div className="flex-1 w-full h-full relative">
                    {renderComprehensiveMetrics()}
                  </div>
                )}

                {activeTab === 'QC' && (
                  <div className="overflow-x-auto shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg border border-gray-200 h-fit">
                    <table className="min-w-full divide-y divide-gray-300">
                      <thead className="bg-gray-50">
                        <tr>
                          <th scope="col" className="py-3.5 pl-4 pr-3 text-left text-sm font-semibold text-gray-900 sm:pl-6">Segment</th>
                          <th scope="col" className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900">Duration (s)</th>
                          <th scope="col" className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white">
                        {currentResult.qc.map((q, i) => (
                          <tr key={i} className="hover:bg-gray-50 transition-colors">
                            <td className="whitespace-nowrap py-4 pl-4 pr-3 text-sm font-medium text-gray-900 sm:pl-6">{q.Segment_name}</td>
                            <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">{q.Segment_duration.toFixed(1)}</td>
                            <td className="whitespace-nowrap px-3 py-4 text-sm">
                              <span className={`inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset ${
                                q.Segment_QC_flag === 'OK' 
                                  ? 'bg-green-50 text-green-700 ring-green-600/20' 
                                  : 'bg-red-50 text-red-700 ring-red-600/10'
                              }`}>
                                {q.Segment_QC_flag}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
