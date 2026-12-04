/* React public-site entry and route components for home, organization, programs, impact, contact, privacy and inquiry pages. */
/**
 * Public website application shell (React + Vite).
 *
 * This module is the client-side router and page layout for the Solomon Rise & Care
 * Association public site. It composes published copy from SiteCopy / the shared
 * page catalog, optional live feeds from the Express API, and cleared field
 * photographs served from /photos. Staff sign-in is a server-owned route and is
 * not handled in this single-page app.
 */
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import leadIllustration from '@sample-lead-illustration';
import { contentForMode, normalizePublicContent, publicContentEndpoint } from './content.js';
import InquiryPage from './InquiryPage.jsx';
import ImpactMap from './ImpactMap.jsx';
import {SiteCopyProvider, useSiteCopy, useHeroPhoto, LineBreaks} from './SiteCopy.jsx';
import StoryUpdates from './StoryUpdates.jsx';
import PublicPhoto, { programGalleries, programPhotos } from './PublicPhoto.jsx';
import './styles.css';

/** True when VITE_PUBLIC_SAMPLE_MODE is on; used only for local review artwork, never for approved public content. */
const sampleMode = import.meta.env.VITE_PUBLIC_SAMPLE_MODE === 'true';
/** Static fallback copy and program metadata for the current sample/production mode. */
const content = contentForMode(sampleMode);
/** When set, homepage text is loaded from /api/public/home-content instead of the bundled catalog. */
const localContentMode = import.meta.env.VITE_LOCAL_HOME_CONTENT === 'true';
/** Catalog keys the public API is allowed to override on the homepage. */
const textSlotKeys = ['mission', 'vision', 'education', 'basic-needs', 'livelihoods'];
/** Paths that must be full page loads (Express session / staff portal), not client-side navigations. */
const serverOwnedRoutes = new Set([content.links.staff]);

/** Keep hash links on the current path; otherwise return the href unchanged. */
// Resolves app-relative paths for the small client-side navigation layer.
function pathForHref(href) {
  if (href.startsWith('#')) return `${window.location.pathname}${href}`;
  return href;
}

/** Client-side navigation via the History API, then move focus to main for accessibility. Mail links are left to the browser. */
// Updates browser history and dispatches the route change event handled by the app shell.
function navigate(href) {
  if (href.startsWith('mailto:')) return;
  const next = pathForHref(href);
  window.history.pushState({}, '', next);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
  requestAnimationFrame(() => document.getElementById('main')?.focus());
}

/** Internal same-origin link that uses navigate(); modifier-clicks and server-owned routes fall through to the browser. */
// Intercepts eligible same-site navigation while retaining a normal anchor for browser semantics.
function AppLink({ href, children, className, onClick, ...props }) {
  const internal = href.startsWith('/') && !serverOwnedRoutes.has(href);
  return <a
    href={href}
    className={className}
    onClick={(event) => {
      onClick?.(event);
      if (event.defaultPrevented || !internal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(href);
    }}
    {...props}
  >{children}</a>;
}

/** Shared yellow/secondary/text button row used to connect pages without relying only on the top navigation. */
// Renders the shared call-to-action link group.
function CtaRow({ links }) {
  return <div className="cta-row">
    {links.map(({ href, label, secondary, text }) => (
      <AppLink key={href} href={href} className={text ? 'text-link' : secondary ? 'btn btn-secondary' : 'btn'}>
        {label} <span aria-hidden="true">↗</span>
      </AppLink>
    ))}
  </div>;
}

/** Repeated call-to-action destinations so labels and routes stay consistent across pages. */
const offerSupport = { href: '/inquire', label: 'Offer support' };
const contactUs = { href: '/contact', label: 'Contact us', secondary: true };
const projectLocations = { href: '/impact', label: 'See project locations', secondary: true };
const ourWork = { href: '/work', label: 'Our work' };
const workActions = [offerSupport, contactUs, projectLocations];

/** Site header: skip link, optional sample banner, wordmark, and primary navigation (order is asserted by accessibility tests). */
// Provides primary navigation, mobile menu state, and the skip-link destination.
function Header({ pathname }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const active = (route) => pathname === route || (route !== '/' && pathname.startsWith(route));
  const inquiryHref = '/inquire';
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    {sampleMode && <div className="sample-banner" role="status">LOCAL REVIEW SAMPLE — fictional illustration and figures; not approved public content</div>}
    <div className="topline"><span>{content.eyebrow}</span><span>Solomon Rise &amp; Care Association</span></div>
    <header className="site-header">
      <AppLink className="wordmark" href="/" aria-label="SR&C home" aria-current={pathname === '/' ? 'page' : undefined}>
        <img src="/brand/srnc-wordmark-color.svg" alt="Solomon Rise & Care Association" width="200" height="72" decoding="async" />
        <span className="wordmark-home-label" aria-hidden="true">Home</span>
      </AppLink>
      <button className="menu-toggle" type="button" aria-expanded={open} aria-controls="primary-nav" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}<span aria-hidden="true">{open ? '−' : '+'}</span></button>
      <nav id="primary-nav" className={open ? 'primary-nav is-open' : 'primary-nav'} aria-label="Main navigation">
        <AppLink href="/about" aria-current={active('/about') ? 'page' : undefined} onClick={close}>About</AppLink>
        <AppLink href="/work" aria-current={active('/work') ? 'page' : undefined} onClick={close}>Our work</AppLink>
        <AppLink href="/impact" aria-current={active('/impact') ? 'page' : undefined} onClick={close}>Impact</AppLink>
        <AppLink href="/contact" aria-current={active('/contact') ? 'page' : undefined} onClick={close}>Contact</AppLink>
        <AppLink className="btn" href={inquiryHref} onClick={close}>Offer support <span aria-hidden="true">↗</span></AppLink>
        <AppLink className="staff-link" href={content.links.staff} onClick={close}>Staff sign in</AppLink>
      </nav>
    </header>
  </>;
}

/** Standard interior-page title block; highlight wraps one keyword in the heading for the yellow accent. */
// Applies the shared page heading and introductory-copy structure.
function PageIntro({ eyebrow, title, highlight, children }) {
  return <header className="page-intro">
    <p className="eyebrow">{eyebrow}</p>
    <h1><LineBreaks text={title} highlight={highlight} /></h1>
    {children && <div className="page-intro-copy">{children}</div>}
  </header>;
}

/** Site footer with wordmark, legal/staff links, and the public-publication permission note. */
// Renders organization links and the unified staff sign-in entry.
function Footer() {
  return <footer className="site-footer">
    <AppLink className="wordmark" href="/" aria-label="SR&C home"><img src="/brand/srnc-wordmark-color.svg" alt="Solomon Rise & Care Association" width="200" height="48" loading="lazy" decoding="async" /></AppLink>
    <span>{content.organization}</span>
    <nav aria-label="Footer">
      <AppLink href="/contact">Contact</AppLink>
      <AppLink href="/privacy">Privacy</AppLink>
      <AppLink href={content.links.staff}>Staff sign in</AppLink>
    </nav>
    <p className="footer-note">Public stories, photographs, and results are shared only after review and permission.</p>
  </footer>;
}

/** Homepage accountability section: published result figures, or a short empty state when none are approved. */
// Displays only the result records supplied by the selected public content mode.
function Results({ results = content.results }) {
  const copy = useSiteCopy();
  const text = copy("home", "results");
  return <section className="results" id="results" aria-labelledby="results-heading">
    <div className="results-heading">
      <p className="eyebrow">Accountability</p>
      <h2 id="results-heading"><LineBreaks text={text.title} highlight="results" /></h2>
    </div>
    {results.length ? <div className="result-list">{results.map((result) => <article className="result" key={result.id}><strong>{result.value}</strong><div><h3>{result.label}</h3>{result.summary && <p>{result.summary}</p>}{result.period && <p>{result.period}</p>}</div></article>)}<p className="result-note">{text.body}</p></div> :
      <div className="empty-results"><p>Results will appear here after review and approval.</p></div>}
  </section>;
}

/** Public homepage: photo hero, short About summary, program cards, results, community updates, map promo, and support paths. */
// Assembles homepage sections and optional approved public media.
function HomePage({ publicContent, publicCopy, homeSections }) {
  const copy = useSiteCopy();
  const photo = useHeroPhoto();
  const hero = copy("home", "hero", {body:publicCopy.mission || ""});
  const homepageMedia = publicContent.homepage || { stories: [], photos: [] };
  return <>
    {/* IS 403: use the published hero photo when available and keep a bundled fallback. */}
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-photo">
        {photo ? <img src={photo.url} alt={photo.alt} fetchPriority="high" /> :
          sampleMode && leadIllustration ? <img src={leadIllustration} alt="Illustration of a person at a shared wash station." fetchPriority="high" /> :
            <PublicPhoto name="education-2" hero wide />}
      </div>
      <div className="hero-meta"><span>Solomon Islands / community rooted</span></div>
      <h1 id="hero-title"><LineBreaks text={hero.title} highlight="support" /></h1>
      <CtaRow links={[offerSupport, contactUs]} />
    </section>
    {/* The mission panel pairs the organization's purpose with an approved photo of its field officers. */}
    <section className="home-about-summary" aria-labelledby="home-about-line">
      <div className="home-about-panel">
        <p className="eyebrow">About SR&C</p>
        <p id="home-about-line" className="home-about-line">{hero.body}</p>
        <CtaRow links={[{ href: '/about', label: 'About SR&C' }]} />
      </div>
      <PublicPhoto name="field-officers" className="home-about-photo" wide />
    </section>
    <section className="home-programs pillars" id="work" aria-labelledby="programs-title">
      <h2 id="programs-title" className="eyebrow">Our areas of work</h2>
      <div className="home-program-grid">
        {content.pillars.map((pillar, index) => {
          const program = copy("home", "pillar-" + pillar.slug);
          return <article className="home-program-card" key={pillar.slug}>
            <span className="home-program-number" aria-hidden="true">0{index + 1}</span>
            <PublicPhoto name={programPhotos[pillar.slug]} className="program-photo" />
            <div className="home-program-copy">
              <h3><AppLink href={`/work/${pillar.slug}`}>{program.title}</AppLink></h3>
              <p>{program.body}</p>
            </div>
          </article>;
        })}
      </div>
      <CtaRow links={[{ href: '/work', label: 'Explore our work' }]} />
    </section>
    <Results results={publicContent.results} />
    {homeSections.map(section => (
      <section className="content-section" key={section.id}>
        <p className="eyebrow">Community update</p>
        <h2>{copy("home", "community-update", {title:section.title,body:section.body}).title}</h2>
        <p>{copy("home", "community-update", {title:section.title,body:section.body}).body}</p>
      </section>
    ))}
    {(homepageMedia.stories.length > 0 || homepageMedia.photos.length > 0) &&
      <section className="content-section">
        <p className="eyebrow">Fictional local test</p>
        {homepageMedia.stories.map(story => (
          <article key={story.id}>
            <h2>{story.title}</h2>
            <p>{story.summary}</p>
          </article>
        ))}
        {homepageMedia.photos.map(photo => (
          <figure key={photo.id}>
            <img src={photo.url} alt={photo.alt} width="800" height="600" loading="lazy" decoding="async" className="feed-photo" />
            <figcaption>{photo.title}</figcaption>
          </figure>
        ))}
      </section>
    }
    <section className="home-map-promo" aria-labelledby="map-title">
      <div><p className="eyebrow">Project locations</p><h2 id="map-title"><LineBreaks text={copy("home", "map").title} highlight="work" /></h2>
      <p>{copy("home", "map").body}</p></div>
      <CtaRow links={[{ href: '/impact', label: 'View project locations' }]} />
    </section>
    <section className="support" id="support" aria-labelledby="support-title">
      <div className="support-intro">
        <p className="eyebrow">Come alongside the work</p>
        <h2 id="support-title"><LineBreaks text={copy("home", "support").title} highlight="help" /></h2>
        <PublicPhoto name="community-water-tank" className="support-photo" />
      </div>
      <div className="support-paths">
        {[
          ['Donate or fund a project', 'donor'],
          ['University partnerships', 'university'],
          ['Business support and mentoring', 'business'],
        ].map(([label, key]) => <AppLink key={key} href={`/inquire?type=${key}`} className="btn support-path"><strong>{label}</strong><span aria-hidden="true">↗</span></AppLink>)}
        <p className="support-note">{copy("home", "support").body}</p>
        <CtaRow links={[contactUs]} />
      </div>
    </section>
    <section className="contact-band" aria-labelledby="contact-band-title">
      <h2 id="contact-band-title">Questions? Reach out.</h2>
      <CtaRow links={[contactUs]} />
    </section>
  </>;
}

/** About page: introduction, vision and mission, values, accountability, and leadership/history copy. */
// Presents organization purpose, values, accountability and leadership copy.
function AboutPage({ publicCopy }) {
  const copy = useSiteCopy();
  const intro = copy("about", "intro");
  const vision = copy("about", "vision", {title:publicCopy.vision || ""});
  const mission = copy("about", "mission", {body:publicCopy.mission || ""});
  return <div className="content-page">
    <div className="about-lead">
      <PageIntro eyebrow="About SR&C" title={intro.title} highlight="together">
        <p>{intro.body}</p>
      </PageIntro>
      {/* IS 403: the timber-frame lead composition includes the worker at the right edge. */}
      <PublicPhoto name="home-construction" className="about-photo" wide />
    </div>
    <section className="content-section split-section about-vision">
      {/* IS 403: both columns reuse the same heading styles and 4:3 photo frame. */}
      <div>
        <div>
          <h2>Our vision</h2>
          {vision.title && <p>{vision.title}</p>}
          {vision.body && <p>{vision.body}</p>}
        </div>
        <PublicPhoto name="education-1" className="about-photo" wide />
      </div>
      <div>
        <div>
          <h2>{mission.title}</h2>
          {mission.body && <p>{mission.body}</p>}
        </div>
        <PublicPhoto name="completed-sink" className="about-photo" wide />
      </div>
    </section>
    <section className="content-section">
      <p className="eyebrow">The values that guide us</p>
      <div className="value-grid">{content.values.map((value, index) => <article className="value-card" key={value.name}><h2>{copy("about", "value-" + (index + 1)).title}</h2><p>{copy("about", "value-" + (index + 1)).body}</p></article>)}</div>
    </section>
    <section className="content-section split-section">
      <div><p className="eyebrow">Community and accountability</p><h2>{copy("about", "accountability").title}</h2></div>
      <div>{copy("about", "accountability").body.split("\n\n").map((paragraph,index) => <p key={index}>{paragraph}</p>)}</div>
    </section>
    <section className="content-section pending-details">
      <p className="eyebrow">Leadership and history</p><h2>{copy("about", "leadership").title}</h2>
      <p>{copy("about", "leadership").body}</p>
    </section>
    <div className="page-actions"><CtaRow links={[ourWork, projectLocations, contactUs]} /></div>
  </div>;
}

/** Work index, or a single program page when the path matches a known pillar slug; unknown slugs show UnavailablePage. */
// Renders the work index or a recognized program page and its public updates.
function WorkPage({ pathname, publicContent, publicCopy }) {
  const copy = useSiteCopy();
  const activePillar = content.pillars.find((item) => pathname === `/work/${item.slug}`);
  if (pathname.startsWith('/work/') && !activePillar) return <UnavailablePage />;
  if (activePillar) return <div className="content-page">
    <PageIntro eyebrow="Our work / program area" title={copy(activePillar.slug, "intro").title}>{copy(activePillar.slug, "intro", {body:publicCopy[activePillar.slug] || ""}).body && <p>{copy(activePillar.slug, "intro", {body:publicCopy[activePillar.slug] || ""}).body}</p>}</PageIntro>
    <section className="content-section split-section"><div><p className="eyebrow">What this includes</p><h2>{copy(activePillar.slug, "activities").title}</h2></div>
      <ul className="detail-list">{copy(activePillar.slug, "activities").body.split("\n").filter(Boolean).map((activity,index) => <li key={index}>{activity}</li>)}</ul>
    </section>
    <div className="program-gallery">
      {programGalleries[activePillar.slug].map((name) => <PublicPhoto key={name} name={name} />)}
    </div>
    <PillarUpdates pillar={activePillar} items={publicContent.pillars[activePillar.slug]} />
    <div className="page-actions">
      <CtaRow links={[
        ...workActions,
        { href: '/work', label: 'Back to our work', secondary: true },
        { href: '/inquire?type=other&program=' + activePillar.slug, label: 'Ask about this work', text: true },
      ]} />
    </div>
  </div>;

  return <div className="content-page">
    <div className="about-lead">
      <PageIntro eyebrow="Our work" title={copy("work", "intro").title} highlight="opportunity">
        <p>{copy("work", "intro").body}</p>
      </PageIntro>
      {/* IS 403: the 4:3 lead shows the full house before repair next to the introduction. */}
      <PublicPhoto name="home-repair-before" className="about-photo" wide />
    </div>
    <section className="work-card-grid">{content.pillars.map((pillar) => {
      const href = '/work/' + pillar.slug;
      const program = copy("work", "pillar-" + pillar.slug);
      return <article className="work-card" key={pillar.slug}>
        <PublicPhoto name={programPhotos[pillar.slug]} className="program-photo" />
        <div className="work-card-copy">
          <h2><AppLink href={href}>{program.title}</AppLink></h2>
          <p>{program.body}</p>
          <CtaRow links={[{ href, label: 'Explore this area' }]} />
        </div>
      </article>;
    })}</section>
    <section className="content-section approved-content"><p className="eyebrow">Stories from our work</p><h2>{copy("work", "updates").title}</h2><p>{copy("work", "updates").body}</p><StoryUpdates/></section>
    <div className="page-actions"><CtaRow links={workActions} /></div>
  </div>;
}

/** Reviewed stories and photos for one program area; omitted when the public feed has nothing approved. */
// Shows program-specific approved records and stories, with an empty-feed explanation.
function PillarUpdates({ pillar, items }) {
  const copy = useSiteCopy();
  const updates = items ?? { projects: [], stories: [], photos: [], results: [] };
  const hasPublicUpdates = Object.values(updates).some((collection) => collection.length);
  return <section className="content-section approved-content" aria-labelledby="pillar-updates-title">
    <p className="eyebrow">{pillar.shortTitle} / public updates</p>
    <h2 id="pillar-updates-title">{copy(pillar.slug, "updates").title}</h2>
    {hasPublicUpdates ? <div className="pillar-updates">
      {updates.projects.map((item) => <article key={item.id}><p className="eyebrow">Project</p>{item.imageUrl && <img className="project-photo" src={item.imageUrl} alt={item.imageAlt} loading="lazy" />}<h3>{item.title}</h3>{item.summary && <p>{item.summary}</p>}</article>)}
      {updates.stories.map((item) => <article key={item.id}><p className="eyebrow">Story</p><h3>{item.title}</h3>{item.summary && <p>{item.summary}</p>}</article>)}
      {updates.photos.map((item) => <figure key={item.id}><img src={item.url} alt={item.alt} width="800" height="600" loading="lazy" decoding="async" /><figcaption>{item.title}</figcaption></figure>)}
      {updates.results.map((item) => <article key={item.id}><p className="eyebrow">Result {item.period && `· ${item.period}`}</p><h3>{item.value} — {item.label}</h3>{item.summary && <p>{item.summary}</p>}</article>)}
    </div> : <p>{copy(pillar.slug, "updates").body}</p>}
    <StoryUpdates pillar={pillar.slug}/>
  </section>;
}

// Keep the existing approved mail link when it appears in the editable paragraph.
/** Visible email address that also works as a mailto link. */
// Links the configured organization address while preserving surrounding published text.
function ContactEmail({text}) {
  const parts = text.split(content.organizationEmail);
  return <>{parts.map((part,index) => <React.Fragment key={index}>
    {index > 0 && <a href={`mailto:${content.organizationEmail}`}>{content.organizationEmail}</a>}{part}
  </React.Fragment>)}</>;
}

/** Contact page: inquiry-type chooser plus direct email, with links back to work and home. */
// Offers inquiry categories and direct contact details.
function ContactPage() {
  const copy = useSiteCopy();
  return <div className="content-page">
    <PageIntro eyebrow="Get in touch" title={copy("contact", "intro").title} highlight="conversation">
      <p>{copy("contact", "intro").body}</p>
    </PageIntro>
    <section className="content-section contact-grid">
      <div><p className="eyebrow">Inquiries</p><h2>{copy("contact", "inquiries").title}</h2><p>{copy("contact", "inquiries").body}</p></div>
      <div className="contact-path-list">
        {[
          ['Donors and funders', 'donor'],
          ['Universities and research partners', 'university'],
          ['Businesses and mentors', 'business'],
          ['General questions and volunteering', 'other'],
        ].map(([label, kind]) => <AppLink className="btn support-path" key={kind} href={`/inquire?type=${kind}`}><strong>{label}</strong><span aria-hidden="true">↗</span></AppLink>)}
      </div>
    </section>
    <div className="program-gallery contact-photos">
      <PublicPhoto name="completed-sink" />
      <PublicPhoto name="water-tank-3" />
    </div>
    <section className="content-section contact-direct">
      <p className="eyebrow">Email SR&amp;C</p><h2>{copy("contact", "email").title}</h2>
      <p><ContactEmail text={copy("contact", "email").body}/></p>
    </section>
    <div className="page-actions"><CtaRow links={[ourWork, { href: '/', label: 'Home', secondary: true }]} /></div>
  </div>;
}

/** Privacy page: published policy text from the catalog, plus a link back to the homepage. */
// Presents the current draft policy text and its review status.
function PrivacyPage() {
  const copy = useSiteCopy();
  return <div className="content-page">
    <PageIntro eyebrow="Privacy" title={copy("privacy", "intro").title}>
      <p>{copy("privacy", "intro").body}</p>
    </PageIntro>
    <section className="content-section privacy-draft">
      <h2>{copy("privacy", "information").title}</h2>
      <p>{copy("privacy", "information").body}</p>
      <h2>{copy("privacy", "media").title}</h2>
      <p>{copy("privacy", "media").body}</p>
      <h2>{copy("privacy", "requests").title}</h2>
      <p>{copy("privacy", "requests").body}</p>
    </section>
    <div className="page-actions"><CtaRow links={[{ href: '/', label: 'Back to home' }]} /></div>
  </div>;
}

/** Fallback for unknown /work/:slug routes. */
// Gives unknown public routes a clear recovery path.
function UnavailablePage() {
  return <div className="content-page"><PageIntro eyebrow="Page unavailable" title="We couldn’t find that page."><p>Try a page in the main navigation or return to the SR&amp;C homepage.</p></PageIntro><CtaRow links={[{ href: '/', label: 'Return home' }]} /></div>;
}

/** Choose the page component from the current path; inquiry stays a dedicated form route. */
// Selects the page component from the current browser path.
function PageContent({ pathname, search, publicContent, publicCopy, homeSections }) {
  if (pathname === '/about') return <AboutPage publicCopy={publicCopy} />;
  if (pathname === '/work' || pathname.startsWith('/work/')) return <WorkPage pathname={pathname} publicContent={publicContent} publicCopy={publicCopy} />;
  if (pathname === '/contact') return <ContactPage />;
  if (pathname === '/impact') return <div className="content-page impact-page">
    {/* IS 403: the map's photo slot pairs the completed house with the existing introduction. */}
    <ImpactMap banner={<PublicPhoto name="home-repair-after" className="about-photo impact-lead-photo" wide />} />
    <div className="page-actions"><CtaRow links={[offerSupport, contactUs]} /></div>
  </div>;
  if (pathname === '/privacy') return <PrivacyPage />;
  if (pathname === '/inquire') return <InquiryPage key={search} />;
  if (pathname === '/') return <HomePage publicContent={publicContent} publicCopy={publicCopy} homeSections={homeSections} />;
  return <UnavailablePage />;
}

/** Root shell: tracks the URL, loads optional public APIs, sets the document title, and renders header, page, and footer. */
// Tracks navigation, loads optional public content, and renders the shared site shell.
function App() {
  const [location, setLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }));
  const [publicContent, setPublicContent] = useState({ results: content.results, pillars: {} });
  // Local editable copy starts empty so withdrawn text never flashes before the API responds.
  const [publicCopy, setPublicCopy] = useState(() => {
    if (localContentMode) return {};
    const copy = { mission: content.mission, vision: content.vision };
    for (const pillar of content.pillars) copy[pillar.slug] = pillar.description;
    return copy;
  });
  const [homeSections, setHomeSections] = useState([]);
  const pathname = location.pathname;
  useEffect(() => {
    const updatePath = () => setLocation({ pathname: window.location.pathname, search: window.location.search });
    window.addEventListener('popstate', updatePath);
    return () => window.removeEventListener('popstate', updatePath);
  }, []);
  useEffect(() => {
    if (!localContentMode) return undefined;
    const controller = new AbortController();

    async function loadPublishedText() {
      try {
        const response = await fetch('/api/public/home-content', {
          signal: controller.signal,
          redirect: 'error',
        });
        if (!response.ok) throw new Error('Published text is unavailable.');
        const payload = await response.json();
        const copy = {};
        for (const key of textSlotKeys) {
          copy[key] = typeof payload.slots?.[key] === 'string' ? payload.slots[key] : '';
        }
        const sections = [];
        if (Array.isArray(payload.sections)) {
          for (const section of payload.sections) {
            if (typeof section.id === 'string' && typeof section.title === 'string' && typeof section.body === 'string') {
              sections.push(section);
            }
          }
        }
        setPublicCopy(copy);
        setHomeSections(sections);
      } catch (error) {
        if (error.name === 'AbortError') return;
        setPublicCopy({});
        setHomeSections([]);
      }
    }

    loadPublishedText();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const endpoint = publicContentEndpoint();
    if (!endpoint) return undefined;
    const controller = new AbortController();
    fetch(endpoint, { headers: { Accept: 'application/json' }, signal: controller.signal, redirect: 'error' })
      .then((response) => {
        if (!response.ok) throw new Error('Public content feed unavailable.');
        return response.json();
      })
      .then((payload) => setPublicContent(normalizePublicContent(payload)))
      .catch((error) => { if (error.name !== 'AbortError') setPublicContent({ results: [], pillars: {} }); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const pageName = pathname === '/' ? 'Home' : pathname.replaceAll('/', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    document.title = `${pageName} | Solomon Rise & Care Association`;
  }, [pathname]);
  return <div id="top" className="page-shell"><Header pathname={pathname} />
    <main id="main" tabIndex="-1"><PageContent pathname={pathname} search={location.search} publicContent={publicContent} publicCopy={publicCopy} homeSections={homeSections} /></main>
    <Footer />
  </div>;
}

/** Mount the app inside SiteCopyProvider so catalog text and the hero photo are available to all pages. */
createRoot(document.getElementById('root')).render(<SiteCopyProvider><App /></SiteCopyProvider>);
