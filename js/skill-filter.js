// Study Deck — public subject filter for deep links from Job Board.
// Accepts ?skills=java,sql,... (stable tag IDs, comma separated, case-insensitive)
// and ?q=free text. Only public subjects (ct/jg/sq/cs) are searched; the locked
// interview vault is never loaded or included here.

const PUBLIC_MODS = ['ct', 'jg', 'sq', 'cs'];
const MAX_REQUESTS = 8;
const MAX_TOKEN_LEN = 60;

// Rules map a skill ID (from job-board's skills.json) or a common alias to
// whole subjects (courses) and to search terms found in public study content.
// `terms` are matched against title / meta / summary / body of each item.
const RULES = [
  { id: 'java', label: 'Java', aliases: ['자바', 'jdk'], courses: ['jg', 'ct'], terms: ['java', '자바'] },
  { id: 'spring', label: 'Spring', aliases: ['spring framework', '스프링'], terms: ['spring', '스프링'] },
  {
    id: 'spring-boot', label: 'Spring Boot',
    aliases: ['springboot', 'spring boot', '스프링 부트', '스프링부트'],
    terms: ['spring', '스프링', 'spring boot', 'springboot']
  },
  {
    id: 'spring-batch', label: 'Spring Batch',
    aliases: ['springbatch', 'spring batch', '스프링 배치', '스프링배치'],
    terms: ['spring', '스프링', 'batch', '배치']
  },
  {
    id: 'spring-webflux', label: 'WebFlux',
    aliases: ['webflux', 'spring reactive', '스프링 웹플럭스'],
    terms: ['spring', '스프링', 'webflux', '비동기', 'non-blocking', 'reactive']
  },
  { id: 'jpa', label: 'JPA', aliases: ['hibernate', '하이버네이트'], terms: ['jpa', 'hibernate', '영속성', 'n+1'] },
  { id: 'mybatis', label: 'MyBatis', aliases: ['마이바티스'], courses: ['sq'], terms: ['mybatis'] },
  { id: 'querydsl', label: 'QueryDSL', courses: ['sq'], terms: ['querydsl', 'jpa'] },
  { id: 'jdbc', label: 'JDBC', courses: ['sq'], terms: ['jdbc', 'sql'] },
  { id: 'sql', label: 'SQL', courses: ['sq'], terms: ['sql'] },
  { id: 'mysql', label: 'MySQL', aliases: ['마이sql'], courses: ['sq'], terms: ['mysql'] },
  { id: 'mariadb', label: 'MariaDB', aliases: ['maria db'], courses: ['sq'], terms: ['mariadb', 'mysql'] },
  { id: 'postgresql', label: 'PostgreSQL', aliases: ['postgres', 'pgsql'], courses: ['sq'], terms: ['postgresql', 'postgres'] },
  { id: 'oracle', label: 'Oracle', aliases: ['오라클'], courses: ['sq'], terms: ['oracle'] },
  { id: 'mssql', label: 'MSSQL', aliases: ['ms-sql', 'sql server', 'sqlserver'], courses: ['sq'], terms: ['mssql', 'sql server'] },
  { id: 'db', label: 'DB', aliases: ['database', 'rdbms', 'dbms', '데이터베이스'], courses: ['sq'], terms: ['db', 'database', '데이터베이스', 'rdbms'] },
  { id: 'redis', label: 'Redis', aliases: ['레디스'], terms: ['redis', '레디스'] },
  { id: 'mongodb', label: 'MongoDB', aliases: ['mongo db', '몽고db'], terms: ['mongodb', 'nosql'] },
  { id: 'elasticsearch', label: 'Elasticsearch', aliases: ['elastic search', 'opensearch', '엘라스틱서치'], terms: ['elasticsearch', 'opensearch'] },
  { id: 'kafka', label: 'Kafka', aliases: ['카프카'], terms: ['kafka', '메시지 큐'] },
  { id: 'rabbitmq', label: 'RabbitMQ', aliases: ['메시지 큐', 'message queue'], terms: ['rabbitmq', '메시지 큐', 'message queue'] },
  { id: 'rest-api', label: 'REST API', aliases: ['rest', 'restapi', 'rest api', 'restful api', 'restful'], terms: ['rest', 'rest api', 'restful', '멱등성'] },
  { id: 'msa', label: 'MSA', aliases: ['microservices', 'microservice', '마이크로서비스'], terms: ['msa', '마이크로서비스', 'microservice'] },
  { id: 'jvm', label: 'JVM', aliases: ['자바 가상 머신'], terms: ['jvm'] },
  { id: 'security', label: '보안', aliases: ['보안', '정보보호'], terms: ['보안', 'security', 'tls', 'https', '인증', 'jwt'] },
  { id: 'network', label: '네트워크', aliases: ['네트워크', '네트워킹'], terms: ['네트워크', 'tcp', 'http', 'dns', 'cors'] },
  { id: 'algorithm', label: '알고리즘', aliases: ['algorithms', '알고리즘', '코테', '코딩테스트', 'coding-test'], courses: ['ct'], terms: ['알고리즘', '탐색', '정렬'] },
  { id: 'backend', label: '백엔드', aliases: ['백엔드', 'server'], terms: ['백엔드'] },
  { id: 'docker', label: 'Docker', aliases: ['도커'], terms: ['docker'] },
  { id: 'kubernetes', label: 'Kubernetes', aliases: ['k8s', 'eks', '쿠버네티스'], terms: ['kubernetes', 'k8s'] },
  { id: 'linux', label: 'Linux', aliases: ['리눅스', 'unix', '유닉스'], terms: ['linux', 'unix'] },
  { id: 'git', label: 'Git', aliases: ['깃', 'github', 'gitlab'], terms: ['git', 'github'] }
];

const RULE_BY_KEY = new Map();
for (const rule of RULES) {
  RULE_BY_KEY.set(rule.id, rule);
  for (const alias of rule.aliases || []) {
    if (!RULE_BY_KEY.has(alias)) RULE_BY_KEY.set(alias, rule);
  }
}

function normalize(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TOKEN_LEN);
}

function resolveRule(token) {
  if (RULE_BY_KEY.has(token)) return RULE_BY_KEY.get(token);
  const hyphened = token.replace(/\s+/g, '-');
  if (RULE_BY_KEY.has(hyphened)) return RULE_BY_KEY.get(hyphened);
  return { id: token, label: token, aliases: [], courses: [], terms: [token], adHoc: true };
}

// "?skills=java,sql,spring-boot" and "?q=spring boot" → normalized requests.
export function parseSkillQuery(search) {
  const params = new URLSearchParams(search || '');
  const skillsRaw = params.get('skills') || '';
  const qRaw = params.get('q') || '';
  const requests = [];
  const seen = new Set();

  const add = function (value, kind) {
    const token = normalize(value);
    if (!token || seen.has(token) || requests.length >= MAX_REQUESTS) return;
    seen.add(token);
    requests.push({ value: token, kind: kind, rule: resolveRule(token) });
  };

  for (const part of skillsRaw.slice(0, 512).split(',')) add(part, 'skill');

  const q = normalize(qRaw);
  if (q) {
    if (RULE_BY_KEY.has(q)) {
      add(q, 'q');
    } else {
      for (const word of q.split(' ')) add(word, 'q');
    }
  }

  return { active: requests.length > 0, requests: requests };
}

function escapeRegex(term) {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ASCII/alphanumeric terms need word boundaries so "java" does not match
// "javascript" and "sql" does not match "mysql". Korean terms use substring.
function termTester(term) {
  if (/^[a-z0-9+#./\- ]+$/.test(term)) {
    const rx = new RegExp('(?:^|[^a-z0-9])' + escapeRegex(term) + '(?![a-z0-9])');
    return function (text) { return rx.test(text); };
  }
  return function (text) { return text.includes(term); };
}

function textOf(value) {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

function fieldsFor(mod, item) {
  const meta = [item.sub, item.stageName, item.catName, item.platform, item.level].filter(Boolean).join(' ');
  let body = '';
  if (mod === 'ct' || mod === 'sq') body = [item.syntax, item.hint, item.why].filter(Boolean).join(' ');
  else if (mod === 'jg') body = [item.trap, item.cote].filter(Boolean).join(' ');
  else body = [item.analogy, item.follow].filter(Boolean).join(' ');
  return {
    title: textOf(item.title),
    meta: meta.toLowerCase(),
    summary: textOf(item.summary),
    body: body.toLowerCase()
  };
}

function matchScore(fields, tester) {
  if (tester(fields.title)) return 10;
  if (tester(fields.meta)) return 6;
  if (tester(fields.summary)) return 4;
  if (tester(fields.body)) return 2;
  return 0;
}

// Filter the four public subjects for the parsed query. Returns grouped,
// scored results and per-request match counts. The interview vault is never
// part of `mods` input and is excluded by PUBLIC_MODS regardless.
export function filterStudyData(mods, parsed) {
  const requests = (parsed && parsed.requests) || [];
  const result = {
    active: requests.length > 0,
    requested: [],
    unmatched: [],
    groups: [],
    total: 0
  };
  if (!requests.length || !mods) return result;

  const buckets = new Map(PUBLIC_MODS.map(function (mod) { return [mod, []]; }));
  const compiled = requests.map(function (req) {
    const rule = req.rule;
    return {
      value: req.value,
      id: rule.id,
      label: rule.label || req.value,
      courses: rule.courses || [],
      testers: (rule.terms || []).map(termTester)
    };
  });

  for (const mod of PUBLIC_MODS) {
    const items = (mods[mod] && Array.isArray(mods[mod].items)) ? mods[mod].items : [];
    let order = 0;
    for (const item of items) {
      const fields = fieldsFor(mod, item);
      const entry = { mod: mod, id: item.id, item: item, score: 0, matched: [], order: order++ };
      for (const req of compiled) {
        let best = 0;
        if (req.courses.includes(mod)) best = 5;
        for (const tester of req.testers) {
          const s = matchScore(fields, tester);
          if (s > best) best = s;
        }
        if (best > 0) {
          entry.score += best;
          if (!entry.matched.includes(req.value)) entry.matched.push(req.value);
        }
      }
      if (entry.score > 0) buckets.get(mod).push(entry);
    }
  }

  for (const req of compiled) {
    let count = 0;
    for (const mod of PUBLIC_MODS) {
      for (const entry of buckets.get(mod)) if (entry.matched.includes(req.value)) count++;
    }
    result.requested.push({ value: req.value, id: req.id, label: req.label, matched: count });
    if (count === 0) result.unmatched.push(req.value);
  }

  for (const mod of PUBLIC_MODS) {
    const list = buckets.get(mod);
    if (!list.length) continue;
    list.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    result.groups.push({ mod: mod, items: list, total: list.length });
    result.total += list.length;
  }
  // Show the subject with the most matches first; ties keep tab order.
  result.groups.sort(function (a, b) {
    return b.total - a.total || PUBLIC_MODS.indexOf(a.mod) - PUBLIC_MODS.indexOf(b.mod);
  });

  return result;
}
