// Run from the repository root: node --test tests/skill-filter.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../js/skill-filter.js', import.meta.url), 'utf8');
const { parseSkillQuery, filterStudyData } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const read = function (p) { return JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')); };
const mods = {
  ct: { items: read('../data/coding.json') },
  jg: { items: read('../data/java.json') },
  sq: { items: read('../data/sql.json') },
  cs: { items: read('../data/cs.json') },
  // Locked interview data must never be searched or returned, even if present.
  iv: { items: [{ id: 'iv01', title: '면접 java spring 질문', summary: 'java spring' }] }
};
const run = function (q) { return filterStudyData(mods, parseSkillQuery(q)); };
const idsOf = function (result, mod) {
  const g = result.groups.find(function (x) { return x.mod === mod; });
  return g ? g.items.map(function (e) { return e.id; }) : [];
};

test('parses comma-separated skills case-insensitively, including encoded commas', () => {
  const p = parseSkillQuery('?skills=Java%2CSQL%2C+mysql+&q=Spring+Boot');
  assert.deepEqual(p.requests.map(function (r) { return r.value; }), ['java', 'sql', 'mysql', 'spring boot']);
  assert.equal(p.active, true);
  assert.equal(parseSkillQuery('').active, false);
  assert.equal(parseSkillQuery('?q=   ').active, false);
});

test('?skills=java filters Java and coding subjects immediately', () => {
  const r = run('?skills=java');
  assert.deepEqual(r.unmatched, []);
  assert.equal(idsOf(r, 'jg').length, 32);
  assert.equal(idsOf(r, 'ct').length, 12);
  assert.ok(r.groups.every(function (g) { return ['ct', 'jg', 'sq', 'cs'].includes(g.mod); }));
  assert.equal(r.total, r.groups.reduce(function (n, g) { return n + g.total; }, 0));
});

test('SQL aliases map to the SQL subject and related DB CS topics', () => {
  const r = run('?skills=sql,mysql');
  assert.deepEqual(r.unmatched, []);
  assert.equal(idsOf(r, 'sq').length, 12);
  const cs = idsOf(r, 'cs');
  assert.ok(cs.includes('c09'), 'RDB(PostgreSQL/MySQL) topic');
  assert.ok(cs.includes('c07'), 'DB index topic');
  const mysql = r.requested.find(function (x) { return x.value === 'mysql'; });
  assert.ok(mysql.matched > 0);
});

test('spring and spring-boot link to existing Spring CS topics (curated routes stay valid)', () => {
  for (const q of ['?skills=spring', '?skills=spring-boot', '?q=스프링', '?q=spring%20boot']) {
    const cs = idsOf(run(q), 'cs');
    assert.ok(cs.includes('c10'), q + ' → IoC/DI');
    assert.ok(cs.includes('c31'), q + ' → Spring Bean 라이프사이클');
  }
  assert.equal(idsOf(run('?skills=redis'), 'cs')[0], 'c33');
  assert.ok(idsOf(run('?skills=jpa'), 'cs').includes('c11'));
  assert.ok(idsOf(run('?skills=rest-api'), 'cs').includes('c06'));
  assert.ok(idsOf(run('?skills=kafka'), 'cs').includes('c34'));
  assert.ok(idsOf(run('?skills=msa'), 'cs').includes('c35'));
});

test('free-text ?q= searches titles, tags and summaries', () => {
  const idx = run('?q=인덱스');
  assert.ok(idsOf(idx, 'sq').includes('s12'));
  assert.ok(idsOf(idx, 'cs').includes('c07'));
  const http = run('?q=HTTP');
  assert.ok(idsOf(http, 'cs').includes('c05'));
});

test('unsupported skills are reported and unmatched queries fall back cleanly', () => {
  const payload = run('?skills=java%2Cspring%2Cspring-boot%2Cpython%2Cjavascript%2Creact%2Cvue%2Cfastapi');
  assert.equal(payload.requested.length, 8);
  assert.deepEqual(payload.unmatched, ['python', 'javascript', 'react', 'vue', 'fastapi']);
  assert.ok(idsOf(payload, 'jg').length === 32);
  assert.ok(idsOf(payload, 'cs').includes('c10'));

  const none = run('?skills=docker,kubernetes');
  assert.equal(none.total, 0);
  assert.deepEqual(none.unmatched, ['docker', 'kubernetes']);
  assert.deepEqual(none.groups, []);
});

test('term matching uses word boundaries so java does not hit javascript', () => {
  const r = run('?skills=java');
  for (const g of r.groups) {
    for (const e of g.items) {
      const s = JSON.stringify(e.item).toLowerCase();
      assert.ok(!/javascript/.test(s) || e.matched.includes('java'));
    }
  }
  const js = run('?skills=javascript');
  assert.equal(js.total, 0);
  assert.deepEqual(js.unmatched, ['javascript']);
});

test('locked interview vault is never searched or returned', () => {
  for (const q of ['?skills=java', '?q=면접', '?q=spring', '?q=java%20spring']) {
    const r = run(q);
    for (const g of r.groups) {
      assert.ok(['ct', 'jg', 'sq', 'cs'].includes(g.mod), g.mod);
      for (const e of g.items) assert.notEqual(e.id, 'iv01');
    }
  }
});

test('untrusted input cannot inject markup or unbounded requests', () => {
  const r = run('?skills=%3Cscript%3Ealert(1)%3C%2Fscript%3E,java');
  assert.equal(r.requested.length, 2);
  assert.equal(r.requested[0].value, '<script>alert(1)</script>');
  assert.ok(r.unmatched.includes('<script>alert(1)</script>'));
  assert.ok(r.requested.some(function (x) { return x.value === 'java' && x.matched > 0; }));

  const many = parseSkillQuery('?skills=' + Array.from({ length: 20 }, function (_, i) { return 's' + i; }).join(','));
  assert.equal(many.requests.length, 8);

  const long = parseSkillQuery('?q=' + 'a'.repeat(200));
  assert.ok(long.requests[0].value.length <= 60);

  const proto = run('?skills=__proto__,constructor');
  assert.equal(proto.total, 0);
  assert.deepEqual(proto.unmatched, ['__proto__', 'constructor']);
});

test('every matched item id exists in the public data', () => {
  for (const q of ['?skills=java,sql,spring,redis,security,network,algorithm', '?q=동시성', '?q=트랜잭션']) {
    const r = run(q);
    for (const g of r.groups) {
      const known = new Set(mods[g.mod].items.map(function (x) { return x.id; }));
      for (const e of g.items) assert.ok(known.has(e.id), g.mod + ':' + e.id);
    }
  }
});
