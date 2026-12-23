# Study Deck

백엔드 신입 준비를 위한 개인 학습 허브입니다. Vanilla HTML / CSS / ES Modules 로 빌드 과정 없이 동작하며 GitHub Pages 로 제공됩니다.

- 사이트: https://henu-1004.github.io/study-deck/

## 구성

| 탭 | 내용 | 파일 |
|---|---|---|
| 홈 | 전체 진행률, 과목별 카드, 빠른 이어하기 | `index.html`, `js/app.js` |
| 코테 | Java 코테 문제 12개 (코드 작성·메모·모범 답안 접기) | `data/coding.json` |
| Java | Java 문법 32개 (핵심 정리·함정·연관 코테) | `data/java.json` |
| SQL | SQL 실전 12문제 | `data/sql.json` |
| CS | CS 면접 35주제 (1분 퀴즈·꼬리질문) | `data/cs.json` |
| 면접 | 비밀번호로 잠긴 개인 면접 대비 12문항 | `data/interview.enc.json` (암호문만 저장) |

## 기능

- **인라인 AI 튜터 (BYOK)**: 설정에서 본인 Gemini API 키를 입력하면 현재 항목의 문제·코드·메모를 자동 컨텍스트로 연결해 개념 설명 / 힌트만 / 내 코드·답변 채점 모드를 제공합니다. 키는 이 브라우저의 `localStorage`(`sd_gemini_key`)에만 저장되며, 응답은 SSE 스트리밍으로 표시되고 항목별 기록은 `sd_chat_<id>`에 저장됩니다.
  - 모델: `gemini-3.8-flash`(기본), `gemini-3.5-flash-lite`, `gemini-2.5-flash-lite`
  - 모범 답안과 CS 퀴즈 정답은 AI 컨텍스트에서 제외됩니다.
- **면접 탭 잠금**: Web Crypto API 로 PBKDF2-SHA256(600,000회) + AES-256-GCM 복호화. 복호화 결과는 메모리에만 두며 저장하지 않습니다. 15분 미사용 또는 `잠금` 버튼으로 다시 잠깁니다. (잠금은 서버 인증이 아닌 공개 암호문에 대한 비밀번호 잠금입니다.)
- **진도 백업**: 설정에서 진도·메모·코드·AI 대화를 JSON으로 내보내기/불러오기 (API 키와 면접 자료는 제외).
- **방문자 통계 (GoatCounter, 선택)**: `js/app.js` 의 `GOATCOUNTER_CODE` 값을 본인 사이트 코드로 바꾸면 `https://<code>.goatcounter.com/count` 로 집계를 보냅니다. 기본값 `goatcounter` 는 자리표시자라 스크립트를 로드하지 않습니다.

## 잡보드 연결 (공개 학습 자료)

- `?skills=java,sql,spring-boot`처럼 공고에서 정규화한 기술 ID만 전달합니다(쉼표 구분, 대소문자 무시, 최대 8개). `?q=스프링` 같은 자유 검색어도 지원합니다.
- 진입하면 요청한 기술과 제목·태그·요약이 맞는 공개 과목·주제·문제를 홈에서 바로 **필터링해** 보여줍니다. 상단 배너에 기술별 매칭 수와 매칭이 없어서 아직 자료가 없는 기술을 표시하고, `전체 보기 · 필터 해제` 버튼으로 일반 홈으로 돌아갑니다.
- 매핑은 `js/skill-filter.js`(검색 규칙)와 `js/skill-links.js`(추천 바로가기)에서 관리합니다. Spring Boot는 전용 과정이 아니라 기존 Spring 관련 CS 기초 주제에 연결됩니다.
- 잠긴 면접 자료(`data/interview.enc.json`)는 필터·검색 대상에서 제외하며, 복호화 전에는 어떤 평문도 노출하지 않습니다.
- DB, 계정, API 키, 학습 진행 상태는 두 서비스 사이에 공유하지 않습니다. 쿼리에는 개인 정보나 공고 전문을 넣지 않습니다. 명시적인 해시 링크(`#/list/jg` 등)는 기존대로 동작합니다.

## 배포

`main` 브랜치 루트(`/`)를 GitHub Pages 소스로 사용합니다. 정적 파일뿐이라 별도 빌드 단계가 없습니다.
