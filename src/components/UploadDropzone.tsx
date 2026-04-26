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
        "cursor-pointer border-2 border-dashed border-gray-300 bg-gray-50 rounded-xl p-8 flex flex-col items-center justify-center gap-4 hover:bg-gray-100 hover:border-gray-400 transition-colors",
        className
      )}
    >
      <input 
        type="file" 
        multiple 
        accept=".csv" 
        className="hidden" 
        ref={fileInputRef} 
        onChange={(e) => {
          if (e.target.files) onFilesAdded(Array.from(e.target.files));
        }} 
      />
      <div className="bg-white p-3 rounded-full shadow-sm">
        <UploadCloud size={24} className="text-blue-500" />
      </div>
      <div className="text-center">
        <p className="text-gray-900 font-medium tracking-tight">Click or drag CSV files here</p>
        <p className="text-sm text-gray-500 mt-1">Train.Red muscle oxygen data</p>
      </div>
    </div>
  );
}
