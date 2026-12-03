// Public-site verification uses Node.js to check catalog-bounded text and safe public story normalization. Fixtures are test evidence, not proof of deployed services.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeSiteContent, normalizeStories, storyPillar} from '../src/site-copy.js';

const catalog = JSON.parse(readFileSync(new URL('../../../public-page-sections.json', import.meta.url), 'utf8'));

test('page catalog names every existing public route and has one real photo area', () => {
  assert.deepEqual(catalog.pages.map(page => page.path).sort(), [
    '/', '/about', '/work', '/work/education', '/work/basic-needs', '/work/livelihoods',
    '/contact', '/privacy', '/impact', '/inquire',
  ].sort());
  const images = [];
  const seenPages = new Set();
  for (const page of catalog.pages) {
    assert(!seenPages.has(page.key));
    seenPages.add(page.key);
    const keys = new Set();
    for (const section of page.sections) {
      assert(!keys.has(section.key));
      keys.add(section.key);
      assert.equal(typeof section.title, 'string');
      assert.equal(typeof section.body, 'string');
      assert(section.label);
      if (section.image) images.push(page.key + '.' + section.key);
    }
  }
  assert.deepEqual(images, ['home.hero']);
});

test('site copy accepts known text slots and excludes private or structural fields', () => {
  const result = normalizeSiteContent({pages:[
    {key:'about', path:'https://external.invalid', sections:[
      {key:'intro', title:'Reviewed heading', body:'Reviewed paragraph', privateContact:'PRIVATE'},
      {key:'unknown',title:'Unexpected section',body:'Do not add this'},
      {key:'leadership',title:'x'.repeat(501),body:'Invalid'},
    ]},
    {key:'not-a-page',sections:[{key:'intro',title:'Do not add',body:'No'}]},
  ]}, catalog);
  assert.deepEqual(result.sections, {'about.intro':{title:'Reviewed heading',body:'Reviewed paragraph'}});
  assert(!JSON.stringify(result).includes('PRIVATE'));
  assert(!JSON.stringify(result).includes('external.invalid'));
});

test('site photo accepts only the protected same-origin delivery route and an image description', () => {
  for (const url of ['/api/public/site-photo','/api/public/site-photo/approved-image_1']) {
    assert.deepEqual(normalizeSiteContent({heroPhoto:{url,alt:'Approved lead photo'}},catalog).heroPhoto,
      {url,alt:'Approved lead photo'});
  }
  for (const photo of [
    {url:'https://external.invalid/photo',alt:'Image'},
    {url:'/api/staff/private-photo',alt:'Image'},
    {url:'/api/public/site-photo?token=private',alt:'Image'},
    {url:'/api/public/site-photo',alt:''},
  ]) assert.equal(normalizeSiteContent({heroPhoto:photo},catalog).heroPhoto,null);
});

test('stories retain presentation fields only, remove duplicates and reject malformed records', () => {
  const story = {id:'story-one',title:'Reviewed story',body:'Public story text',projectId:'project-one',
    projectName:'Community project',pillar:'EDU',publishedAt:'2026-12-02T12:00:00.000Z',
    participantReference:'PRIVATE',notes:'PRIVATE FIELD NOTES',consents:['PRIVATE']};
  const result=normalizeStories({items:[story,story,{...story,id:'bad/id'},{...story,id:'empty',body:''}]});
  assert.equal(result.length,1);
  assert.equal(result[0].projectName,'Community project');
  assert(!JSON.stringify(result).includes('PRIVATE'));
  assert.throws(()=>normalizeStories({unexpected:[]}),/could not be read/);
  assert.equal(storyPillar('EDU'),'education');
  assert.equal(storyPillar('BHN'),'basic-needs');
  assert.equal(storyPillar('jobs'),'livelihoods');
});
