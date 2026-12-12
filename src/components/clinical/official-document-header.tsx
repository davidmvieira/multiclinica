'use client';

import { ShieldCheck } from 'lucide-react';

import { getSafeLogoSrc } from '@/lib/branding/logo';
import {
  CLINICAL_NORMATIVE_SHORT,
  compactNormativeBasis,
  DEFAULT_CLINICAL_LGPD_NOTICE,
} from '@/lib/clinical/print-template';

interface OfficialDocumentHeaderProps {
  eyebrow: string;
  organizationName: string;
  organizationLogoUrl?: string | null;
  fallbackLogoUrl?: string | null;
  normativeBasis?: readonly string[];
  stampTitle: string;
  stampDetails?: string[];
  className?: string;
}

export function OfficialDocumentHeader({
  eyebrow,
  organizationName,
  organizationLogoUrl,
  fallbackLogoUrl,
  normativeBasis = CLINICAL_NORMATIVE_SHORT,
  stampTitle,
  stampDetails = [],
  className = '',
}: OfficialDocumentHeaderProps) {
  const logoSrc =
    getSafeLogoSrc(organizationLogoUrl) ?? getSafeLogoSrc(fallbackLogoUrl);
  const compactNorms = compactNormativeBasis(normativeBasis);

  return (
    <header
      className={`border-t-[3px] border-t-emerald-800 border-b-[1.5px] border-b-slate-900 pt-3 pb-3.5 ${className}`}
    >
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          {logoSrc && (
            <div className="flex h-13 max-w-[136px] shrink-0 items-center justify-center overflow-hidden bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoSrc}
                alt={`Logotipo ${organizationName}`}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-800">
              {eyebrow}
            </p>
            <h1 className="mt-0.5 text-lg font-bold tracking-tight text-slate-950 leading-tight sm:text-xl">
              {organizationName}
            </h1>
            <p className="mt-1 text-[10.5px] font-medium text-slate-600">
              {compactNorms.join(' · ')}
            </p>
          </div>
        </div>

        <div className="shrink-0 border-l border-slate-300 pl-4 text-right font-mono text-[10px] leading-relaxed text-slate-600 tabular-nums">
          <p className="text-[10.5px] font-bold text-slate-950">{stampTitle}</p>
          {stampDetails.map((line, idx) => (
            <p key={idx} className="whitespace-nowrap">
              {line}
            </p>
          ))}
        </div>
      </div>
    </header>
  );
}

interface OfficialDocumentFooterProps {
  notice?: string;
  signerName?: string | null;
  signerCouncil?: string | null;
  signerStamp?: string | null;
  className?: string;
}

export function OfficialDocumentFooter({
  notice = DEFAULT_CLINICAL_LGPD_NOTICE,
  signerName,
  signerCouncil,
  signerStamp,
  className = '',
}: OfficialDocumentFooterProps) {
  return (
    <div className={`space-y-5 pt-2 print-avoid-break ${className}`}>
      {signerName && (
        <div className="flex justify-end pt-4">
          <div className="w-72 text-center">
            <div className="border-t border-slate-900 pt-1.5 text-xs font-bold text-slate-950">
              {signerName}
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
              {signerCouncil || 'Registro profissional não informado'}
              {signerStamp ? ` · ${signerStamp}` : ''}
            </p>
          </div>
        </div>
      )}

      <footer className="flex items-start gap-2.5 border-t border-slate-300 pt-3 text-[10px] leading-relaxed text-slate-600">
        <ShieldCheck
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800"
          aria-hidden="true"
        />
        <div>
          <p className="font-bold uppercase tracking-wider text-slate-900">
            Termo de Autenticidade, Imutabilidade e Conformidade LGPD
          </p>
          <p className="mt-0.5">{notice}</p>
        </div>
      </footer>
    </div>
  );
}
