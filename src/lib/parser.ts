import Papa from 'papaparse';

export interface DataRow {
  time: number;
  lap: number | null;
  SmO2_raw: number;
  HHb_raw: number;
  THb_raw: number;
  HR: number | null;
  O2Hb_raw?: number;
  SmO2_smooth?: number;
  HHb_smooth?: number;
  O2Hb_smooth?: number;
  [key: string]: any;
}

export type Segments = Record<string, DataRow[]>;

export type ProtocolType = 'wingate_30_240' | 'sprint_6_25' | 'sprint_5_25' | 'custom';

export interface AppSettings {
  protocol?: ProtocolType;
  sprint_duration?: number;
  recovery_duration?: number;
  num_bouts?: number;
  max_data_duration?: number | null;
  header_row_index?: number | null;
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
  let win = data.filter(d => d.time >= targetTime - window && d.time <= targetTime + window);
  if (win.length === 0) {
    if (data.length === 0) return NaN;
    const closest = data.reduce((prev, curr) => Math.abs(curr.time - targetTime) < Math.abs(prev.time - targetTime) ? curr : prev);
    if (Math.abs(closest.time - targetTime) <= 15) {
       return closest[variable] as number;
    }
    return NaN;
  }
  let sum = 0, count = 0;
  for (const d of win) {
    const v = d[variable] as number;
    if (v !== null && !isNaN(v)) { sum += v; count++; }
  }
  return count > 0 ? sum / count : NaN;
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

export function processTrainRedFile(rawFileText: string, fileName: string, settings: AppSettings): ProcessedResult {
  const fileText = rawFileText.replace(/^\uFEFF/, '');
  const lines = fileText.split(/\r?\n/);
  
  let headerIdx = -1;
  let maxColMatches = 0;

  if (settings.header_row_index && settings.header_row_index > 0 && settings.header_row_index <= lines.length) {
    headerIdx = settings.header_row_index - 1;
  } else {
    const colKeywords = [
      ['timestamp', 'seconds passed', 'time (s)', 'time'],
      ['smo2'],
      ['hhb'],
      ['thb'],
      ['lap', 'event', 'marker'],
      ['heart rate', 'hr', 'bpm']
    ];

    for (let i = 0; i < lines.length; i++) {
      const lineLower = lines[i].toLowerCase();
      let matches = 0;
      for (const kwGroup of colKeywords) {
        if (kwGroup.some(kw => lineLower.includes(kw))) {
          matches++;
        }
      }
      if (matches > maxColMatches && matches >= 2) {
        maxColMatches = matches;
        headerIdx = i;
        if (matches >= 4) {
          break;
        }
      }
    }
  }

  if (headerIdx === -1) headerIdx = 0;
  
  const csvStr = lines.slice(headerIdx).join('\n');
  const parsed = Papa.parse<{ [key: string]: string }>(csvStr, { header: true, skipEmptyLines: true });
  
  const log: Record<string, any> = { 
    File_name: fileName, 
    Status: 'Success', 
    Warning: [], 
    Error_message: '', 
    Segmentation_method: '', 
    Missing_columns: '',
    Header_row: headerIdx + 1,
    Data_start_row: headerIdx + 2
  };
  
  const sampleRow = parsed.data && parsed.data.length > 0 ? parsed.data[0] : {};
  const rawFields = Object.keys(sampleRow);

  const findCol = (candidateNames: string[]): string | null => {
    for (const name of candidateNames) {
      const found = rawFields.find(f => f.trim().replace(/^["'\uFEFF]+|["'\uFEFF]+$/g, '').toLowerCase() === name.toLowerCase());
      if (found) return found;
    }
    for (const name of candidateNames) {
      const found = rawFields.find(f => f.trim().replace(/^["'\uFEFF]+|["'\uFEFF]+$/g, '').toLowerCase().includes(name.toLowerCase()));
      if (found) return found;
    }
    return null;
  };

  const timeCol = findCol(['Timestamp (seconds passed)', 'timestamp', 'time (s)', 'time', 'seconds passed', 'sec', 'seconds']);
  const smo2Col = findCol(['SmO2 unfiltered', 'smo2_raw', 'smo2', 'smo2 (%)', 'smo2%', 'smo2 (unfiltered)']);
  const hhbCol  = findCol(['HHb unfiltered', 'hhb_raw', 'hhb', 'hhb (um)', 'hhb (unfiltered)']);
  const thbCol  = findCol(['THb unfiltered', 'thb_raw', 'thb', 'thb (um)', 'thb (unfiltered)']);
  const lapCol  = findCol(['Lap/Event', 'lap', 'event', 'marker', 'lap event', 'laps']);
  const hrCol   = findCol(['Heart Rate (BPM)', 'heart rate', 'hr', 'bpm']);

  const missingCols: string[] = [];
  if (!timeCol) missingCols.push('Timestamp');
  if (!smo2Col) missingCols.push('SmO2');
  if (!hhbCol) missingCols.push('HHb');
  if (!thbCol) missingCols.push('THb');

  if (missingCols.length > 0) {
    log.Status = 'Failed';
    log.Error_message = 'missing_required_column';
    log.Missing_columns = missingCols.join(',');
    return { metrics: {}, qc: [], log, data: [], segments: {} };
  }
  if (!hrCol) log.Warning.push('HR_missing');
  
  const data: DataRow[] = [];
  for (const row of parsed.data) {
    if (!row[timeCol!]) continue;
    const pTime = parseFloat(String(row[timeCol!]).replace(',', '.'));
    if (isNaN(pTime)) continue;

    const rawSmO2 = parseFloat(String(row[smo2Col!] || '').replace(',', '.'));
    const rawHHb  = parseFloat(String(row[hhbCol!] || '').replace(',', '.'));
    const rawTHb  = parseFloat(String(row[thbCol!] || '').replace(',', '.'));

    let rawLap: number | null = null;
    if (lapCol && row[lapCol] !== undefined && row[lapCol] !== null && String(row[lapCol]).trim() !== '') {
      const strVal = String(row[lapCol]).trim();
      const numMatch = strVal.match(/\d+(\.\d+)?/);
      if (numMatch) {
        rawLap = parseFloat(numMatch[0]);
      }
    }

    const rawHRStr = hrCol ? String(row[hrCol] || '').replace(',', '.') : '';
    const rawHR = rawHRStr !== '' ? parseFloat(rawHRStr) : null;

    data.push({
      time: pTime,
      lap: (rawLap !== null && !isNaN(rawLap)) ? rawLap : null,
      SmO2_raw: isNaN(rawSmO2) ? 0 : rawSmO2,
      HHb_raw: isNaN(rawHHb) ? 0 : rawHHb,
      THb_raw: isNaN(rawTHb) ? 0 : rawTHb,
      HR: (rawHR !== null && !isNaN(rawHR)) ? rawHR : null
    });
  }

  if (data.length === 0) {
    log.Status = 'Failed';
    log.Error_message = 'no_valid_data_rows';
    return { metrics: {}, qc: [], log, data: [], segments: {} };
  }

  // Truncate / Crop data if max_data_duration is set (> 0)
  if (settings.max_data_duration && settings.max_data_duration > 0 && data.length > 0) {
    const t0 = data[0].time;
    const maxT = t0 + settings.max_data_duration;
    const originalLen = data.length;
    const filteredData = data.filter(d => d.time <= maxT);
    if (filteredData.length > 0) {
      data.length = 0;
      data.push(...filteredData);
      log.Warning.push(`Data_truncated_to_${settings.max_data_duration}s`);
    }
  }
  
  // Calculate O2Hb_raw = THb_raw * (SmO2_raw / 100) and smoothed values
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    row.O2Hb_raw = row.THb_raw * (row.SmO2_raw / 100);
  }

  // Calculate 5s symmetric moving averages
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const t = row.time;
    const nearby = data.filter(d => d.time >= t - 2.5 && d.time <= t + 2.5);
    
    const smSum = nearby.reduce((sum, d) => sum + d.SmO2_raw, 0);
    row.SmO2_smooth = nearby.length > 0 ? smSum / nearby.length : row.SmO2_raw;
    
    const hhbSum = nearby.reduce((sum, d) => sum + d.HHb_raw, 0);
    row.HHb_smooth = nearby.length > 0 ? hhbSum / nearby.length : row.HHb_raw;
    
    const o2hbSum = nearby.reduce((sum, d) => sum + (d.O2Hb_raw || 0), 0);
    row.O2Hb_smooth = nearby.length > 0 ? o2hbSum / nearby.length : row.O2Hb_raw;
  }
  
  // Inspect Lap values if present
  const nonNullLaps = data.filter(d => d.lap !== null && !isNaN(d.lap));
  const uniqueLaps = Array.from(new Set(nonNullLaps.map(d => d.lap!))).sort((a,b) => a-b);
  const maxLap = uniqueLaps.length > 0 ? Math.max(...uniqueLaps) : 0;

  const sprintDur = settings.sprint_duration ?? (settings.protocol === 'wingate_30_240' ? 30 : (settings.protocol === 'sprint_5_25' ? 5 : 6));
  const recDur = settings.recovery_duration ?? (settings.protocol === 'wingate_30_240' ? 240 : 25);

  let is6sProtocol = settings.protocol === 'sprint_6_25' || settings.protocol === 'sprint_5_25' || sprintDur <= 10;
  if (maxLap >= 8 && !settings.num_bouts) {
    is6sProtocol = true;
  }
  const numBouts = settings.num_bouts ?? (is6sProtocol ? 10 : (settings.protocol === 'custom' ? 5 : 4));

  let segments: Segments = {};

  if (settings.use_lap && nonNullLaps.length > 0) {
    // Check if laps are single-point onset markers vs contiguous blocks
    const lapCounts: Record<number, number> = {};
    for (const d of nonNullLaps) {
      if (d.lap! > 0) lapCounts[d.lap!] = (lapCounts[d.lap!] || 0) + 1;
    }
    const nonZeroLaps = Object.keys(lapCounts).map(Number).sort((a,b) => a-b);
    const isSinglePointMarkers = nonZeroLaps.length >= 3 && 
      nonZeroLaps.filter(l => lapCounts[l] <= 15).length >= nonZeroLaps.length * 0.6;

    if (isSinglePointMarkers && nonZeroLaps.length >= 3) {
      const onsetMap: Record<number, number> = {};
      for (const l of nonZeroLaps) {
        const firstRow = data.find(d => d.lap === l);
        if (firstRow) onsetMap[l] = firstRow.time;
      }
      const t1 = onsetMap[nonZeroLaps[0]] || (data[0].time + 10);
      segments['Prep'] = data.filter(d => d.time < t1);

      for (let i = 1; i <= numBouts; i++) {
        const lapNum = nonZeroLaps[i - 1];
        const sStart = lapNum !== undefined ? onsetMap[lapNum] : undefined;
        if (sStart !== undefined) {
          const sEnd = sStart + sprintDur;
          const nextStart = nonZeroLaps[i] !== undefined ? onsetMap[nonZeroLaps[i]] : sEnd + recDur;
          segments[`W${i}_sprint`] = data.filter(d => d.time >= sStart && d.time < sEnd);
          segments[`W${i}_recovery`] = data.filter(d => d.time >= sEnd && d.time < nextStart);
        }
      }
      log.Segmentation_method = 'lap_event_onset_markers';
    } else {
      // Group into contiguous blocks where lap changes
      const blocks: DataRow[][] = [];
      let currentBlock: DataRow[] = [];
      let lastLap: number | null = null;
      
      for (const row of data) {
        if (row.lap === null || isNaN(row.lap)) continue;
        if (lastLap === null || row.lap !== lastLap) {
          if (currentBlock.length > 0) blocks.push(currentBlock);
          currentBlock = [row];
          lastLap = row.lap;
        } else {
          currentBlock.push(row);
        }
      }
      if (currentBlock.length > 0) blocks.push(currentBlock);

      const minDur = 1.5;
      const cleanBlocks: DataRow[][] = [];
      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        const dur = blk[blk.length - 1].time - blk[0].time;
        if (dur < minDur && cleanBlocks.length > 0 && b < blocks.length - 1) {
          cleanBlocks[cleanBlocks.length - 1].push(...blk);
        } else {
          cleanBlocks.push(blk);
        }
      }

      const segmentNames = ['Prep'];
      for (let i = 1; i <= numBouts; i++) {
        segmentNames.push(`W${i}_sprint`, `W${i}_recovery`);
      }
      
      if (maxLap >= numBouts * 2 && cleanBlocks.length <= numBouts * 2 + 1) {
        const map: Record<number, string> = { 0: 'Prep' };
        for (let i = 1; i <= numBouts; i++) {
          map[i * 2 - 1] = `W${i}_sprint`;
          map[i * 2] = `W${i}_recovery`;
        }
        for (let l = 0; l <= numBouts * 2; l++) {
          if (map[l]) segments[map[l]] = data.filter(d => d.lap === l);
        }
      } else if (maxLap >= numBouts) {
        const firstLapTime = data.find(d => d.lap === 1)?.time ?? (data[0].time + 10);
        segments['Prep'] = data.filter(d => d.time < firstLapTime);
        for (let i = 1; i <= numBouts; i++) {
          const sprintData = data.filter(d => d.lap === i);
          segments[`W${i}_sprint`] = sprintData;
          const nextLapStart = i < numBouts ? (data.find(d => d.lap === i + 1)?.time ?? Infinity) : Infinity;
          if (sprintData.length > 0) {
            const sEnd = sprintData[sprintData.length - 1].time;
            segments[`W${i}_recovery`] = data.filter(d => d.time > sEnd && d.time < nextLapStart);
          }
        }
      } else {
        segmentNames.forEach((name, idx) => {
          segments[name] = cleanBlocks[idx] || [];
        });
      }

      if (Object.values(segments).filter(arr => arr.length > 0).length >= Math.min(numBouts, 4)) {
        log.Segmentation_method = 'lap_event_contiguous';
      }
    }
  }

  if (Object.values(segments).filter(arr => arr.length > 0).length < Math.min(numBouts, 4)) {
    const autoSegments = detectNirsSprints(data, numBouts, is6sProtocol, sprintDur, recDur);
    if (autoSegments && Object.values(autoSegments).filter(arr => arr.length > 0).length >= Math.min(numBouts, 4)) {
      segments = autoSegments;
      log.Segmentation_method = 'nirs_smo2_autodetect';
    } else {
      segments = fallback(data, numBouts, is6sProtocol, sprintDur, recDur);
      log.Segmentation_method = 'segmented_by_time_not_lap';
      log.Warning.push('segmented_by_time_not_lap');
    }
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
  const theoryDurs: Record<string, number> = { Prep: 10 };
  for (let i = 1; i <= numBouts; i++) {
    theoryDurs[`W${i}_sprint`] = sprintDur;
    theoryDurs[`W${i}_recovery`] = (i === 4 && numBouts === 4 && settings.protocol === 'wingate_30_240') ? 600 : recDur;
  }
  
  for (const [name, arr] of Object.entries(segments)) {
    if (arr.length === 0) continue;
    const dur = arr[arr.length-1].time - arr[0].time;
    let s_maxGap = 0; for(let i=1;i<arr.length;i++) s_maxGap = Math.max(s_maxGap, arr[i].time - arr[i-1].time);
    let s_flag = 'OK';
    if(s_maxGap>10) s_flag='major_gap'; else if(s_maxGap>3) s_flag='moderate_gap'; else if(s_maxGap>1) s_flag='minor_gap';
    if (theoryDurs[name]) {
       if (is6sProtocol) {
         if (name.includes('sprint') && dur < sprintDur * 0.6) s_flag = 'invalid_sprint_duration';
         if (name.includes('recovery') && dur < recDur * 0.6) s_flag = 'invalid_recovery_duration';
       } else {
         if (theoryDurs[name] === sprintDur && dur < sprintDur * 0.8) s_flag = 'invalid_sprint_duration';
         if (theoryDurs[name] >= recDur && dur < theoryDurs[name] * 0.7) s_flag = 'invalid_recovery_duration';
       }
    }
    if (s_flag !== 'OK' && s_flag !== 'minor_gap') log.Warning.push(`${name}_${s_flag}`);
    qc.push({ Segment_name: name, Segment_duration: dur, Segment_QC_flag: s_flag });
  }

  function safeDiv(num: number, den: number): number {
    if (den === 0 || isNaN(den)) return NaN;
    return num / den;
  }

  function get5sRollingNadirPeak(
    variable: keyof DataRow,
    type: 'min' | 'max',
    startTime: number,
    endTime: number
  ): { val: number; time: number } {
    const rangeRows = data.filter(d => d.time >= startTime && d.time <= endTime);
    if (rangeRows.length === 0) return { val: NaN, time: NaN };
    
    let bestVal = type === 'min' ? Infinity : -Infinity;
    let bestTime = NaN;
    
    for (const r of rangeRows) {
      const win = data.filter(d => d.time >= r.time - 5 && d.time <= r.time);
      if (win.length === 0) continue;
      const valid = win.filter(d => d[variable] !== null && d[variable] !== undefined && !isNaN(d[variable] as number));
      if (valid.length === 0) continue;
      const avg = valid.reduce((sum, d) => sum + (d[variable] as number), 0) / valid.length;
      if (type === 'min' && avg < bestVal) {
        bestVal = avg;
        bestTime = r.time; // End time of 5s window
      }
      if (type === 'max' && avg > bestVal) {
        bestVal = avg;
        bestTime = r.time; // End time of 5s window
      }
    }
    
    if (bestVal === Infinity || bestVal === -Infinity) return { val: NaN, time: NaN };
    return { val: bestVal, time: bestTime };
  }

  function linearRegressionSlope(data: DataRow[], variable: string, startTime: number, endTime: number): { slope: number, r2: number } {
    const points = data.filter(d => d.time >= startTime && d.time <= endTime && d[variable] !== undefined && d[variable] !== null && !isNaN(d[variable] as number));
    if (points.length < 2) return { slope: NaN, r2: NaN };
    const n = points.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0, sumYY = 0;
    for (const p of points) {
      const x = p.time;
      const y = p[variable] as number;
      sumX += x;
      sumY += y;
      sumXY += x * y;
      sumXX += x * x;
      sumYY += y * y;
    }
    const denom = (n * sumXX - sumX * sumX);
    if (denom === 0) return { slope: NaN, r2: NaN };
    const slope = (n * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / n;
    
    // Calculate R2
    const yMean = sumY / n;
    let ssTot = 0, ssRes = 0;
    for (const p of points) {
      const x = p.time;
      const y = p[variable] as number;
      const f = slope * x + intercept;
      ssTot += (y - yMean) * (y - yMean);
      ssRes += (y - f) * (y - f);
    }
    const r2 = ssTot === 0 ? 1 : 1 - (ssRes / ssTot);
    return { slope, r2 };
  }

  function calculateTrendSlope(vals: number[]): number {
    const valid = vals.map((v, i) => ({ x: i + 1, y: v })).filter(p => !isNaN(p.y));
    if (valid.length < 2) return NaN;
    const n = valid.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (const p of valid) {
      sumX += p.x;
      sumY += p.y;
      sumXY += p.x * p.y;
      sumXX += p.x * p.x;
    }
    const denom = (n * sumXX - sumX * sumX);
    if (denom === 0) return NaN;
    return (n * sumXY - sumX * sumY) / denom;
  }

  function calculateCV(vals: number[]): number {
    const valid = vals.filter(v => !isNaN(v));
    if (valid.length < 2) return NaN;
    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    if (mean === 0) return NaN;
    const sqDiffSum = valid.reduce((sum, v) => sum + (v - mean) ** 2, 0);
    const sd = Math.sqrt(sqDiffSum / valid.length);
    return (sd / mean) * 100;
  }

  const sprintMins5s: number[] = [];
  const desatAmps: number[] = [];
  const desatSlopes: number[] = [];
  const reoxSlopes30s: number[] = [];
  const reoxSlopes60s: number[] = [];
  const reoxSlopes120s: number[] = [];
  const t50Vals: number[] = [];
  const recFracs60s: number[] = [];
  const reoxAucs60s: number[] = [];
  const peakRecs5s: number[] = [];

  const hrPeaks5s: number[] = [];
  const hrIncreases: number[] = [];
  const hrr60sList: number[] = [];
  const hrr120sList: number[] = [];
  const hrr240sList: number[] = [];
  const hrrFractions60s: number[] = [];
  const hrrFractions120s: number[] = [];
  const hrRecoverySlopes120s: number[] = [];

  // Extract Stats for W1..W{numBouts}
  for(let i=1; i<=numBouts; i++) {
    const w = `W${i}`;
    const prepObj = i === 1 ? segments['Prep'] : segments[`W${i-1}_recovery`];
    const sprintObj = segments[`${w}_sprint`] || [];
    const recObj = segments[`${w}_recovery`] || [];

    if (sprintObj.length === 0) continue;
    const sStart = sprintObj[0].time;
    const sEnd = sprintObj[sprintObj.length - 1].time;
    const rEnd = recObj.length > 0 ? recObj[recObj.length - 1].time : sEnd + (is6sProtocol ? 25 : 240);

    // --- 1. Baseline Module ---
    const baseWin = is6sProtocol ? 5 : (i === 1 ? 10 : 30);
    let baseDf = data.filter(x => x.time >= sStart - baseWin && x.time <= sStart);
    if (i > 1 && (baseDf.length === 0 || (sStart - baseDf[0].time < (is6sProtocol ? 5 : 25)))) {
      baseDf = data.filter(x => x.time >= sStart - (is6sProtocol ? 5 : 10) && x.time <= sStart);
    }
    const pre_bout_baseline_smo2 = baseDf.length > 0 ? getWindowMean(baseDf, 'SmO2_raw', -Infinity, Infinity) : NaN;
    const pre_bout_baseline_hhb = baseDf.length > 0 ? getWindowMean(baseDf, 'HHb_raw', -Infinity, Infinity) : NaN;
    const pre_bout_baseline_thb = baseDf.length > 0 ? getWindowMean(baseDf, 'THb_raw', -Infinity, Infinity) : NaN;

    metrics[`${w}_pre_bout_baseline_smo2`] = pre_bout_baseline_smo2;
    metrics[`${w}_pre_bout_baseline_hhb`] = pre_bout_baseline_hhb;
    metrics[`${w}_pre_bout_baseline_thb`] = pre_bout_baseline_thb;

    // Backward compatibility keys
    metrics[`${w}_SmO2_baseline`] = pre_bout_baseline_smo2;
    metrics[`${w}_HHb_baseline`] = pre_bout_baseline_hhb;
    metrics[`${w}_THb_baseline`] = pre_bout_baseline_thb;
    if (i === 1) {
      metrics[`${w}_HR_baseline`] = baseDf.length > 0 ? getWindowMean(baseDf, 'HR', -Infinity, Infinity) : NaN;
    }

    // --- 2. Sprint Deoxygenation Module ---
    const nadirObj = get5sRollingNadirPeak('SmO2_raw', 'min', sStart, sEnd + 10);
    const smo2_nadir_5s = nadirObj.val;
    const smo2_nadir_time = nadirObj.time;

    metrics[`${w}_smo2_nadir_5s`] = smo2_nadir_5s;
    metrics[`${w}_SmO2_min_5s`] = smo2_nadir_5s;
    metrics[`${w}_SmO2_min`] = smo2_nadir_5s;
    metrics[`${w}_smo2_nadir_time`] = smo2_nadir_time;
    metrics[`${w}_smo2_nadir_time_abs`] = smo2_nadir_time;
    metrics[`${w}_smo2_nadir_time_from_sprint_onset`] = isNaN(smo2_nadir_time) || isNaN(sStart) ? NaN : (smo2_nadir_time - sStart);

    const desaturation_amplitude = pre_bout_baseline_smo2 - smo2_nadir_5s;
    metrics[`${w}_desaturation_amplitude`] = desaturation_amplitude;
    metrics[`${w}_SmO2_delta`] = desaturation_amplitude;

    const desatSlopeObj = linearRegressionSlope(data, 'SmO2_raw', sStart, smo2_nadir_time);
    const desaturation_slope = desatSlopeObj.slope;
    metrics[`${w}_desaturation_slope`] = desaturation_slope;
    metrics[`${w}_SmO2_slope`] = desaturation_slope;

    metrics[`${w}_desaturation_rate_abs`] = Math.abs(desaturation_slope);

    const sprint_mean_smo2 = getWindowMean(sprintObj, 'SmO2_raw', -Infinity, Infinity);
    metrics[`${w}_sprint_mean_smo2`] = sprint_mean_smo2;
    metrics[`${w}_SmO2_mean`] = sprint_mean_smo2;

    const sprint_end_smo2_5s = getWindowMean(sprintObj, 'SmO2_raw', sEnd - 5, sEnd);
    metrics[`${w}_sprint_end_smo2_5s`] = sprint_end_smo2_5s;
    metrics[`${w}_SmO2_end`] = sprint_end_smo2_5s;

    const sprint_smo2_auc = calcAUC(sprintObj, 'SmO2_raw');
    metrics[`${w}_sprint_smo2_auc`] = sprint_smo2_auc;
    metrics[`${w}_SmO2_AUC`] = sprint_smo2_auc;

    const desaturation_deficit_auc = calcRelativeAUC(sprintObj, 'SmO2_raw', pre_bout_baseline_smo2, 'deficit');
    metrics[`${w}_desaturation_deficit_auc`] = desaturation_deficit_auc;
    metrics[`${w}_SmO2_deficit_AUC`] = desaturation_deficit_auc;

    // --- 3. Reoxygenation Kinetics, Amplitude, Fraction, Area Modules ---
    if (recObj.length > 0) {
      const rStart = recObj[0].time;

      const reoxSlope30Obj = linearRegressionSlope(data, 'SmO2_smooth', smo2_nadir_time, smo2_nadir_time + 30);
      const reoxygenation_slope_30s = reoxSlope30Obj.slope;
      metrics[`${w}_reoxygenation_slope_30s`] = reoxygenation_slope_30s;

      const reoxSlope60Obj = linearRegressionSlope(data, 'SmO2_smooth', smo2_nadir_time, smo2_nadir_time + 60);
      const reoxygenation_slope_60s = reoxSlope60Obj.slope;
      const reoxygenation_slope_60s_r2 = reoxSlope60Obj.r2;
      metrics[`${w}_reoxygenation_slope_60s`] = reoxygenation_slope_60s;
      metrics[`${w}_SmO2_reoxy_slope`] = reoxygenation_slope_60s;
      metrics[`${w}_reoxygenation_slope_60s_r2`] = reoxygenation_slope_60s_r2;

      const reoxSlope120Obj = linearRegressionSlope(data, 'SmO2_smooth', smo2_nadir_time, smo2_nadir_time + 120);
      const reoxygenation_slope_120s = reoxSlope120Obj.slope;
      metrics[`${w}_reoxygenation_slope_120s`] = reoxygenation_slope_120s;

      const target_50_smo2 = smo2_nadir_5s + 0.5 * desaturation_amplitude;
      metrics[`${w}_target_50_smo2`] = target_50_smo2;

      const recPoints = data.filter(d => d.time >= smo2_nadir_time && d.time <= rEnd);
      let t50_time = NaN;
      for (const p of recPoints) {
        if (p.SmO2_raw >= target_50_smo2) {
          t50_time = p.time - smo2_nadir_time;
          break;
        }
      }
      metrics[`${w}_t50_reoxygenation`] = t50_time;
      metrics[`${w}_t50_within_60s`] = isNaN(t50_time) ? null : (t50_time <= 60 ? true : false);

      const sm30Data = data.filter(d => d.time >= smo2_nadir_time + 25 && d.time <= smo2_nadir_time + 30);
      const SmO2_30s = sm30Data.length > 0 ? sm30Data.reduce((sum, d) => sum + d.SmO2_raw, 0) / sm30Data.length : NaN;
      
      const sm60Data = data.filter(d => d.time >= smo2_nadir_time + 55 && d.time <= smo2_nadir_time + 60);
      const SmO2_60s = sm60Data.length > 0 ? sm60Data.reduce((sum, d) => sum + d.SmO2_raw, 0) / sm60Data.length : NaN;

      const sm120Data = data.filter(d => d.time >= smo2_nadir_time + 115 && d.time <= smo2_nadir_time + 120);
      const SmO2_120s = sm120Data.length > 0 ? sm120Data.reduce((sum, d) => sum + d.SmO2_raw, 0) / sm120Data.length : NaN;

      metrics[`${w}_recovery_smo2_30s`] = SmO2_30s;
      metrics[`${w}_recovery_smo2_60s`] = SmO2_60s;
      metrics[`${w}_recovery_smo2_120s`] = SmO2_120s;

      metrics[`${w}_SmO2_rec30`] = SmO2_30s;
      metrics[`${w}_SmO2_rec60`] = SmO2_60s;
      metrics[`${w}_SmO2_rec120`] = SmO2_120s;

      metrics[`${w}_reoxygenation_amplitude_30s`] = SmO2_30s - smo2_nadir_5s;
      metrics[`${w}_reoxygenation_amplitude_60s`] = SmO2_60s - smo2_nadir_5s;
      metrics[`${w}_reoxygenation_amplitude_120s`] = SmO2_120s - smo2_nadir_5s;

      metrics[`${w}_recovery_fraction_60s`] = safeDiv(SmO2_60s - smo2_nadir_5s, pre_bout_baseline_smo2 - smo2_nadir_5s) * 100;
      metrics[`${w}_recovery_fraction_120s`] = safeDiv(SmO2_120s - smo2_nadir_5s, pre_bout_baseline_smo2 - smo2_nadir_5s) * 100;
      metrics[`${w}_SmO2_recovery_percent`] = metrics[`${w}_recovery_fraction_60s`];

      const reoxAuc60Rows = data.filter(d => d.time >= smo2_nadir_time && d.time <= smo2_nadir_time + 60);
      const reoxygenation_auc_60s = calcRelativeAUC(reoxAuc60Rows, 'SmO2_raw', smo2_nadir_5s, 'excess');
      metrics[`${w}_reoxygenation_auc_60s`] = reoxygenation_auc_60s;

      const reoxAuc120Rows = data.filter(d => d.time >= smo2_nadir_time && d.time <= smo2_nadir_time + 120);
      const reoxygenation_auc_120s = calcRelativeAUC(reoxAuc120Rows, 'SmO2_raw', smo2_nadir_5s, 'excess');
      metrics[`${w}_reoxygenation_auc_120s`] = reoxygenation_auc_120s;

      // --- 4. Recovery Plateau Module ---
      const peakRecObj = get5sRollingNadirPeak('SmO2_raw', 'max', sEnd, rEnd);
      metrics[`${w}_peak_recovery_smo2_5s`] = peakRecObj.val;
      metrics[`${w}_peak_recovery_smo2_time`] = peakRecObj.time;
      metrics[`${w}_peak_recovery_smo2_time_abs`] = peakRecObj.time;
      metrics[`${w}_peak_recovery_time_from_recovery_onset`] = isNaN(peakRecObj.time) || isNaN(sEnd) ? NaN : (peakRecObj.time - sEnd);
      metrics[`${w}_SmO2_max_5s`] = peakRecObj.val;

      // --- 5. HHb / O2Hb / THb Modules ---
      const hhbPeakObj = get5sRollingNadirPeak('HHb_raw', 'max', sStart, sEnd + 10);
      const hhb_peak_5s = hhbPeakObj.val;
      const hhb_peak_time = hhbPeakObj.time;
      metrics[`${w}_hhb_peak_5s`] = hhb_peak_5s;
      metrics[`${w}_HHb_peak`] = hhb_peak_5s;

      const hhb_delta = hhb_peak_5s - pre_bout_baseline_hhb;
      metrics[`${w}_hhb_delta`] = hhb_delta;
      metrics[`${w}_HHb_delta`] = hhb_delta;

      const hhbSlopeObj = linearRegressionSlope(data, 'HHb_raw', sStart, hhb_peak_time);
      metrics[`${w}_hhb_slope`] = hhbSlopeObj.slope;
      metrics[`${w}_HHb_slope`] = hhbSlopeObj.slope;

      const hhbRecSlope60 = linearRegressionSlope(data, 'HHb_smooth', hhb_peak_time, hhb_peak_time + 60);
      metrics[`${w}_hhb_recovery_slope_60s`] = hhbRecSlope60.slope;
      metrics[`${w}_HHb_recovery_slope`] = hhbRecSlope60.slope;

      const o2hbNadirObj = get5sRollingNadirPeak('O2Hb_raw' as any, 'min', sStart, sEnd + 10);
      const o2hb_nadir_5s = o2hbNadirObj.val;
      const o2hb_nadir_time = o2hbNadirObj.time;
      metrics[`${w}_o2hb_nadir_5s`] = o2hb_nadir_5s;

      const o2hbRecSlope60 = linearRegressionSlope(data, 'O2Hb_smooth', o2hb_nadir_time, o2hb_nadir_time + 60);
      metrics[`${w}_o2hb_recovery_slope_60s`] = o2hbRecSlope60.slope;

      const thbMinMax = getMinMax(sprintObj, 'THb_raw', 'min');
      const thbMaxS = getMinMax(sprintObj, 'THb_raw', 'max');
      const thbMaxR = getMinMax(recObj, 'THb_raw', 'max');
      
      metrics[`${w}_THb_min`] = thbMinMax.val;
      metrics[`${w}_THb_max`] = thbMaxS.val;
      metrics[`${w}_THb_mean`] = getWindowMean(sprintObj, 'THb_raw', -Infinity, Infinity);
      metrics[`${w}_THb_end`] = getWindowMean(sprintObj, 'THb_raw', sEnd - 5, sEnd);
      metrics[`${w}_THb_delta_min`] = thbMinMax.val - pre_bout_baseline_thb;
      metrics[`${w}_THb_delta_max`] = thbMaxS.val - pre_bout_baseline_thb;
      metrics[`${w}_THb_range`] = thbMaxS.val - thbMinMax.val;
      metrics[`${w}_THb_slope`] = safeDiv(thbMinMax.val - pre_bout_baseline_thb, thbMinMax.time - sStart);
      metrics[`${w}_THb_AUC`] = calcAUC(sprintObj, 'THb_raw');
      metrics[`${w}_THb_change_AUC`] = calcRelativeAUC(sprintObj, 'THb_raw', pre_bout_baseline_thb, 'change');

      const thbPeakVal = Math.max(thbMaxS.val || -Infinity, thbMaxR.val || -Infinity);
      metrics[`${w}_thb_delta`] = isFinite(thbPeakVal) ? thbPeakVal - pre_bout_baseline_thb : NaN;

      const thb_auc = calcRelativeAUC([...sprintObj, ...recObj], 'THb_raw', pre_bout_baseline_thb, 'change');
      metrics[`${w}_thb_auc`] = thb_auc;

      // --- Heart Rate Module ---
      // 1. 基线 pre_bout_hr (W1：冲刺前10 s平均；W2–W4：冲刺前30 s平均)
      const pre_bout_hr = baseDf.length > 0 ? getWindowMean(baseDf, 'HR', -Infinity, Infinity) : NaN;
      metrics[`${w}_pre_bout_hr`] = pre_bout_hr;
      metrics[`${w}_HR_baseline`] = pre_bout_hr; // Backward compatibility

      // 2. 冲刺期平均HR (30 s Wingate期间HR平均值)
      const sprint_mean_hr = getWindowMean(sprintObj, 'HR', -Infinity, Infinity);
      metrics[`${w}_sprint_mean_hr`] = sprint_mean_hr;

      // 3. 冲刺末端HR (Wingate结束前最后5 s HR平均)
      const sprint_end_hr_5s = getWindowMean(sprintObj, 'HR', sEnd - 5, sEnd);
      metrics[`${w}_sprint_end_hr_5s`] = sprint_end_hr_5s;

      // 4. HR峰值 (Wingate开始至结束后60 s内最高连续5 s平均HR)
      const hrPeakObj = get5sRollingNadirPeak('HR', 'max', sStart, sEnd + 60);
      const hr_peak_5s = hrPeakObj.val;
      const hr_peak_time_raw = hrPeakObj.time;
      metrics[`${w}_hr_peak_5s`] = hr_peak_5s;
      metrics[`${w}_HR_peak`] = hr_peak_5s; // Backward compatibility

      // 5. HR峰值出现时间 (HR峰值相对于冲刺结束的时间)
      const hr_peak_time = !isNaN(hr_peak_time_raw) ? hr_peak_time_raw - sEnd : NaN;
      metrics[`${w}_hr_peak_time`] = hr_peak_time;

      // 6. HR上升幅度 (hr_peak_5s - pre_bout_hr)
      const hr_increase_amplitude = hr_peak_5s - pre_bout_hr;
      metrics[`${w}_hr_increase_amplitude`] = hr_increase_amplitude;

      // 7. HR上升速率 (从冲刺开始至HR峰值，对HR-时间做线性回归斜率)
      const hrRiseObj = linearRegressionSlope(data, 'HR', sStart, hr_peak_time_raw);
      metrics[`${w}_hr_rise_slope`] = hrRiseObj.slope;

      // 8. 固定时间点恢复HR
      const recovery_hr_30s = getWindowMean(data, 'HR', sEnd + 25, sEnd + 30);
      const recovery_hr_60s = getWindowMean(data, 'HR', sEnd + 55, sEnd + 60);
      const recovery_hr_120s = getWindowMean(data, 'HR', sEnd + 115, sEnd + 120);
      const recovery_hr_240s = getWindowMean(data, 'HR', sEnd + 235, sEnd + 240);

      metrics[`${w}_recovery_hr_30s`] = recovery_hr_30s;
      metrics[`${w}_recovery_hr_60s`] = recovery_hr_60s;
      metrics[`${w}_recovery_hr_120s`] = recovery_hr_120s;
      metrics[`${w}_recovery_hr_240s`] = recovery_hr_240s;

      metrics[`${w}_HR_rec30`] = recovery_hr_30s; // Backward compatibility
      metrics[`${w}_HR_rec60`] = recovery_hr_60s; // Backward compatibility
      metrics[`${w}_HR_rec120`] = recovery_hr_120s; // Backward compatibility

      // 9. 心率恢复量 (HRR60 / HRR120 / HRR240)
      const hrr_60s = hr_peak_5s - recovery_hr_60s;
      const hrr_120s = hr_peak_5s - recovery_hr_120s;
      const hrr_240s = hr_peak_5s - recovery_hr_240s;

      metrics[`${w}_hrr_60s`] = hrr_60s;
      metrics[`${w}_hrr_120s`] = hrr_120s;
      metrics[`${w}_hrr_240s`] = hrr_240s;

      // 10. HR恢复百分比 (hrr_fraction_60s / hrr_fraction_120s)
      const hrr_fraction_60s = safeDiv(hr_peak_5s - recovery_hr_60s, hr_peak_5s - pre_bout_hr) * 100;
      const hrr_fraction_120s = safeDiv(hr_peak_5s - recovery_hr_120s, hr_peak_5s - pre_bout_hr) * 100;

      metrics[`${w}_hrr_fraction_60s`] = hrr_fraction_60s;
      metrics[`${w}_hrr_fraction_120s`] = hrr_fraction_120s;

      // 11. HR恢复斜率0–120 s (从HR峰值后至120 s，对HR-时间做线性回归斜率)
      const hrRecSlopeObj = linearRegressionSlope(data, 'HR', hr_peak_time_raw, sEnd + 120);
      metrics[`${w}_hr_recovery_slope_120s`] = hrRecSlopeObj.slope;

      // 12. Final recovery for the last bout
      if (i === numBouts) {
        const getRecoveryHrOrLast = (targetSec: number) => {
          let val = getWindowMean(data, 'HR', sEnd + targetSec - 5, sEnd + targetSec);
          if (isNaN(val)) {
            const afterSprintData = data.filter(d => d.time >= sEnd && !isNaN(d.HR));
            if (afterSprintData.length > 0) {
              const lastTime = afterSprintData[afterSprintData.length - 1].time;
              const last5sData = afterSprintData.filter(d => d.time >= lastTime - 5 && d.time <= lastTime);
              if (last5sData.length > 0) {
                val = last5sData.reduce((sum, d) => sum + d.HR, 0) / last5sData.length;
              }
            }
          }
          return val;
        };

        const final_recovery_hr_3min = getRecoveryHrOrLast(180);
        const final_recovery_hr_5min = getRecoveryHrOrLast(300);
        const final_recovery_hr_10min = getRecoveryHrOrLast(600);

        metrics[`final_recovery_hr_3min`] = final_recovery_hr_3min;
        metrics[`final_recovery_hr_5min`] = final_recovery_hr_5min;
        metrics[`final_recovery_hr_10min`] = final_recovery_hr_10min;
        metrics[`${w}_final_recovery_hr_3min`] = final_recovery_hr_3min;
        metrics[`${w}_final_recovery_hr_5min`] = final_recovery_hr_5min;
        metrics[`${w}_final_recovery_hr_10min`] = final_recovery_hr_10min;

        const final_hrr_600s = isNaN(hr_peak_5s) || isNaN(final_recovery_hr_10min) ? NaN : (hr_peak_5s - final_recovery_hr_10min);
        metrics[`final_hrr_600s`] = final_hrr_600s;
        metrics[`${w}_final_hrr_600s`] = final_hrr_600s;
      }

      if (i < numBouts) {
        const nextSprint = segments[`W${i+1}_sprint`] || [];
        if (nextSprint.length > 0) {
          const nStart = nextSprint[0].time;
          const preNext = recObj.filter(x => x.time >= nStart - 10 && x.time <= nStart);
          metrics[`${w}_SmO2_pre_next`] = getWindowMean(preNext, 'SmO2_raw', -Infinity, Infinity);
          metrics[`${w}_HHb_pre_next`] = getWindowMean(preNext, 'HHb_raw', -Infinity, Infinity);
          metrics[`${w}_THb_pre_next`] = getWindowMean(preNext, 'THb_raw', -Infinity, Infinity);
          metrics[`${w}_HR_pre_next`] = getWindowMean(preNext, 'HR', -Infinity, Infinity);
        }
      }

      // Collect lists for averages & trends
      if (!isNaN(smo2_nadir_5s)) sprintMins5s.push(smo2_nadir_5s);
      if (!isNaN(desaturation_amplitude)) desatAmps.push(desaturation_amplitude);
      if (!isNaN(desaturation_slope)) desatSlopes.push(desaturation_slope);
      if (!isNaN(reoxygenation_slope_30s)) reoxSlopes30s.push(reoxygenation_slope_30s);
      if (!isNaN(reoxygenation_slope_60s)) reoxSlopes60s.push(reoxygenation_slope_60s);
      if (!isNaN(reoxygenation_slope_120s)) reoxSlopes120s.push(reoxygenation_slope_120s);
      if (!isNaN(t50_time)) t50Vals.push(t50_time);
      if (!isNaN(metrics[`${w}_recovery_fraction_60s`])) recFracs60s.push(metrics[`${w}_recovery_fraction_60s`]);
      if (!isNaN(reoxygenation_auc_60s)) reoxAucs60s.push(reoxygenation_auc_60s);
      if (!isNaN(peakRecObj.val)) peakRecs5s.push(peakRecObj.val);

      if (!isNaN(hr_peak_5s)) hrPeaks5s.push(hr_peak_5s);
      if (!isNaN(hr_increase_amplitude)) hrIncreases.push(hr_increase_amplitude);
      if (!isNaN(hrr_60s)) hrr60sList.push(hrr_60s);
      if (!isNaN(hrr_120s)) hrr120sList.push(hrr_120s);
      if (!isNaN(hrr_240s)) hrr240sList.push(hrr_240s);
      if (!isNaN(hrr_fraction_60s)) hrrFractions60s.push(hrr_fraction_60s);
      if (!isNaN(hrr_fraction_120s)) hrrFractions120s.push(hrr_fraction_120s);
      if (!isNaN(hrRecSlopeObj.slope)) hrRecoverySlopes120s.push(hrRecSlopeObj.slope);
    }
  }

  // --- Baseline Module ---
  const w1SprintObj = segments['W1_sprint'] || [];
  let initial_baseline_smo2 = NaN;
  if (w1SprintObj.length > 0) {
    const s1Start = w1SprintObj[0].time;
    const prep10sData = data.filter(d => d.time >= s1Start - 10 && d.time <= s1Start);
    if (prep10sData.length > 0) {
      initial_baseline_smo2 = prep10sData.reduce((acc, d) => acc + d.SmO2_raw, 0) / prep10sData.length;
    }
  }
  metrics['initial_baseline_smo2'] = initial_baseline_smo2;
  metrics['overall_baseline_SmO2'] = initial_baseline_smo2;

  // --- Module 10: Four-time Average Indicators ---
  metrics['mean_smo2_nadir_5s'] = sprintMins5s.length > 0 ? sprintMins5s.reduce((a, b) => a + b, 0) / sprintMins5s.length : NaN;
  metrics['mean_desaturation_amplitude'] = desatAmps.length > 0 ? desatAmps.reduce((a, b) => a + b, 0) / desatAmps.length : NaN;
  metrics['mean_desaturation_slope'] = desatSlopes.length > 0 ? desatSlopes.reduce((a, b) => a + b, 0) / desatSlopes.length : NaN;
  metrics['mean_reoxygenation_slope_30s'] = reoxSlopes30s.length > 0 ? reoxSlopes30s.reduce((a, b) => a + b, 0) / reoxSlopes30s.length : NaN;
  metrics['mean_reoxygenation_slope_60s'] = reoxSlopes60s.length > 0 ? reoxSlopes60s.reduce((a, b) => a + b, 0) / reoxSlopes60s.length : NaN;
  metrics['mean_reoxygenation_slope_120s'] = reoxSlopes120s.length > 0 ? reoxSlopes120s.reduce((a, b) => a + b, 0) / reoxSlopes120s.length : NaN;
  metrics['mean_t50_reoxygenation'] = t50Vals.length > 0 ? t50Vals.reduce((a, b) => a + b, 0) / t50Vals.length : NaN;
  metrics['mean_recovery_fraction_60s'] = recFracs60s.length > 0 ? recFracs60s.reduce((a, b) => a + b, 0) / recFracs60s.length : NaN;
  metrics['mean_reoxygenation_auc_60s'] = reoxAucs60s.length > 0 ? reoxAucs60s.reduce((a, b) => a + b, 0) / reoxAucs60s.length : NaN;
  metrics['mean_peak_recovery_smo2_5s'] = peakRecs5s.length > 0 ? peakRecs5s.reduce((a, b) => a + b, 0) / peakRecs5s.length : NaN;
  
  metrics['reox_slope_60s_cv'] = calculateCV(reoxSlopes60s);

  // Heart Rate Averages
  metrics['mean_hr_peak_5s'] = hrPeaks5s.length > 0 ? hrPeaks5s.reduce((a, b) => a + b, 0) / hrPeaks5s.length : NaN;
  metrics['mean_hr_increase_amplitude'] = hrIncreases.length > 0 ? hrIncreases.reduce((a, b) => a + b, 0) / hrIncreases.length : NaN;
  metrics['mean_hrr_60s'] = hrr60sList.length > 0 ? hrr60sList.reduce((a, b) => a + b, 0) / hrr60sList.length : NaN;
  metrics['mean_hrr_120s'] = hrr120sList.length > 0 ? hrr120sList.reduce((a, b) => a + b, 0) / hrr120sList.length : NaN;
  metrics['mean_hrr_240s'] = hrr240sList.length > 0 ? hrr240sList.reduce((a, b) => a + b, 0) / hrr240sList.length : NaN;
  metrics['mean_hrr_fraction_60s'] = hrrFractions60s.length > 0 ? hrrFractions60s.reduce((a, b) => a + b, 0) / hrrFractions60s.length : NaN;
  metrics['mean_hrr_fraction_120s'] = hrrFractions120s.length > 0 ? hrrFractions120s.reduce((a, b) => a + b, 0) / hrrFractions120s.length : NaN;

  // Backward compatibility keys for averages
  metrics['overall_avg_sprint_min_5s'] = metrics['mean_smo2_nadir_5s'];
  metrics['overall_avg_recovery_max_5s'] = metrics['mean_peak_recovery_smo2_5s'];
  metrics['overall_avg_recovery_rate_5s'] = metrics['mean_reoxygenation_slope_60s'];

  // --- Module 11: Four-time Trend Indicators ---
  metrics['smo2_nadir_trend'] = calculateTrendSlope(sprintMins5s);
  metrics['desaturation_amplitude_trend'] = calculateTrendSlope(desatAmps);
  metrics['reoxygenation_slope_60s_trend'] = calculateTrendSlope(reoxSlopes60s);
  metrics['reoxygenation_slope_120s_trend'] = calculateTrendSlope(reoxSlopes120s);
  metrics['t50_reoxygenation_trend'] = calculateTrendSlope(t50Vals);
  metrics['reoxygenation_auc_60s_trend'] = calculateTrendSlope(reoxAucs60s);
  metrics['recovery_fraction_60s_trend'] = calculateTrendSlope(recFracs60s);

  // Exact names requested by user
  metrics['slope_smo2_nadir_5s'] = metrics['smo2_nadir_trend'];
  metrics['slope_desaturation_amplitude'] = metrics['desaturation_amplitude_trend'];
  metrics['slope_reoxygenation_slope_60s'] = metrics['reoxygenation_slope_60s_trend'];
  metrics['slope_t50_reoxygenation'] = metrics['t50_reoxygenation_trend'];
  metrics['slope_recovery_fraction_60s'] = metrics['recovery_fraction_60s_trend'];

  // Heart Rate Trends
  metrics['hr_peak_trend'] = calculateTrendSlope(hrPeaks5s);
  metrics['hr_increase_trend'] = calculateTrendSlope(hrIncreases);
  metrics['hrr_60s_trend'] = calculateTrendSlope(hrr60sList);
  metrics['hrr_120s_trend'] = calculateTrendSlope(hrr120sList);
  metrics['hr_recovery_slope_120s_trend'] = calculateTrendSlope(hrRecoverySlopes120s);

  log.Warning = log.Warning.join(';');
  return { metrics, qc, log, data, segments };

  function detectNirsSprints(arr: DataRow[], nBouts: number, is6s: boolean, sprintDur: number, recDur: number): Segments | null {
    if (arr.length < 20) return null;
    const minSpacing = Math.max(10, sprintDur + Math.min(recDur * 0.4, 12)); // minimum seconds between sprint onsets

    const minima: { time: number; val: number; drop: number }[] = [];
    for (let i = 5; i < arr.length - 5; i++) {
      const row = arr[i];
      const t = row.time;
      const win = arr.filter(d => d.time >= t - 3 && d.time <= t + 3);
      const minVal = Math.min(...win.map(d => d.SmO2_smooth || d.SmO2_raw));
      if (Math.abs((row.SmO2_smooth || row.SmO2_raw) - minVal) < 1e-4) {
        const preWin = arr.filter(d => d.time >= t - Math.max(10, sprintDur + 4) && d.time <= t - 2);
        if (preWin.length > 0) {
          const preAvg = preWin.reduce((sum, d) => sum + (d.SmO2_smooth || d.SmO2_raw), 0) / preWin.length;
          const drop = preAvg - minVal;
          if (drop >= 1.2) {
            minima.push({ time: t, val: minVal, drop });
          }
        }
      }
    }

    if (minima.length === 0) return null;

    minima.sort((a, b) => b.drop - a.drop);
    const selectedNadirTimes: number[] = [];

    for (const m of minima) {
      if (!selectedNadirTimes.some(t => Math.abs(t - m.time) < minSpacing)) {
        selectedNadirTimes.push(m.time);
        if (selectedNadirTimes.length >= nBouts) break;
      }
    }

    selectedNadirTimes.sort((a, b) => a - b);
    if (selectedNadirTimes.length < Math.min(nBouts, 3)) return null;

    const onsets: number[] = [];
    for (const nadirT of selectedNadirTimes) {
      const preRows = arr.filter(d => d.time >= nadirT - Math.max(8, sprintDur + 2) && d.time <= nadirT);
      let bestOnset = nadirT - sprintDur;
      let maxDiff = -Infinity;
      
      for (let k = 0; k < preRows.length; k++) {
        const rowSm = preRows[k].SmO2_smooth || preRows[k].SmO2_raw;
        const nadirRow = arr.find(d => Math.abs(d.time - nadirT) < 0.5);
        const nadirSm = nadirRow ? (nadirRow.SmO2_smooth || nadirRow.SmO2_raw) : 0;
        const diff = rowSm - nadirSm;
        if (diff > maxDiff) {
          maxDiff = diff;
          bestOnset = preRows[k].time;
        }
      }
      onsets.push(bestOnset);
    }

    const res: Segments = {};
    const t1 = onsets[0];
    res['Prep'] = arr.filter(d => d.time < t1);

    for (let i = 0; i < onsets.length; i++) {
      const sStart = onsets[i];
      const sEnd = sStart + sprintDur;
      const nextStart = i < onsets.length - 1 ? onsets[i + 1] : sEnd + recDur;
      res[`W${i+1}_sprint`] = arr.filter(d => d.time >= sStart && d.time < sEnd);
      res[`W${i+1}_recovery`] = arr.filter(d => d.time >= sEnd && d.time < nextStart);
    }

    return res;
  }

  function fallback(arr: DataRow[], nBouts: number, is6s: boolean, sprintDur: number, recDur: number) {
    if (arr.length === 0) return {};
    const t0 = arr[0].time;
    
    // Find first time where SmO2 drops by > 2% relative to initial 10s average
    const init10s = arr.filter(d => (d.time - t0) <= 10);
    const initAvg = init10s.length > 0 ? init10s.reduce((sum, d) => sum + (d.SmO2_smooth || d.SmO2_raw), 0) / init10s.length : 70;
    
    let firstDropTime = t0 + 10;
    const dropRow = arr.find(d => (d.time - t0) >= 5 && (initAvg - (d.SmO2_smooth || d.SmO2_raw)) >= 2.0);
    if (dropRow) {
      firstDropTime = Math.max(t0 + 5, dropRow.time - 3);
    }

    const res: Record<string, DataRow[]> = {};
    res['Prep'] = arr.filter(d => d.time < firstDropTime);
    let tCurr = firstDropTime;
    for (let i = 1; i <= nBouts; i++) {
      const sEnd = tCurr + sprintDur;
      const rEnd = i === nBouts ? Infinity : sEnd + recDur;
      res[`W${i}_sprint`] = arr.filter(d => d.time >= tCurr && d.time < sEnd);
      res[`W${i}_recovery`] = arr.filter(d => d.time >= sEnd && d.time < rEnd);
      tCurr = rEnd;
    }
    return res;
  }
}
