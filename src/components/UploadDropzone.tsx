import React, { useRef } from 'react';
import { UploadCloud } from 'lucide-react';
import { cn } from '../lib/utils';

interface Props {
  onFilesAdded: (files: File[]) => void;
  className?: string;
}

export function UploadDropzone({ onFilesAdded, className }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesAdded(Array.from(e.dataTransfer.files));
    }
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      className={cn(
        "cursor-pointer border-2 border-dashed border-indigo-200/80 bg-white/40 backdrop-blur-md rounded-2xl p-6 flex flex-col items-center justify-center gap-3 hover:bg-indigo-50/50 hover:border-indigo-400 transition-all duration-300 shadow-sm hover:shadow-md group",
        className
      )}
    >
      <input 
        type="file" 
        multiple 
        accept=".csv,.xlsx,.xls" 
        className="hidden" 
        ref={fileInputRef} 
        onChange={(e) => {
          if (e.target.files) onFilesAdded(Array.from(e.target.files));
        }} 
      />
      <div className="bg-gradient-to-br from-indigo-500 to-purple-600 p-3 rounded-2xl shadow-md text-white group-hover:scale-110 transition-transform duration-300">
        <UploadCloud size={22} />
      </div>
      <div className="text-center">
        <p className="text-slate-900 text-sm font-semibold tracking-tight">点击或拖拽 CSV / Excel (.xlsx) 文件上传</p>
        <p className="text-xs text-slate-500 mt-0.5">支持 Train.Red NIRS 数据 (CSV / Excel) 批量导入</p>
      </div>
    </div>
  );
}

