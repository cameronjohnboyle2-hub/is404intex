const content = {
  organization: 'Solomon Rise & Care Association',
  eyebrow: 'Solomon Islands / locally led, community rooted',
  date: '01 December 2026',
  headline: 'Clean water.\nCloser to everyday life.',
  mission: 'We are Solomon Rise & Care Association. We work alongside Solomon Islands communities to make education, clean water, basic needs, and local livelihoods part of a stronger future.',
  fieldStory: {
    title: 'A station is only a start. Care keeps it working.',
    body: 'Community water points need steady care. Local teams can check taps, arrange repairs, and agree on who will look after each shared station.',
    label: 'Field dispatch / community water',
  },
  pillars: [
    { title: 'Education', detail: 'Support that helps students take part in learning.' },
    { title: 'Basic needs', detail: 'Clean water and practical essentials for everyday wellbeing.' },
    { title: 'Livelihoods', detail: 'Local skills and opportunities that support community-led work.' },
  ],
  results: [],
  localSampleResults: [
    { value: '24', label: 'Wash stations completed', evidence: '24 approved installation records', period: 'Example reporting period: Jan–Nov 2026' },
    { value: '128', label: 'Students supported with school fees', evidence: '128 approved support records', period: 'Example reporting period: 2026 school year' },
  ],
  links: {
    story: null,
    work: null,
    results: null,
    contact: null,
    // Staff sign-in is mounted by Express at /staff/sign-in (Lex's auth page).
    staff: '/staff/sign-in',
    privacy: null,
    // Inquiry link slots for Nolan's upcoming form & prefill contract.
    // Keep each slot null until the backend inquiry route and query/prefill contract are verified.
    inquiries: { donor: null, university: null, business: null },
  },
};

export function contentForMode(isLocalSampleMode) {
  return { ...content, results: isLocalSampleMode ? content.localSampleResults : content.results };
}
