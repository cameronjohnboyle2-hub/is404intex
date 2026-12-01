import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { contentForMode } from './content.js';
import './styles.css';
import leadIllustration from '../assets/dispatch-lead.png';

const sampleMode = import.meta.env.VITE_PUBLIC_SAMPLE_MODE === 'true';
const content = contentForMode(sampleMode);

function Header() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    {sampleMode && <div className="sample-banner" role="status">LOCAL REVIEW SAMPLE — fictional illustration and figures; not approved public content</div>}
    <div className="topline"><span>{content.eyebrow}</span><span>Solomon Rise &amp; Care Association</span></div>
    <header className="site-header">
      <a className="wordmark" href="#top" aria-label="SR&C home">SR&amp;C</a>
      <button className="menu-toggle" type="button" aria-expanded={open} aria-controls="primary-nav" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}<span aria-hidden="true">{open ? '−' : '+'}</span></button>
      <nav id="primary-nav" className={open ? 'primary-nav is-open' : 'primary-nav'} aria-label="Main navigation">
        <a href="#story" onClick={close}>Our story</a><a href="#work" onClick={close}>Our work</a><a href="#results" onClick={close}>Results &amp; reports</a><a href="#support" onClick={close}>Contact</a>
        <a className="nav-cta" href="#support" onClick={close}>Offer support <span aria-hidden="true">↗</span></a>
        {content.links.staff ? <a className="staff-link" href={content.links.staff} onClick={close}>Staff sign in</a> : <span className="staff-link pending-link" aria-label="Staff sign in route pending integration">Staff sign in <small>route pending</small></span>}
      </nav>
    </header>
  </>;
}

function Results() {
  const results = sampleMode ? content.localSampleResults : content.results;
  return <section className="results" id="results" aria-labelledby="results-heading">
    <div className="results-heading"><p className="eyebrow">The work behind the number</p><h2 id="results-heading">What we can account for.</h2><p className="micro">{sampleMode ? 'EXAMPLE 2026 RESULTS' : 'APPROVED RESULTS'}</p></div>
    {results.length ? <div className="result-list">{results.map((r) => <article className="result" key={r.label}><strong>{r.value}</strong><div><h3>{r.label}</h3><p>{r.evidence}</p><p>{r.period}</p></div></article>)}<p className="result-note">Public results are drawn from reviewed records. Receipts and personal details remain private.</p></div> : <div className="empty-results"><p>No approved results are available for publication yet.</p><span>Updates will appear here after review.</span></div>}
  </section>;
}

function App() {
  return <div id="top" className="page-shell"><Header />
    <main id="main">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-meta"><span>Field notes / 01</span><span>Basic needs · Community water</span><span>{content.date}</span></div>
        <h1 id="hero-title">{content.headline.split('\n').map((line, i) => <React.Fragment key={line}>{i > 0 && <br />}{line}</React.Fragment>)}</h1>
        <p className="mission">{content.mission}</p>
        {sampleMode ? <figure className="lead-figure"><img src={leadIllustration} alt="Illustration of a community member turning a water tap at a shared wash station." /><figcaption><span>Community care begins with practical things: a tap, a basin, a place to wash.</span><span>AI-generated concept illustration · not a field photograph</span></figcaption></figure> : <figure className="lead-placeholder"><div aria-hidden="true">SR&amp;C</div><figcaption>Lead photograph pending client approval and documented permission.</figcaption></figure>}
      </section>
      <div className="editorial-grid">
        <section className="dispatch" id="story" aria-labelledby="story-title">{sampleMode ? <><p className="eyebrow">{content.fieldStory.label}</p><h2 id="story-title">{content.fieldStory.title}</h2><p>{content.fieldStory.body}</p></> : <><p className="eyebrow">Field dispatch</p><h2 id="story-title">Stories will be shared after review.</h2><p>Community stories and photographs will appear here when approved for public use.</p></>}
          <div className="pillars" id="work"><p className="eyebrow">Our three areas of work</p>{content.pillars.map((p, i) => <article key={p.title}><span>0{i + 1}</span><div><h3>{p.title}</h3><p>{p.detail}</p></div></article>)}</div>
        </section>
        <Results />
      </div>
      <section className="support" id="support" aria-labelledby="support-title"><div><p className="eyebrow">Come alongside the work</p><h2 id="support-title">What could we<br />make possible together?</h2></div><div className="support-paths">
        {[['01','Give or fund a project','donor'],['02','Partner as a university','university'],['03','Bring business skills or mentorship','business']].map(([n,label,key]) => <a key={key} href={content.links.inquiries[key] || '#support-contact'} className="support-path"><span>{n}</span><strong>{label}</strong><span aria-hidden="true">↗</span></a>)}
        <p id="support-contact" className="support-note">Inquiry connections are pending. These support paths will connect to Nolan's form when its route and prefill contract are ready.</p>
      </div></section>
    </main>
    <footer className="site-footer"><a className="wordmark" href="#top">SR&amp;C</a><span>{content.organization}</span><nav aria-label="Footer"><a href="#support">Contact</a><span className="pending-link">Privacy · page pending</span>{content.links.staff ? <a href={content.links.staff}>Staff sign in</a> : <span className="pending-link">Staff sign in · route pending</span>}</nav></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
