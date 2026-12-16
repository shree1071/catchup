# CatchUp Offline Triage Engine

CatchUp ships a deterministic, local-first engine under `src/lib/` that parses
multi-platform chat exports, extracts decisions and action items, scores
urgency, and prepares shareable digests — all without sending raw messages to a
third-party service. The modules are plain TypeScript with zero runtime
dependencies and are covered by Vitest suites in `tests/`.

## Modules

| Module | Responsibility |
| --- | --- |
| `conversationParser.ts` | Parses Slack, Teams, Discord, WhatsApp and plain transcripts into `ParsedMessage[]`; resolves timestamps and computes chat statistics. |
| `heuristicTriage.ts` | Rule-based extraction of action items, decisions, mentions, deadlines and questions; collects urgency signals and produces a `TriageReport`. |
| `priorityScoring.ts` | Explainable P0–P3 scoring with weighted factors, category caps, role/channel boosts and exponential time decay. |
| `threadAnalysis.ts` | Groups messages into threads, measures response latency (median/p90), extracts keywords and finds unanswered questions. |
| `deadlineParser.ts` | Converts natural-language due phrases ("before 4 PM today", "by EOD", "next Friday", ISO dates) into concrete timestamps with urgency buckets. |
| `actionItemStore.ts` | Immutable action-item lifecycle: deduplication, status transitions, audit history, dependencies, assignee grouping and stats. |
| `searchEngine.ts` | In-memory BM25 search with stemming, quoted phrases, filters (`from:`, `channel:`, `after:`, `before:`), highlighting and spelling suggestions. |
| `teamAnalytics.ts` | Participation balance (Gini), burst detection, after-hours load, 0–100 health score and recommendations. |
| `digestBuilder.ts` | Composes Markdown, plain-text and JSON executive digests, Slack-length-safe messages and notification previews. |
| `exportFormats.ts` | RFC 4180 CSV, RFC 5545 iCalendar, Slack Block Kit payloads, Markdown checklists and safe JSON exports. |
| `localStore.ts` | Namespaced Web Storage wrapper with schema migrations, TTL, in-memory fallback and snapshot import/export. |
| `index.ts` | Barrel re-exporting the entire engine. |

## Usage

```ts
import { buildDigestFromTranscript } from './lib';

const { digest, report } = buildDigestFromTranscript(rawTranscript, {
  channel: '#war-room',
  includeQuestions: true,
});

console.log(report.urgency, report.actions);
console.log(digest.markdown);
```

## Design guarantees

- **Deterministic**: inject `referenceDate` / `now` to make timestamp and
  deadline calculations reproducible in tests.
- **Privacy-first**: no module performs network I/O; storage uses the browser's
  local storage when available and falls back to memory.
- **Fail-safe**: parsers and stores return empty results or `null` on invalid
  input instead of throwing.
- **Strictly typed**: passes `tsc -b` with `strict`, `noUncheckedIndexedAccess`
  and `verbatimModuleSyntax` enabled.

## Testing

```bash
npx tsc -b
npx vitest run
```
