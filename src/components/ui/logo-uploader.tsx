'use client';

import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { getInitials, getSafeLogoSrc } from '@/lib/branding/logo';

interface LogoUploaderProps {
  value: string | null;
  onChange: (nextLogoDataUrl: string | null) => void;
  fallbackName?: string;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  compact?: boolean;
}

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

function readFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error('Arquivo inválido. Use PNG, JPG ou WEBP.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function resizeLogoImage(img: HTMLImageElement): string {
  const maxW = 360;
  const maxH = 180;
  const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
  const width = Math.max(1, Math.round(img.naturalWidth * ratio));
  const height = Math.max(1, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador sem suporte a processamento de imagem.');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const webp = canvas.toDataURL('image/webp', 0.9);
  if (webp.startsWith('data:image/webp') && webp.length <= 320_000) {
    return webp;
  }

  const png = canvas.toDataURL('image/png');
  if (png.length <= 320_000) {
    return png;
  }

  const jpeg = canvas.toDataURL('image/jpeg', 0.86);
  if (jpeg.length <= 320_000) {
    return jpeg;
  }

  throw new Error(
    'Não foi possível otimizar o logotipo abaixo do limite de 250 KB. Tente uma imagem menor.'
  );
}

export default function LogoUploader({
  value,
  onChange,
  fallbackName = 'Clínica',
  label = 'Logotipo',
  helperText = 'PNG, JPG ou WEBP. Exibido no painel, agenda e cabeçalho de prontuários impressos.',
  disabled = false,
  compact = false,
}: LogoUploaderProps) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeSrc = getSafeLogoSrc(value);
  const initials = getInitials(fallbackName);

  async function processFile(file: File | null | undefined) {
    if (!file || disabled) return;
    setError(null);

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Formato não aceito. Envie uma imagem PNG, JPG ou WEBP.');
      return;
    }

    if (file.size > MAX_SOURCE_BYTES) {
      setError('Arquivo muito grande. Selecione uma imagem de até 5 MB.');
      return;
    }

    setProcessing(true);
    try {
      const img = await readFileAsImage(file);
      const optimized = resizeLogoImage(img);
      onChange(optimized);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao processar a imagem selecionada.'
      );
    } finally {
      setProcessing(false);
      if (fileRef.current) {
        fileRef.current.value = '';
      }
    }
  }

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-slate-700"
      >
        {label}
      </label>

      <div
        onDragOver={(e) => {
          if (disabled) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (disabled) return;
          void processFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex flex-col gap-4 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center ${
          dragging
            ? 'border-emerald-500 bg-emerald-50/50'
            : 'border-slate-200 bg-slate-50/60'
        } ${compact ? 'p-3' : 'p-4'}`}
      >
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white ${
            compact ? 'h-16 w-24 p-1.5' : 'h-20 w-32 p-2'
          }`}
        >
          {safeSrc ? (
            <img
              src={safeSrc}
              alt={`Logo de ${fallbackName}`}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 text-slate-400">
              <span className="font-mono text-sm font-bold tracking-tight text-slate-600">
                {initials}
              </span>
              <span className="text-[10px] text-slate-400">Sem logo</span>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs leading-relaxed text-slate-600">{helperText}</p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled || processing}
              onChange={(e) => void processFile(e.target.files?.[0])}
              className="sr-only"
            />
            <button
              type="button"
              disabled={disabled || processing}
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {safeSrc ? (
                <>
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {processing ? 'Otimizando...' : 'Trocar logo'}
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {processing ? 'Otimizando...' : 'Enviar logo'}
                </>
              )}
            </button>

            {safeSrc && !disabled && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onChange(null);
                }}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:border-rose-200 hover:bg-rose-50 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remover
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
