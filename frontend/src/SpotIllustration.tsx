type Kind = 'article' | 'claim' | 'link' | 'guide' | 'share';

// Original flat illustrations; the reference app's image assets are not bundled.
export default function SpotIllustration({ kind }: { kind: Kind }) {
  return <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    {kind === 'article' && <>
      <rect x="13" y="10" width="40" height="47" rx="5" fill="#e6e8ec" />
      <rect x="8" y="6" width="40" height="47" rx="5" fill="#00b9ef" />
      <rect x="16" y="15" width="24" height="12" rx="2" fill="white" />
      <path d="M17 35h21M17 42h13" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <circle cx="46" cy="46" r="12" fill="#1b1b1b" /><path d="m41 46 3 3 6-6" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>}
    {kind === 'claim' && <>
      <path d="M6 16a7 7 0 0 1 7-7h38a7 7 0 0 1 7 7v26a7 7 0 0 1-7 7H27L15 58V49h-2a7 7 0 0 1-7-7Z" fill="#00cb84" />
      <path d="M17 25c0-5 3-8 8-9v5c-3 0-4 2-4 4h5v12h-9Zm20 0c0-5 3-8 8-9v5c-3 0-4 2-4 4h5v12H37Z" fill="white" />
    </>}
    {kind === 'link' && <>
      <rect x="5" y="14" width="54" height="39" rx="6" fill="#ffda1a" />
      <path d="M5 21a7 7 0 0 1 7-7h40a7 7 0 0 1 7 7v3H5Z" fill="#ffc400" />
      <circle cx="12" cy="19" r="1.5" fill="#111" /><circle cx="18" cy="19" r="1.5" fill="#111" />
      <path d="m26 39 12-8m-14 3-4 3a5 5 0 0 0 6 8l5-3m2-9 5-3a5 5 0 0 1 6 8l-4 3" stroke="#111" strokeWidth="3" strokeLinecap="round" />
    </>}
    {kind === 'guide' && <>
      <path d="M9 9h35a6 6 0 0 1 6 6v39H15a6 6 0 0 1-6-6Z" fill="#0868ff" />
      <path d="M15 47h35v8H15a4 4 0 0 1 0-8Z" fill="#dceaff" />
      <path d="M43 7h10v22l-5-4-5 4Z" fill="#00d6a0" />
      <path d="M23 22c0-8 13-8 13 0 0 5-6 4-6 9m0 6v1" stroke="white" strokeWidth="3.5" strokeLinecap="round" />
    </>}
    {kind === 'share' && <>
      <rect x="9" y="7" width="36" height="44" rx="5" fill="#ffcf00" transform="rotate(-9 9 7)" />
      <rect x="22" y="16" width="34" height="43" rx="5" fill="#0968ff" />
      <path d="M30 28h18M30 35h18M30 42h10" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <circle cx="18" cy="44" r="12" fill="#00d28a" />
      <path d="m13 44 4 4 7-8" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </>}
  </svg>;
}

export function ShareIllustration() {
  return <svg width="280" height="184" viewBox="0 0 280 184" fill="none" aria-hidden="true">
    <ellipse cx="145" cy="169" rx="94" ry="8" fill="#e9ebef" />
    <rect x="54" y="27" width="99" height="128" rx="12" transform="rotate(-11 54 27)" fill="#ffd41c" />
    <path d="m73 48 48-10m-45 28 48-10m-44 28 30-6" stroke="#fff8d7" strokeWidth="6" strokeLinecap="round" />
    <rect x="124" y="15" width="99" height="133" rx="12" transform="rotate(10 124 15)" fill="#0868ff" />
    <path d="m139 41 51 9m-54 8 51 9" stroke="white" strokeWidth="6" strokeLinecap="round" />
    <rect x="138" y="79" width="59" height="43" rx="6" transform="rotate(10 138 79)" fill="#55a0ff" />
    <path d="m154 103 8 9 17-16" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="83" cy="129" r="27" fill="#00ce86" />
    <path d="M74 127v-2a9 9 0 0 1 18 0v2m-20 0h22v15H72Z" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M235 104v18m-9-9h18M38 64v12m-6-6h12" stroke="#00baf0" strokeWidth="4" strokeLinecap="round" />
  </svg>;
}

export function ReadingIllustration() {
  return <svg width="260" height="190" viewBox="0 0 260 190" fill="none" aria-hidden="true">
    <ellipse cx="138" cy="172" rx="93" ry="10" fill="#f0f2f5" />
    <rect x="61" y="27" width="110" height="139" rx="11" fill="#e7e9ed" transform="rotate(-12 61 27)" />
    <rect x="84" y="14" width="110" height="143" rx="11" fill="#0768ff" transform="rotate(8 84 14)" />
    <path d="m99 40 61 9m-64 9 60 9" stroke="white" strokeWidth="7" strokeLinecap="round" />
    <rect x="95" y="77" width="36" height="34" rx="4" fill="#5c9dff" transform="rotate(8 95 77)" />
    <path d="m142 85 24 3m-26 11 24 3m-26 11 13 2m-56 14 57 8" stroke="#a7cdff" strokeWidth="5" strokeLinecap="round" />
    <path d="m177 127 30 31" stroke="#111" strokeWidth="17" strokeLinecap="round" />
    <circle cx="161" cy="110" r="32" fill="#fff4a6" fillOpacity=".95" stroke="#ffce00" strokeWidth="10" />
    <path d="m150 110 8 8 16-17" stroke="#111" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M39 59c0 11-5 17-15 17 10 0 15 6 15 17 0-11 5-17 15-17-10 0-15-6-15-17Z" fill="#00d2a0" />
    <path d="M217 29c0 8-4 12-11 12 7 0 11 4 11 12 0-8 4-12 11-12-7 0-11-4-11-12Z" fill="#00b9ef" />
  </svg>;
}
