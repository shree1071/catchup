# Stage 2: Software Process Model Selection and Justification
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**Project:** CatchUp — Intelligent Communication Triage System

---

### 1. Selected Process Model: Agile Scrum with Incremental Prototyping

For the engineering and development of CatchUp, the team selected an **Agile Scrum framework hybridized with Incremental Prototyping**.

```
[ Sprint Backlog ]
        │
        ▼
  ┌───────────┐      ┌──────────────┐      ┌─────────────┐
  │ 1. Sprint │ ───► │ 2. Daily     │ ───► │ 3. Feature  │
  │ Planning  │      │ Standup/Sync │      │ Development │
  └───────────┘      └──────────────┘      └─────────────┘
        ▲                                         │
        │             ┌──────────────┐            ▼
        │             │ 5. Sprint    │     ┌─────────────┐
        └──────────── │ Review &     │ ◄── │ 4. CI/CD &  │
                      │ Retrospect   │     │ Test Suite  │
                      └──────────────┘     └─────────────┘
```

---

### 2. Justification Against Project Characteristics

| Criterion / Factor | Project Context | Why Agile Scrum + Prototyping is the Optimal Choice |
| :--- | :--- | :--- |
| **Evolving AI API Specifications** | Groq LPU, Ollama local endpoints, and Composio MCP tools are rapidly updated with changing model signatures. | **Iterative cycles** allow immediate adaptation to upstream API updates without invalidating earlier architectural baselines. |
| **Team Size & Velocity** | Small collaborative development team working under intense sprint deadlines. | **Short sprints (1–2 weeks)** and continuous daily check-ins maximize velocity, accountability, and workload distribution. |
| **User Experience Validation** | Cognitive ergonomics (⌘K command bar, triage speed, clutter reduction) require active hands-on testing. | **Working increments / prototypes** allowed testing user response times and UI legibility on real Slack/Teams chat exports. |
| **Risk Mitigation (Privacy & Security)** | Dual-engine requirement (cloud vs air-gapped local) introduced significant architectural edge cases. | Incremental releases allowed the team to isolate and harden cloud API routes before introducing local Ollama proxy hooks. |

---

### 3. Comparison with Alternative Models

- **Waterfall Model (Rejected):** Inappropriate because requirements for LLM prompt engineering, context chunking, and multi-account workspace authentication could not be fully frozen upfront without practical experimentation.
- **Spiral Model (Partially Applicable):** While Spiral is exceptional for high-risk software, its formal overhead and extensive documentation phases are excessively heavy for an agile micro-app sprint.
- **Pure Prototyping (Rejected):** Building throwaway prototypes alone risks poor code quality, lack of automated testing, and weak architectural foundations. Scrum ensures that each prototype increments into production-grade, tested TypeScript code.

---

### 4. Sprint Iterations Summary

- **Sprint 1 (Architecture & Foundation):**
  - Project setup: Vite 8, React 19, TypeScript strict mode, Bun.
  - Setup core design tokens, dark command-center theme, and Raycast-style landing page.
- **Sprint 2 (Workspace Connectors & Composio MCP):**
  - Ingestion layer for Slack channels (`#all-inmodel`, `#inmodel-sales-deals`, etc.).
  - Backend serverless proxy (`api/composio.js`) with origin-checked CORS and in-memory rate limiting.
- **Sprint 3 (Dual-Engine AI Pipeline):**
  - Groq LPU API integration for ultra-fast cloud summarization.
  - Ollama local daemon bridge (`http://localhost:11434`) for air-gapped BYOM processing.
  - Heuristic offline fallback parser for offline resilience.
- **Sprint 4 (Feature Expansion & Testing):**
  - Dedicated views: Catch-Up Summary, Assignments view, and Meetings extraction.
  - Unit and integration test suites (Vitest / Bun test, 31 tests covering security, config, and markdown).
  - Production deployment to Vercel and security audit.
