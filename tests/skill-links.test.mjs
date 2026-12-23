// Run from the repository root: node --test tests/skill-links.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../js/skill-links.js', import.meta.url), 'utf8');
const { resolveSkillLinks } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('actual Job Board percent-encoded payload', () => {
  const result = resolveSkillLinks('?skills=java%2Cspring%2Cspring-boot%2Cpython%2Cjavascript%2Creact%2Cvue%2Cfastapi');
  assert.deepEqual(result.links.map(x => x.hash), ['#/list/jg', '#/detail/cs/c10', '#/detail/cs/c31']);
  assert.deepEqual(result.links[1].skills, ['spring', 'spring-boot']);
  assert.deepEqual(result.unsupported, ['python','javascript','react','vue','fastapi']);
});
test('Java and SQL are independent routes and database aliases are deduplicated', () => {
  const result = resolveSkillLinks('?skills=java,SQL,mysql,postgresql,sql');
  assert.deepEqual(result.links.map(x => x.hash), ['#/list/jg', '#/list/sq']);
  assert.deepEqual(result.links[1].skills, ['sql','mysql','postgresql']);
});
test('plain home and unsupported skills have no links', () => {
  assert.deepEqual(resolveSkillLinks(''), {requested:[],links:[],unsupported:[]});
  assert.deepEqual(resolveSkillLinks('?skills=docker,aws'), {requested:['docker','aws'],links:[],unsupported:['docker','aws']});
});
test('untrusted strings cannot introduce routes, markup, or extra tags', () => {
  const result = resolveSkillLinks('?skills=%3Cscript%3E,__proto__,constructor,java,sql,redis,kafka,msa,jpa,mysql,postgresql,rest-api');
  assert.equal(result.requested.length,8);
  assert.equal(result.requested.includes('<script>'),false);
  assert.equal(result.requested.includes('__proto__'),false);
  assert.ok(result.unsupported.includes('constructor'));
  assert.ok(result.links.every(x => /^#\/(list\/(jg|sq)|detail\/cs\/c\d+)$/.test(x.hash)));
});
test('every mapped direct detail references existing public study content', () => {
  const cs = JSON.parse(readFileSync(new URL('../data/cs.json', import.meta.url), 'utf8'));
  const ids = new Set(cs.map(x => x.id));
  const result = resolveSkillLinks('?skills=spring,spring-boot,jpa,rest-api,redis,kafka,msa');
  for (const link of result.links) assert.ok(ids.has(link.hash.split('/').at(-1)), link.hash);
});
