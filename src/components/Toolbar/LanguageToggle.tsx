import React from 'react'
import { useEditorStore } from '../../store/useEditorStore'

const NorwayFlag: React.FC<{ className?: string }> = ({ className = 'w-4 h-3' }) => (
  <svg viewBox="0 0 22 16" className={`${className} rounded-[2px] shrink-0 shadow-sm`} aria-hidden="true">
    <rect width="22" height="16" fill="#BA0C2F" />
    <rect x="6" width="4" height="16" fill="#FFFFFF" />
    <rect y="6" width="22" height="4" fill="#FFFFFF" />
    <rect x="7" width="2" height="16" fill="#00205B" />
    <rect y="7" width="22" height="2" fill="#00205B" />
  </svg>
)

const UKFlag: React.FC<{ className?: string }> = ({ className = 'w-4 h-3' }) => (
  <svg viewBox="0 0 60 36" className={`${className} rounded-[2px] shrink-0 shadow-sm`} aria-hidden="true">
    <rect width="60" height="36" fill="#012169" />
    <path d="M0,0 L60,36 M60,0 L0,36" stroke="#FFFFFF" strokeWidth="7" />
    <path d="M0,0 L60,36 M60,0 L0,36" stroke="#C8102E" strokeWidth="3" />
    <path d="M30,0 V36 M0,18 H60" stroke="#FFFFFF" strokeWidth="12" />
    <path d="M30,0 V36 M0,18 H60" stroke="#C8102E" strokeWidth="7" />
  </svg>
)

interface LanguageToggleProps {
  className?: string
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({ className = '' }) => {
  const lang = useEditorStore((s) => s.settings.language)
  const updateSettings = useEditorStore((s) => s.updateSettings)

  return (
    <button
      type="button"
      onClick={() => updateSettings({ language: lang === 'en' ? 'no' : 'en' })}
      title={lang === 'en' ? 'Switch to Norwegian (Bytt til norsk)' : 'Bytt til engelsk (Switch to English)'}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-slate-100 transition shrink-0 ${className}`}
    >
      {lang === 'no' ? <NorwayFlag /> : <UKFlag />}
      <span>{lang === 'no' ? 'NO' : 'EN'}</span>
    </button>
  )
}
