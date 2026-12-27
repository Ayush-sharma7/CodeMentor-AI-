// Public policy details. Build-time overrides must contain only public information.
export const legalInfo = {
  operator: (import.meta.env.VITE_LEGAL_OPERATOR || '').trim() || 'CodeMentor AI',
  contactEmail: (import.meta.env.VITE_LEGAL_CONTACT_EMAIL || '').trim() || 'ayushhsharmaa7@gmail.com',
  retention: (import.meta.env.VITE_LEGAL_RETENTION || '').trim() || 'Account and learning records are kept while your account exists. Deleting your account removes associated learning records. Feedback may be retained without its account identifier. Backup and feedback deletion timelines have not been published.',
  governingLaw: (import.meta.env.VITE_LEGAL_GOVERNING_LAW || '').trim() || 'These terms are subject to applicable law. No exclusive governing jurisdiction is designated. Mandatory rights under applicable law remain unaffected.',
  effectiveDate: (import.meta.env.VITE_LEGAL_EFFECTIVE_DATE || '').trim() || '27 December 2026',
}
