import Papa from 'papaparse';

export interface DataRow {
  time: number;
  lap: number | null;
  SmO2_raw: number;
  HHb_raw: number;
  THb_raw: number;
  HR: number | null;
  [key: string]: number | null;
}

export type Segments = Record<string, DataRow[]>;

export interface AppSettings {
  baseline_window_w1: number;
  baseline_window: number;
  end_window: number;
  recovery_point_window: number;
  rec30: number;
  rec60: number;
  rec120: number;
  final_recovery_end_window: number;
  use_lap: boolean;
}

export interface ProcessedResult {
  metrics: Record<string, any>;
  qc: Record<string, any>[];
  log: Record<string, any>;
  data: DataRow[];
  segments: Segments;
}

function getWindowMean(data: DataRow[], variable: keyof DataRow, startTime: number, endTime: number): number {
  const win = data.filter(d => d.time >= startTime && d.time <= endTime);
  if (win.length === 0) return NaN;
  const sum = win.reduce((acc, val) => acc + ((val[variable] as number) || 0), 0);
  return sum / win.length;
}

function getTargetWindowMean(data: DataRow[], variable: keyof DataRow, targetTime: number, window: number): number {
  return getWindowMean(data, variable, targetTime - window, targetTime + window);
}

function calcAUC(data: DataRow[], variable: keyof DataRow): number {
  let auc = 0;
  for (let i = 0; i < data.length - 1; i++) {
    const v1 = data[i][variable] as number, v2 = data[i + 1][variable] as number;
    if (isNaN(v1) || isNaN(v2)) continue;
    auc += ((v1 + v2) / 2) * (data[i + 1].time - data[i].time);
  }
  return auc;
}

function calcRelativeAUC(data: DataRow[], variable: keyof DataRow, baseline: number, mode: 'deficit' | 'excess' | 'change'): number {
  if (isNaN(baseline)) return NaN;
  let auc = 0;
  for (let i = 0; i < data.length - 1; i++) {
    const v1 = data[i][variable] as number, v2 = data[i + 1][variable] as number;
    if (isNaN(v1) || isNaN(v2)) continue;
    
    const dt = data[i + 1].time - data[i].time;
    let d1 = 0, d2 = 0;
    
    if (mode === 'deficit') { d1 = Math.max(baseline - v1, 0); d2 = Math.max(baseline - v2, 0); }
    else if (mode === 'excess') { d1 = Math.max(v1 - baseline, 0); d2 = Math.max(v2 - baseline, 0); }
    else if (mode === 'change') { d1 = Math.abs(v1 - baseline); d2 = Math.abs(v2 - baseline); }
    
    auc += ((d1 + d2) / 2) * dt;
  }
  return auc;
}

function getMinMax(data: DataRow[], variable: keyof DataRow, type: 'min'|'max'): { val: number, time: number } {
  if (data.length === 0) return { val: NaN, time: NaN };
  let targetVal = type === 'min' ? Infinity : -Infinity;
  let targetTime = NaN;
  for (const row of data) {
    const v = row[variable] as number;
    if (isNaN(v)) continue;
    if (type === 'min' && v < targetVal) { targetVal = v; targetTime = row.time; }
    if (type === 'max' && v > targetVal) { targetVal = v; targetTime = row.time; }
  }
  if (targetVal === Infinity || targetVal === -Infinity) return { val: NaN, time: NaN };
  return { val: targetVal, time: targetTime };
}

export function processTrainRedFile(fileText: string, fileName: string, settings: AppSettings): ProcessedResult {
  const lines = fileText.split(/\r?\n/);
  let headerIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('Timestamp (seconds passed)')) { headerIdx = i; break; }
  }
  
  const csvStr = lines.slice(headerIdx).join('\n');
  const parsed = Papa.parse<{ [key: string]: string }>(csvStr, { header: true, skipEmptyLines: true });
  
  const log: Record<string, any> = { File_name: fileName, Status: 'Success', Warning: [], Error_message: '', Segmentation_method: '', Missing_columns: '' };
  const reqCols = ['Timestamp (seconds passed)', 'SmO2 unfiltered', 'HHb unfiltered', 'THb unfiltered'];
  const fields = parsed.meta.fields || [];
  const missing = reqCols.filter(c => !fields.includes(c));
  
  if (missing.length > 0) {
    log.Status = 'Failed';
    log.Error_message = 'missing_required_column';
    log.Missing_columns = missing.join(',');
    return { metrics: {}, qc: [], log, data: [], segments: {} };
  }
  if (!fields.includes('Heart Rate (BPM)')) log.Warning.push('HR_missing');
  
  const data: DataRow[] = [];
  for (const row of parsed.data) {
    const pTime = parseFloat(row['Timestamp (seconds passed)']);
    if (isNaN(pTime)) continue;
    data.push({
      time: pTime,
      lap: row['Lap/Event'] ? parseFloat(row['Lap/Event']) : null,
      SmO2_raw: parseFloat(row['SmO2 unfiltered']) || 0,
      HHb_raw: parseFloat(row['HHb unfiltered']) || 0,
      THb_raw: parseFloat(row['THb unfiltered']) || 0,
      HR: row['Heart Rate (BPM)'] ? parseFloat(row['Heart Rate (BPM)']) : null
    });
  }
  
  let segments: Segments = {};
  if (settings.use_lap && data.some(d => d.lap !== null && !isNaN(d.lap))) {
    const map: Record<number, string> = { 0:'Prep', 1:'W1_sprint', 2:'W1_recovery', 3:'W2_sprint', 4:'W2_recovery', 5:'W3_sprint', 6:'W3_recovery', 7:'W4_sprint', 8:'W4_recovery' };
    for (let l = 0; l <= 8; l++) segments[map[l]] = data.filter(d => d.lap === l);
    if (Object.values(segments).filter(arr => arr.length > 0).length >= 5) {
      log.Segmentation_method = 'lap_event';
    } else {
       segments = fallback(data); log.Segmentation_method = 'segmented_by_time_not_lap'; log.Warning.push('segmented_by_time_not_lap');
    }
  } else {
    segments = fallback(data); log.Segmentation_method = 'segmented_by_time_not_lap'; log.Warning.push('segmented_by_time_not_lap');
  }

  const times = data.map(d => d.time);
  const diffs = []; for(let i=1; i<times.length; i++) diffs.push(times[i]-times[i-1]);
  diffs.sort((a,b) => a-b);
  const medianInt = diffs.length > 0 ? diffs[Math.floor(diffs.length/2)] : NaN;
  const maxGap = diffs.length > 0 ? diffs[diffs.length-1] : NaN;

  const metrics: Record<string, any> = {
    File_name: fileName,
    Subject_ID: fileName.split('_')[0] || 'Unknown',
    Total_duration: times.length > 0 ? times[times.length-1] - times[0] : 0,
    N_samples: data.length,
    Max_gap: maxGap,
    QC_overall: maxGap > 10 ? 'error' : (maxGap > 3 ? 'warning' : 'OK')
  };

  const qc = [];
  const theoryDurs: Record<string, number> = { Prep: 10, W1_sprint: 30, W1_recovery: 240, W2_sprint: 30, W2_recovery: 240, W3_sprint: 30, W3_recovery: 240, W4_sprint: 30, W4_recovery: 600 };
  
  for (const [name, arr] of Object.entries(segments)) {
    if (arr.length === 0) continue;
    const dur = arr[arr.length-1].time - arr[0].time;
    let s_maxGap = 0; for(let i=1;i<arr.length;i++) s_maxGap = Math.max(s_maxGap, arr[i].time - arr[i-1].time);
    let s_flag = 'OK';
    if(s_maxGap>10) s_flag='major_gap'; else if(s_maxGap>3) s_flag='moderate_gap'; else if(s_maxGap>1) s_flag='minor_gap';
    if (theoryDurs[name]) {
       if (theoryDurs[name] === 30 && dur < 25) s_flag = 'invalid_sprint_duration';
       if (theoryDurs[name] >= 240 && dur < theoryDurs[name]*0.8) s_flag = 'invalid_recovery_duration';
    }
    if (s_flag !== 'OK' && s_flag !== 'minor_gap') log.Warning.push(`${name}_${s_flag}`);
    qc.push({ Segment_name: name, Segment_duration: dur, Segment_QC_flag: s_flag });
  }

  function safeDiv(num: number, den: number): number {
    if (den === 0 || isNaN(den)) return NaN;
    return num / den;
  }

  // Extract Stats for W1..W4
  for(let i=1; i<=4; i++) {
    const w = `W${i}`;
    const prepObj = i === 1 ? segments['Prep'] : segments[`W${i-1}_recovery`];
    const sprintObj = segments[`${w}_sprint`] || [];
    const recObj = segments[`${w}_recovery`] || [];
    const baseWin = i === 1 ? settings.baseline_window_w1 : settings.baseline_window;

    let baseDf = [];
    if (prepObj && sprintObj.length > 0) {
      const sStart = sprintObj[0].time;
      baseDf = prepObj.filter(x => x.time >= sStart - baseWin && x.time <= sStart);
    }
    
    let preNext = [];
    if (i < 4 && recObj.length > 0) {
       const nextSprint = segments[`W${i+1}_sprint`] || [];
       if (nextSprint.length > 0) {
           const nStart = nextSprint[0].time;
           preNext = recObj.filter(x => x.time >= nStart - 10 && x.time <= nStart);
       }
    }

    const bSmo2 = baseDf.length > 0 ? getWindowMean(baseDf, 'SmO2_raw', -Infinity, Infinity) : NaN;
    const bHhb = baseDf.length > 0 ? getWindowMean(baseDf, 'HHb_raw', -Infinity, Infinity) : NaN;
    const bThb = baseDf.length > 0 ? getWindowMean(baseDf, 'THb_raw', -Infinity, Infinity) : NaN;
    const bHr = baseDf.length > 0 ? getWindowMean(baseDf, 'HR', -Infinity, Infinity) : NaN;
    
    metrics[`${w}_SmO2_baseline`] = bSmo2;
    metrics[`${w}_HHb_baseline`] = bHhb;
    metrics[`${w}_THb_baseline`] = bThb;
    if (i === 1) {
      metrics[`${w}_HR_baseline`] = bHr;
    }

    // --- SPRINT ---
    if (sprintObj.length > 0) {
      const sStart = sprintObj[0].time;
      const sEnd = sprintObj[sprintObj.length - 1].time;
      
      // SmO2
      const minSObj = getMinMax(sprintObj, 'SmO2_raw', 'min');
      metrics[`${w}_SmO2_min`] = minSObj.val;
      metrics[`${w}_SmO2_mean`] = getWindowMean(sprintObj, 'SmO2_raw', -Infinity, Infinity);
      metrics[`${w}_SmO2_end`] = getWindowMean(sprintObj, 'SmO2_raw', sEnd - settings.end_window, sEnd);
      metrics[`${w}_SmO2_delta`] = bSmo2 - minSObj.val;
      const timeToMinS = minSObj.time - sStart;
      metrics[`${w}_SmO2_slope`] = safeDiv(minSObj.val - bSmo2, timeToMinS);
      metrics[`${w}_SmO2_AUC`] = calcAUC(sprintObj, 'SmO2_raw');
      metrics[`${w}_SmO2_deficit_AUC`] = calcRelativeAUC(sprintObj, 'SmO2_raw', bSmo2, 'deficit');

      // HHb
      const pkHObj = getMinMax(sprintObj, 'HHb_raw', 'max');
      metrics[`${w}_HHb_peak`] = pkHObj.val;
      metrics[`${w}_HHb_mean`] = getWindowMean(sprintObj, 'HHb_raw', -Infinity, Infinity);
      metrics[`${w}_HHb_end`] = getWindowMean(sprintObj, 'HHb_raw', sEnd - settings.end_window, sEnd);
      metrics[`${w}_HHb_delta`] = pkHObj.val - bHhb;
      const timeToPeakH = pkHObj.time - sStart;
      metrics[`${w}_HHb_slope`] = safeDiv(pkHObj.val - bHhb, timeToPeakH);
      metrics[`${w}_HHb_AUC`] = calcAUC(sprintObj, 'HHb_raw');
      metrics[`${w}_HHb_excess_AUC`] = calcRelativeAUC(sprintObj, 'HHb_raw', bHhb, 'excess');

      // THb
      const minTObj = getMinMax(sprintObj, 'THb_raw', 'min');
      const maxTObj = getMinMax(sprintObj, 'THb_raw', 'max');
      metrics[`${w}_THb_min`] = minTObj.val;
      metrics[`${w}_THb_max`] = maxTObj.val;
      metrics[`${w}_THb_mean`] = getWindowMean(sprintObj, 'THb_raw', -Infinity, Infinity);
      metrics[`${w}_THb_end`] = getWindowMean(sprintObj, 'THb_raw', sEnd - settings.end_window, sEnd);
      metrics[`${w}_THb_delta_min`] = minTObj.val - bThb;
      metrics[`${w}_THb_delta_max`] = maxTObj.val - bThb;
      metrics[`${w}_THb_range`] = maxTObj.val - minTObj.val;
      metrics[`${w}_THb_slope`] = safeDiv(minTObj.val - bThb, minTObj.time - sStart);
      metrics[`${w}_THb_AUC`] = calcAUC(sprintObj, 'THb_raw');
      metrics[`${w}_THb_change_AUC`] = calcRelativeAUC(sprintObj, 'THb_raw', bThb, 'change');

      // HR
      const pkHrObj = getMinMax(sprintObj, 'HR', 'max');
      metrics[`${w}_HR_peak`] = pkHrObj.val;
    }

    // --- RECOVERY ---
    if (recObj.length > 0) {
       const rStart = recObj[0].time;
       
       // rec30 / rec60 / rec120
       ['SmO2_raw', 'HHb_raw', 'THb_raw'].forEach(variable => {
          const v = variable as keyof DataRow;
          const label = variable.replace('_raw', '');
          metrics[`${w}_${label}_rec30`] = getTargetWindowMean(recObj, v, rStart+settings.rec30, settings.recovery_point_window);
          metrics[`${w}_${label}_rec60`] = getTargetWindowMean(recObj, v, rStart+settings.rec60, settings.recovery_point_window);
          metrics[`${w}_${label}_rec120`] = getTargetWindowMean(recObj, v, rStart+settings.rec120, settings.recovery_point_window);
          if (w === 'W4') {
             metrics[`${w}_${label}_rec180`] = getTargetWindowMean(recObj, v, rStart+180, settings.recovery_point_window);
             metrics[`${w}_${label}_rec300`] = getTargetWindowMean(recObj, v, rStart+300, settings.recovery_point_window);
             metrics[`${w}_${label}_rec600`] = getTargetWindowMean(recObj, v, rStart+600, settings.recovery_point_window);
          }
       });

       metrics[`${w}_SmO2_reoxy_slope`] = safeDiv(metrics[`${w}_SmO2_rec60`] - metrics[`${w}_SmO2_min`], 60);
       metrics[`${w}_HHb_recovery_slope`] = safeDiv(metrics[`${w}_HHb_rec60`] - metrics[`${w}_HHb_peak`], 60);
       
       const pkTRecovery = getMinMax(recObj, 'THb_raw', 'max');
       metrics[`${w}_THb_recovery_peak`] = pkTRecovery.val;
       metrics[`${w}_THb_recovery_slope`] = safeDiv(metrics[`${w}_THb_rec60`] - metrics[`${w}_THb_end`], 60);

       if (w === 'W4') {
           metrics[`${w}_HR_rec60`] = getTargetWindowMean(recObj, 'HR', rStart+60, settings.recovery_point_window);
           metrics[`${w}_HR_rec180`] = getTargetWindowMean(recObj, 'HR', rStart+180, settings.recovery_point_window);
           metrics[`${w}_HR_rec300`] = getTargetWindowMean(recObj, 'HR', rStart+300, settings.recovery_point_window);
           metrics[`${w}_HR_rec600`] = getTargetWindowMean(recObj, 'HR', rStart+600, settings.recovery_point_window);
       }

       if (i < 4 && preNext.length > 0) {
           metrics[`${w}_SmO2_pre_next`] = getWindowMean(preNext, 'SmO2_raw', -Infinity, Infinity);
           metrics[`${w}_SmO2_recovery_percent`] = safeDiv(metrics[`${w}_SmO2_pre_next`] - metrics[`${w}_SmO2_min`], bSmo2 - metrics[`${w}_SmO2_min`]) * 100;
           
           metrics[`${w}_HHb_pre_next`] = getWindowMean(preNext, 'HHb_raw', -Infinity, Infinity);
           metrics[`${w}_HHb_recovery_percent`] = safeDiv(metrics[`${w}_HHb_peak`] - metrics[`${w}_HHb_pre_next`], metrics[`${w}_HHb_peak`] - bHhb) * 100;
           
           metrics[`${w}_THb_pre_next`] = getWindowMean(preNext, 'THb_raw', -Infinity, Infinity);

           metrics[`${w}_HR_pre_next`] = getWindowMean(preNext, 'HR', -Infinity, Infinity);
       }
    }
  }

  log.Warning = log.Warning.join(';');
  return { metrics, qc, log, data, segments };

  function fallback(arr: DataRow[]) {
    return {
      'Prep': arr.filter(d => d.time >= 0 && d.time < 10),
      'W1_sprint': arr.filter(d => d.time >= 10 && d.time < 40),
      'W1_recovery': arr.filter(d => d.time >= 40 && d.time < 280),
      'W2_sprint': arr.filter(d => d.time >= 280 && d.time < 310),
      'W2_recovery': arr.filter(d => d.time >= 310 && d.time < 550),
      'W3_sprint': arr.filter(d => d.time >= 550 && d.time < 580),
      'W3_recovery': arr.filter(d => d.time >= 580 && d.time < 820),
      'W4_sprint': arr.filter(d => d.time >= 820 && d.time < 850),
      'W4_recovery': arr.filter(d => d.time >= 850 && d.time <= 1450),
    };
  }
}
