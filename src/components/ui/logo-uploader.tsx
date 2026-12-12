'use client';

import { ImagePlus, Loader2, Trash2, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { getInitials, getSafeLogoSrc } from '@/lib/branding/logo';

interface LogoUploaderProps {
  value: string | null;
  onChange: (nextLogoDataUrl: string | null) => void | Promise<void>;
  fallbackName?: string;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  saving?: boolean;
  compact?: boolean;
}

const ACCEPTED_EXT_REGEX = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = 420_000;

function readFileAsImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(
          new Error(
            'Não foi possível decodificar esta imagem. Tente um arquivo PNG, JPG ou WEBP.'
          )
        );
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function resizeLogoImage(img: HTMLImageElement): string {
  const naturalW = img.naturalWidth || img.width || 360;
  const naturalH = img.naturalHeight || img.height || 180;
  const dimensionSteps = [
    { maxW: 400, maxH: 220 },
    { maxW: 320, maxH: 180 },
    { maxW: 240, maxH: 140 },
  ];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador sem suporte a processamento de imagem.');
  }

  for (const step of dimensionSteps) {
    const ratio = Math.min(step.maxW / naturalW, step.maxH / naturalH, 1);
    const width = Math.max(1, Math.round(naturalW * ratio));
    const height = Math.max(1, Math.round(naturalH * ratio));

    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of [0.9, 0.8, 0.7]) {
      const webp = canvas.toDataURL('image/webp', q);
      if (webp.startsWith('data:image/webp') && webp.length <= MAX_DATA_URL_LENGTH) {
        return webp;
      }
    }

    const png = canvas.toDataURL('image/png');
    if (png.length <= MAX_DATA_URL_LENGTH) {
      return png;
    }

    // Paint white background before JPEG export so transparent PNGs/SVGs don't turn black
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    for (const q of [0.88, 0.78, 0.66]) {
      const jpeg = canvas.toDataURL('image/jpeg', q);
      if (jpeg.length <= MAX_DATA_URL_LENGTH) {
        return jpeg;
      }
    }
  }

  throw new Error(
    'Não foi possível otimizar a imagem abaixo de 300 KB. Tente um arquivo menor.'
  );
}

export default function LogoUploader({
  value,
  onChange,
  fallbackName = 'Clínica',
  label = 'Logotipo ou foto',
  helperText = 'PNG, JPG ou WEBP. Exibido no painel, agenda e cabeçalho de documentos impressos.',
  disabled = false,
  saving = false,
  compact = false,
}: LogoUploaderProps) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeSrc = getSafeLogoSrc(value);
  const initials = getInitials(fallbackName);
  const busy = disabled || processing || saving;

  async function processFile(file: File | null | undefined) {
    if (!file || busy) return;
    setError(null);

    const hasImageMime = file.type.startsWith('image/');
    const hasImageExt = ACCEPTED_EXT_REGEX.test(file.name);
    if (!hasImageMime && !hasImageExt) {
      setError('Formato não aceito. Envie uma imagem PNG, JPG ou WEBP.');
      return;
    }

    if (file.size > MAX_SOURCE_BYTES) {
      setError('Arquivo muito grande. Selecione uma imagem de até 8 MB.');
      return;
    }

    setProcessing(true);
    try {
      const img = await readFileAsImage(file);
      const optimized = resizeLogoImage(img);
      await onChange(optimized);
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
          if (busy) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (busy) return;
          void processFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex flex-col gap-4 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center ${
          dragging
            ? 'border-emerald-500 bg-emerald-50/50'
            : 'border-slate-200 bg-slate-50/60'
        } ${compact ? 'p-3' : 'p-4'}`}
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          title={safeSrc ? 'Clique para trocar a imagem' : 'Clique para enviar uma imagem'}
          className={`group relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white transition hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 ${
            compact ? 'h-16 w-24 p-1.5' : 'h-20 w-32 p-2'
          }`}
        >
          {safeSrc ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={safeSrc}
              alt={`Imagem de ${fallbackName}`}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 text-slate-400">
              <span className="font-mono text-sm font-bold tracking-tight text-slate-600">
                {initials}
              </span>
              <span className="text-[10px] text-slate-400">Sem imagem</span>
            </div>
          )}
          {!busy && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-900/75 py-0.5 text-center text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
              {safeSrc ? 'Alterar' : 'Enviar'}
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs leading-relaxed text-slate-600">{helperText}</p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/*"
              disabled={busy}
              onChange={(e) => void processFile(e.target.files?.[0])}
              className="sr-only"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {processing || saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {saving ? 'Salvando...' : 'Otimizando...'}
                </>
              ) : safeSrc ? (
                <>
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Trocar imagem
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Enviar imagem
                </>
              )}
            </button>

            {safeSrc && !disabled && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  void onChange(null);
                }}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap"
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
