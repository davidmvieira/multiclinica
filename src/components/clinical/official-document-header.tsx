'use client';

import { ShieldCheck } from 'lucide-react';

import { getSafeLogoSrc } from '@/lib/branding/logo';
import {
  CLINICAL_NORMATIVE_BASIS,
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
  normativeBasis = CLINICAL_NORMATIVE_BASIS,
  stampTitle,
  stampDetails = [],
  className = '',
}: OfficialDocumentHeaderProps) {
  const logoSrc =
    getSafeLogoSrc(organizationLogoUrl) ?? getSafeLogoSrc(fallbackLogoUrl);

  return (
    <header className={`border-b-2 border-slate-900 pb-4 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          {logoSrc && (
            <div className="flex h-14 max-w-[140px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5 print:border-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoSrc}
                alt={`Logotipo ${organizationName}`}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          )}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              {eyebrow}
            </p>
            <h1 className="mt-0.5 text-xl font-bold text-slate-900">
              {organizationName}
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              {normativeBasis.join(' · ')}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right font-mono text-[11px] text-slate-700 tabular-nums">
          <p className="font-bold text-slate-900">{stampTitle}</p>
          {stampDetails.map((line, idx) => (
            <p key={idx}>{line}</p>
          ))}
        </div>
      </div>
    </header>
  );
}

interface OfficialDocumentFooterProps {
  notice?: string;
  className?: string;
}

export function OfficialDocumentFooter({
  notice = DEFAULT_CLINICAL_LGPD_NOTICE,
  className = '',
}: OfficialDocumentFooterProps) {
  return (
    <footer
      className={`flex items-start gap-2 border-t border-slate-200 pt-4 text-[11px] text-slate-600 ${className}`}
    >
      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      <div>
        <p className="font-semibold text-slate-800">
          Termo de Autenticidade, Imutabilidade e Conformidade LGPD
        </p>
        <p className="mt-0.5">{notice}</p>
      </div>
    </footer>
  );
}
