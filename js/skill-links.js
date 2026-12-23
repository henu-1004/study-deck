// Public URL contract from Job Board: ?skills=java,sql,... (stable tag IDs).
// Only link to public, existing learning content. No interview/vault routes.
const TARGETS = Object.freeze({
  java: [
    { hash: '#/list/jg', label: 'Java 문법 A-Z' }
  ],
  sql: [
    { hash: '#/list/sq', label: 'SQL 실전' }
  ],
  mysql: [{ hash: '#/list/sq', label: 'SQL 실전' }],
  postgresql: [{ hash: '#/list/sq', label: 'SQL 실전' }],
  spring: [
    { hash: '#/detail/cs/c10', label: 'IoC / DI' },
    { hash: '#/detail/cs/c31', label: 'Spring Bean 라이프사이클' }
  ],
  'spring-boot': [
    { hash: '#/detail/cs/c10', label: 'IoC / DI' },
    { hash: '#/detail/cs/c31', label: 'Spring Bean 라이프사이클' }
  ],
  jpa: [{ hash: '#/detail/cs/c11', label: 'JPA 영속성 컨텍스트 & N+1' }],
  'rest-api': [{ hash: '#/detail/cs/c06', label: 'REST API와 멱등성' }],
  redis: [{ hash: '#/detail/cs/c33', label: 'Redis 캐시 전략' }],
  kafka: [{ hash: '#/detail/cs/c34', label: '메시지 큐 & Kafka 기초' }],
  msa: [{ hash: '#/detail/cs/c35', label: 'MSA와 분산 트랜잭션' }]
});

export function resolveSkillLinks(search) {
  const raw = new URLSearchParams(search).get('skills') || '';
  // Limit untrusted input. Sender sends up to eight stable ASCII tag IDs.
  const ids = [...new Set(raw.slice(0, 512).split(',').map(s => s.trim().toLowerCase())
    .filter(s => /^[a-z0-9][a-z0-9-]{0,39}$/.test(s)))].slice(0, 8);
  const links = new Map();
  const unsupported = [];
  for (const id of ids) {
    if (!Object.hasOwn(TARGETS, id)) { unsupported.push(id); continue; }
    for (const t of TARGETS[id]) {
      if (!links.has(t.hash)) links.set(t.hash, { ...t, skills: [] });
      links.get(t.hash).skills.push(id);
    }
  }
  return { requested: ids, links: [...links.values()], unsupported };
}
