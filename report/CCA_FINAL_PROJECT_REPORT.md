<div align="center">

# BMS INSTITUTE OF TECHNOLOGY & MANAGEMENT
### (Autonomous Under VTU)
**Yelahanka, Bengaluru – 560 119**

---

## DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING

### CCA REPORT
ON
### **“SignalBrief: Privacy-First Dual-Engine Communication Intelligence & Triage System”**

**2026–27 (Odd Sem)**  
**SOFTWARE ENGINEERING AND PROJECT MANAGEMENT (BCS501)**

---

### Submitted By

| Student Name | USN |
| :--- | :--- |
| **Marella Venkata Deepak** | `1TD24CS154` |
| **Mujawar Zaid Siraj** | `1TD24CS164` |
| **Shreeharsha** | `1BY24CS269` |
| **Ayush Gupta** | `1TE24CS079` |

---

### Course Coordinator

| |
| :---: |
| **`Prof. Chandana D M.`** |
| `Course Faculty – BCS501` |
| Department of CSE |
| BMSIT&M, Bengaluru–560 119 |

**Semester / Section:** 5th Sem 'O' (Division-5) | **2026–2027**

</div>

---

## Rubrics for Evaluation

| Sl. No. / Criterion | 4 – Excellent | 3 – Good | 2 – Satisfactory | 1 – Needs Improvement | Max |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **1. Process Model Selection & Application** | Model appropriately selected, justified and correctly applied | Model selected and applied appropriately | Model selected but application is limited | Model selection / application is inappropriate | **4** |
| **2. Project Planning & Scheduling** | Clear and complete plan with tasks, milestones and schedule | Good plan with most details covered | Basic plan with some details missing | Incomplete or unclear plan | **4** |
| **3. Software Design / Modelling** | Design/model is clear, relevant and well-structured | Design/model is appropriate with minor gaps | Basic design/model presented | Design / model is unclear or incomplete | **3** |
| **4. Use of Project Management Tools (Git)** | Tool used effectively for project planning and tracking | Tool used appropriately | Basic use of tool demonstrated | Tool usage is minimal / unclear | **3** |
| **5. Ethical & Professional Considerations** | Relevant ethical issues clearly identified and addressed | Major ethical issues identified | Basic ethical considerations presented | Ethical considerations are inadequate | **3** |
| **6. Presentation & Team Participation** | Clear presentation with excellent teamwork and participation | Good presentation and teamwork | Adequate presentation with limited participation | Poor presentation / team participation | **3** |
| **TOTAL** | | | | | **20** |

---

## Evaluation Sheet

| Student Name | | Marella Venkata Deepak | Mujawar Zaid Siraj | Shreeharsha | Ayush Gupta |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Student USN** | | `1TD24CS154` | `1TD24CS164` | `1BY24CS269` | `1TE24CS079` |
| **Sl. No.** | **Criterion** | | | | |
| 1 | Process Model Selection & Application | | | | |
| 2 | Project Planning & Scheduling | | | | |
| 3 | Software Design / Modelling | | | | |
| 4 | Use of Project Management Tools (Git) | | | | |
| 5 | Ethical & Professional Considerations | | | | |
| 6 | Presentation & Team Participation | | | | |
| | **TOTAL (Max: 20)** | | | | |

---

## Contents

| Sl. No. | Title | Section |
| :---: | :--- | :---: |
| 1 | **Introduction** — Problem statement, Objectives, Scope, Stakeholders | [Section 1](#1-introduction) |
| 2 | **Requirements** — Functional Requirements, Non-functional Requirements, Assumptions | [Section 2](#2-requirements) |
| 3 | **Selected Process Model** — Diagram, Phases/Iterations, Justification | [Section 3](#3-selected-process-model) |
| 4 | **Project Plan** — WBS, Task allocation, Schedule, Milestones and risks | [Section 4](#4-project-plan) |
| 5 | **Software Design** — DFD Level 0/1/2, Data dictionary, Sequence/transaction diagram, Architecture diagram | [Section 5](#5-software-design) |
| 6 | **Tools and Collaboration** — Trello/OpenProject board, GitHub Repository, Contribution Evidence | [Section 6](#6-tools-and-collaboration) |
| 7 | **Ethical and Professional Considerations** — Issues, Impact, Mitigation | [Section 7](#7-ethical-and-professional-considerations) |
| 8 | **Conclusion and References** — Summary, Limitations, Cited Sources | [Section 8](#8-conclusion-and-references) |

---

### Project Metadata & Links
- **Course Outcomes (COs):** CO1, CO3, CO5
- **SDG Mapping:** SDG 9 – Industry, Innovation and Infrastructure
- **GitHub Repository:** [https://github.com/shree1071/catchup](https://github.com/shree1071/catchup)
- **Live Application:** [https://catchup22.vercel.app](https://catchup22.vercel.app)

---

## 1. Introduction

### 1.1 Problem Statement
In fast-paced engineering, corporate, and academic teams, asynchronous messaging platforms (Slack, Microsoft Teams, Notion) generate massive daily message volumes. Team members and technical leads face **"The Unread Problem"** (*"What Did I Miss?"*):
- **Incident Obfuscation:** Critical production outages (`P0`) and urgent escalations are buried beneath casual pings and status updates.
- **Lost Deliverables:** Action items, code review requests, and deadlines mentioned informally inside long threads are frequently missed.
- **Context Recovery Latency:** Engineers returning from deep focus, meetings, or time off spend 30 to 45 minutes manually scanning multiple channels to rebuild context.
- **Privacy & Compliance Barriers:** Standard cloud AI assistants send confidential team chat histories to external proprietary servers, creating security and compliance risks (SOC 2, HIPAA, corporate NDA constraints).

### 1.2 Objectives
1. **Priority-Driven Summarization:** Categorize unread channel threads into actionable urgency tiers (`P0 - Critical`, `P1 - High`, `P2 - Moderate`, `P3 - Low`).
2. **Automated Extraction:** Parse unstructured conversations into discrete **Action Items**, **Missed `@mentions`**, **Key Decisions**, and **Upcoming Meetings**.
3. **Dual-Engine AI Architecture:** Provide runtime switching between **Groq Cloud LPU** acceleration (sub-second cloud inference) and **Ollama Edge AI (BYOM — Bring Your Own Model)** for 100% air-gapped local processing.
4. **Secure Workspace Ingestion:** Connect to collaboration hubs (Slack, Microsoft Teams, Notion) via **Composio Model Context Protocol (MCP)** through hardened serverless proxies without persisting raw message logs to any remote database.
5. **Offline Resilience:** Provide deterministic local heuristic fallback (`localHeuristicSummarizer`) when offline or when cloud API keys are unavailable.

### 1.3 Scope
**In-Scope:**
- Workspace channel and message ingestion via Composio MCP (`/api/composio.js`) and OAuth 2.0 session links.
- Dual-engine AI triage and conversational Q&A (`groqService.ts` + `/api/chat.js` + local Ollama REST bridge).
- Dedicated interactive views: **Catch-Up Summary**, **Assignments**, **Meetings**, **⌘U Live Triage Modal**, and **⌘K Command Palette**.
- Automated security hardening: CSP/HSTS headers (`vercel.json`), IP rate limiting, request payload limits, and zero-dependency Markdown formatting (`MarkdownMessage.tsx`).

**Out-of-Scope:**
- Autonomous posting or mutating workspace state without explicit user approval.
- Centralized remote database storage of user conversation histories (the system is intentionally stateless/local-first).
- Audio/video call transcription (scope is limited to text-based workspace channels and documents).

### 1.4 Stakeholders
| Stakeholder | Role & Interest | Key Expectations |
| :--- | :--- | :--- |
| **Engineering Leads / Managers** | Monitor project blockers, team progress, and sprint risks | Instant executive digest, zero missed critical escalations |
| **Software Developers** | Resolve assigned tasks with minimal context switching | Fast ⌘K/⌘U triage, clear action items and `@mention` highlights |
| **Security & Compliance Officers** | Enforce confidentiality and prevent credential leaks | Local Ollama option, serverless proxy isolation, no persistent chat DB |
| **Course Coordinator / Evaluators** | Assess SEPM (BCS501) alignment across design, planning, and ethics | Complete traceability across SRS, models, Git history, and ethical rigor |

---

## 2. Requirements

*(Detailed standalone specification available in [`requirements/SRS.md`](../requirements/SRS.md))*

### 2.1 Functional Requirements
- **FR-01 (Workspace Authentication & Ingestion):** Authenticate with Slack, Teams, and Notion via Composio MCP (`COMPOSIO_MANAGE_CONNECTIONS` / `COMPOSIO_MULTI_EXECUTE_TOOL`) and retrieve recent channel threads.
- **FR-02 (Urgency & Sentiment Triage):** Classify analyzed channel threads into `P0 - Critical`, `P1 - High`, `P2 - Moderate`, or `P3 - Low` with a one-sentence justification (`urgencyReason`).
- **FR-03 (Action Item & Decision Extraction):** Extract concrete `actionItems` (with `assignee`, `priority`, and `deadline`) alongside team `decisions` and `missedMentions`.
- **FR-04 (Meeting & Schedule Detection):** Identify scheduled syncs, times, and attendees and present them inside the **Meetings** and **Deadlines** panels.
- **FR-05 (Dual AI Engine Switching):** Support runtime selection between **Groq LPU** (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) and local **Ollama** (`llama3.2`, `deepseek-r1:8b`, `llama3.1`, `mistral`, `qwen2.5:7b`).
- **FR-06 (Keyboard-First Command Center):** Provide global shortcuts: `⌘K` (Command Palette), `⌘J` (AI Copilot), `⌘U` (Teams/Channel Catch-Up Modal), and `⌘Z` (Automation Catalog).
- **FR-07 (Deterministic Offline Fallback):** Trigger `localHeuristicSummarizer` seamlessly when running offline, without an API key, or when JSON parsing fails.

### 2.2 Non-Functional Requirements
- **NFR-01 (Low Latency):** Groq LPU responses target `< 1.5s` latency; client views use `React.lazy` route splitting and manual vendor chunking for fast initial load.
- **NFR-02 (Security & Data Containment):** Zero remote database storage of chat logs; API keys isolated in server environment variables; serverless endpoints enforce CORS validation, payload size limits (`64 KB` on `/api/chat.js`, `10 KB` on `/api/composio.js`), and IP rate limiting (`30 req/min` and `60 req/min`).
- **NFR-03 (Reliability & Testability):** Verified via automated Vitest / Bun unit and integration tests (`31/31` passing) and TypeScript strict compilation (`tsc -b`).
- **NFR-04 (Usability & Visual Contrast):** High-contrast dark tactical UI (`#040506` background, `#ff6363` accents, `Inter` & `Geist Mono` typography) with full keyboard navigation.
- **NFR-05 (Maintainability):** TypeScript strict mode (`noUncheckedIndexedAccess`), modular service layers, React `ErrorBoundary` isolation, and zero-dependency Markdown parsing.

### 2.3 Assumptions
1. Users run a modern browser supporting ES2022+ Web APIs.
2. Users opting for air-gapped local inference have Ollama installed and serving on `http://localhost:11434`.
3. Deployment secrets (`GROQ_API_KEY`, `COMPOSIO_API_KEY`) are supplied via `.env` locally or Vercel project environment variables in production.

---

## 3. Selected Process Model

*(Detailed standalone documentation available in [`planning/PROCESS_MODEL.md`](../planning/PROCESS_MODEL.md))*

### 3.1 Diagram: Agile Scrum with Incremental Prototyping
```
[ Product & Sprint Backlog ]
             │
             ▼
       ┌───────────┐      ┌──────────────┐      ┌─────────────┐
       │ 1. Sprint │ ───► │ 2. Daily     │ ───► │ 3. Feature  │
       │ Planning  │      │ Standup/Sync │      │ Increment   │
       └───────────┘      └──────────────┘      └─────────────┘
             ▲                                         │
             │             ┌──────────────┐            ▼
             │             │ 5. Sprint    │     ┌─────────────┐
             └──────────── │ Review &     │ ◄── │ 4. Vitest & │
                           │ Retrospect   │     │ Security QA │
                           └──────────────┘     └─────────────┘
```

### 3.2 Phases / Iterations
1. **Sprint 1 — Core Foundation & UI Shell:** Established React 19 + TypeScript + Vite 8 + Tailwind v4 baseline, dark command-center design tokens, Hero visualizer, and `⌘K` Command Palette.
2. **Sprint 2 — Workspace Ingestion (Composio MCP):** Implemented `/api/composio.js` proxy, multi-account Slack connector loop, and live channel history ingestion.
3. **Sprint 3 — Dual-Engine AI & Heuristic Fallback:** Built `groqService.ts` supporting Groq cloud LPU, local Ollama REST proxy, chain-of-thought `<think>` parsing, and deterministic `localHeuristicSummarizer` fallback.
4. **Sprint 4 — Security Hardening, Feature Views & QA:** Added `/api/chat.js` proxy, rate limiting, `vercel.json` CSP/HSTS headers, `Catch-Up Summary` / `Assignments` / `Meetings` views, and 31 automated Vitest checks.

### 3.3 Justification
- **Evolving External AI & MCP APIs:** Rapidly changing LLM endpoints and Composio MCP tool schemas made rigid upfront Waterfall planning impractical; short iterative sprints enabled continuous validation against real API responses.
- **UX Ergonomics Validation:** Designing a keyboard-driven triage center (`⌘K` / `⌘U`) required working incremental prototypes evaluated against real Slack message noise.
- **Risk-First Security Evolution:** Incremental delivery allowed isolating sensitive API keys behind serverless proxies and adding automated credential-scanning tests before shipping production builds.

---

## 4. Project Plan

*(Detailed standalone documentation available in [`planning/PROJECT_PLAN.md`](../planning/PROJECT_PLAN.md))*

### 4.1 Work Breakdown Structure (WBS)
```
1.0 SignalBrief AI System Development
├── 1.1 Requirements Engineering & Scope Definition (SRS, Stakeholders, FR/NFR)
├── 1.2 System Architecture & Design (DFD L0/L1/L2, Data Dictionary, Sequence, Layered Arch)
├── 1.3 Core Engineering & Implementation
│   ├── 1.3.1 Workspace Ingestion Layer (api/composio.js, workspaceConnectorService.ts)
│   ├── 1.3.2 Dual-Engine AI Core (api/chat.js, groqService.ts)
│   └── 1.3.3 Frontend Command Center (ChatbotView, TeamsCatchUpModal, CommandPaletteModal)
├── 1.4 Verification & Security QA (Vitest 31 tests, tsc -b, CSP/Rate Limiting)
└── 1.5 Project Governance & Documentation (Git history, Ethics Register, CCA Report)
```

### 4.2 Task Allocation
| Task ID | Deliverable / Activity | Owner / Role | Duration | Status |
| :--- | :--- | :--- | :---: | :---: |
| **T-01** | Problem formulation, stakeholder analysis & SRS | Shreeharsha & Marella Venkata Deepak | 3 Days | Done |
| **T-02** | Process model justification & WBS scheduling | Ayush Gupta (Scrum Master) | 2 Days | Done |
| **T-03** | DFD Level 0, 1, 2, Data Dictionary & UML Sequence | Mujawar Zaid Siraj (Architect) | 4 Days | Done |
| **T-04** | Composio MCP proxy & multi-account Slack connector | Shreeharsha (Lead) | 5 Days | Done |
| **T-05** | Dual-engine AI pipeline (Groq + Ollama + Heuristic) | Shreeharsha (Lead) | 4 Days | Done |
| **T-06** | Frontend Command UI, Feature Views & Markdown engine | Shreeharsha & Mujawar Zaid Siraj | 6 Days | Done |
| **T-07** | Automated Vitest suite & security hardening | Marella Venkata Deepak (QA) | 4 Days | Done |
| **T-08** | Ethical risk register, final CCA report & demo deck | All Team Members (Team 7) | 4 Days | Done |

### 4.3 Schedule (Gantt Chart)
```mermaid
gantt
    title SignalBrief Development Schedule (BCS501 CCA)
    dateFormat  YYYY-MM-DD
    section Planning & Requirements
    Problem Definition & SRS            :done,    s1, 2026-10-01, 2026-10-05
    Process Model & WBS Plan            :done,    s2, 2026-10-06, 2026-10-08
    section Design & Architecture
    DFD L0-L2 & Sequence Modeling       :done,    s3, 2026-10-09, 2026-10-14
    Layered Architecture & Security Spec:done,    s4, 2026-10-15, 2026-10-18
    section Implementation
    Composio MCP & Serverless Proxies   :done,    s5, 2026-10-19, 2026-10-25
    Groq LPU & Ollama Edge Integration  :done,    s6, 2026-10-26, 2026-11-01
    Command Center UI & Feature Views   :done,    s7, 2026-11-02, 2026-11-15
    section Testing & Submission
    Vitest Suite & Security Audits      :done,    s8, 2026-11-16, 2026-11-23
    BMSIT&M Final CCA Report & Review   :active,  s9, 2026-11-24, 2026-12-08
```

### 4.4 Milestones and Risks
**Key Milestones:** `M1` SRS & Process Sign-off → `M2` Design Models Baseline → `M3` Live Slack + Dual-AI Integration → `M4` 31/31 Passing Test Suite & Security Hardening → `M5` Final CCA Report & Oral Demo.

| Risk ID | Risk Description | Score (S×P) | Mitigation Implemented |
| :--- | :--- | :---: | :--- |
| **RSK-01** | Cloud LLM API downtime or rate-limit hit during demo | **12** (4×3) | Local Ollama BYOM routing + deterministic `localHeuristicSummarizer` fallback. |
| **RSK-02** | Accidental secret/API key leak in frontend bundle or Git | **10** (5×2) | Serverless `/api/*` proxies, `.gitignore` rules, and automated Vitest secret scanner (`tests/security.test.ts`). |
| **RSK-03** | OAuth account mismatch across Slack workspaces | **9** (3×3) | Multi-account execution loop (`slack_hin-gonne` → `slack_pory-uvito`) + fresh OAuth redirect link generator. |
| **RSK-04** | LLM hallucination of deadlines or action items | **8** (4×2) | Strict JSON schema prompt, source channel attribution, and human-in-the-loop disclaimer. |

---

## 5. Software Design

*(Complete modeling details available in [`diagrams/DESIGN_MODELS.md`](../diagrams/DESIGN_MODELS.md))*

### 5.1 DFD Level 0, Level 1, and Level 2

**Level 0 (Context Diagram):**
```
       ┌─────────────────────────────┐
       │   Enterprise User / Lead    │
       └─────────────────────────────┘
              │               ▲
     Queries, │               │ Summaries, Action Items,
     Commands │               │ P0 Outage Alerts
              ▼               │
       ┌─────────────────────────────┐
       │             0.0             │
       │    CATCHUP AI COPILOT       │
       └─────────────────────────────┘
         ▲      ▲             ▲      ▲
Messages │      │ OAuth       │      │ JSON Triage /
& Feeds  ▼      ▼ Tokens      ▼      ▼ Completions
┌──────────────────────┐   ┌───────────────────────────┐
│ External Workspaces  │   │ Dual AI Inference Engines │
│ Slack / Teams /      │   │ • Groq LPU (Cloud)        │
│ Notion (via Composio)│   │ • Ollama Daemon (Local)   │
└──────────────────────┘   └───────────────────────────┘
```

**Level 1 (System Decomposition):**
```mermaid
flowchart TD
    User([User / Engineering Lead])
    Workspace([Slack / Teams / Notion])
    GroqEngine([Groq LPU Cloud])
    OllamaEngine([Ollama Local Daemon])

    subgraph SignalBrief System Boundary
        P1[1.0 Workspace Ingestion & OAuth Orchestrator]
        P2[2.0 Message Preprocessing & Context Builder]
        P3[3.0 AI Inference Router & Prompt Builder]
        P4[4.0 Structured JSON Parser & Urgency Classifier]
        P5[5.0 Command Palette & Reactive Presenter]

        D1[(D1: Session State)]
        D2[(D2: Active Message Cache)]
        D3[(D3: Triage Artifacts)]
    end

    User -->|Connect Auth & Channels| P1
    Workspace <-->|OAuth & History| P1
    P1 -->|Raw Payloads| P2
    P2 -->|Formatted Context| D2
    User -->|⌘U / Chat Query| P5
    P5 -->|Query Intent| P3
    D2 -->|Cached Messages| P3
    D1 <-->|Provider Config| P3
    P3 -->|Cloud Request| GroqEngine
    GroqEngine -->|Completion| P4
    P3 -->|Local Request| OllamaEngine
    OllamaEngine -->|Completion| P4
    P4 -->|Typed Summary| D3
    D3 -->|Render UI| P5
    P5 -->|Output| User
```

**Level 2 (Decomposition of Process 4.0 — Structured Triage & Classification):**
```mermaid
flowchart TD
    RawInput[Raw AI Completion / Offline Trigger] --> P4_1[4.1 Syntax Extraction & JSON Normalizer]
    P4_1 -->|Extracted JSON| P4_2[4.2 Schema Validator & Fallback Evaluator]
    P4_2 -->|Valid JSON| P4_3[4.3 Priority & Urgency Scorer]
    P4_2 -->|Parse Error / Offline| P4_4[4.4 Heuristic Fallback: localHeuristicSummarizer]
    P4_3 --> P4_5[4.5 Entity Segregator]
    P4_4 --> P4_5
    P4_5 --> OutP0[(P0-P3 Alerts)]
    P4_5 --> OutAct[(ActionItems)]
    P4_5 --> OutMtg[(MissedMentions & Deadlines)]
```

### 5.2 Data Dictionary
| Entity / Type | Category | Field Specification (Verified in `src/services/`) |
| :--- | :--- | :--- |
| `ChatMessage` | Composite | `{ id: string, role: 'user' \| 'assistant' \| 'system', content: string, reasoning?: string, timestamp: number, metrics?: Metrics }` |
| `LiveMessage` | Composite | `{ id?: string, ts: string, user: string, userName?: string, text: string, channel: string, channelName: string, timeFormatted: string, category?: 'alert' \| 'decision' \| 'task' \| 'general' }` |
| `TeamsCatchUpSummary` | Composite | `{ channelName: string, totalMessages: number, unreadCount: number, urgencyLevel: 'P0 - Critical' \| 'P1 - High' \| 'P2 - Moderate' \| 'P3 - Low', urgencyReason: string, tldr: string[], decisions: string[], actionItems: ActionItem[], missedMentions: MentionItem[], deadlines: DeadlineItem[], participants: string[], metrics: Metrics, isLocalFallback?: boolean, providerUsed?: AIProvider, modelUsed?: string }` |
| `ActionItem` | Composite | `{ id: string, task: string, assignee: string, priority: 'P0' \| 'P1' \| 'P2', deadline?: string, completed: boolean }` |
| `AIProvider` | Enumeration | `'groq' \| 'ollama' \| 'local'` |

### 5.3 Sequence / Transaction Diagram (Normal & Alternative Error Flows)
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Lead
    participant UI as Frontend (TeamsCatchUpModal)
    participant Composio as /api/composio
    participant Chat as /api/chat
    participant Groq as Groq LPU Cloud
    participant Ollama as Local Ollama (:11434)
    participant Heuristic as localHeuristicSummarizer

    Note over User,UI: State: IDLE -> FETCHING_WORKSPACE
    User->>UI: Triggers ⌘U Catch-Up Triage
    UI->>Composio: Fetch channel history
    Composio-->>UI: Return LiveMessage[]

    alt Cloud LPU Mode (Normal Flow)
        Note over UI: State: INFERENCE_PENDING (Groq)
        UI->>Chat: POST /api/chat (30 req/min rate limit)
        Chat->>Groq: Authenticated LPU inference
        Groq-->>Chat: Structured JSON completion
        Chat-->>UI: 200 OK (TeamsCatchUpSummary)
    else Local BYOM Mode (Alternative Flow)
        Note over UI: State: LOCAL_MODE_ACTIVE (Ollama)
        UI->>Ollama: POST /api/ollama (llama3.2 / deepseek-r1:8b)
        Ollama-->>UI: Zero-egress local inference
    else API Failure / Offline (Error Flow)
        Note over UI: State: TRIGGERING_HEURISTIC_FAILOVER
        UI->>Heuristic: Execute deterministic regex triage
        Heuristic-->>UI: Return fallback summary (isLocalFallback: true)
    end

    Note over UI: State: DISPLAYING_RESULTS
    UI-->>User: Render P0 alerts, decisions, action items & deadlines
```

### 5.4 Architecture Diagram
```
┌────────────────────────────────────────────────────────────────────────┐
│                   PRESENTATION LAYER (Client Browser)                  │
│  React 19.2 • Tailwind CSS v4.3 • Geist Mono & Inter                   │
│  ├── Navbar & ⌘K Command Palette (CommandPaletteModal.tsx)             │
│  ├── Hero & Shader Visualizer (Hero.tsx, RaycastHeroScene.tsx)         │
│  ├── Executive Views (ChatbotView.tsx: Summary, Assignments, Meetings) │
│  └── Zero-Dependency Markdown Renderer (MarkdownMessage.tsx)           │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │ HTTPS / Localhost Fetch
┌────────────────────────────────────▼───────────────────────────────────┐
│               APPLICATION & EDGE LOGIC (Vite 8 / TypeScript)           │
│  ├── workspaceConnectorService.ts (Slack, Teams, Notion ingestion)     │
│  ├── groqService.ts (Dual AI router + localHeuristicSummarizer)        │
│  └── zapierMcpService.ts (Workspace automation tool catalog)           │
└──────────────────┬─────────────────────────────────┬───────────────────┘
                   │                                 │
┌──────────────────▼──────────────┐     ┌────────────▼───────────────────┐
│   SERVERLESS BACKEND PROXY      │     │     LOCAL AIR-GAPPED SYSTEM    │
│   (Vercel Serverless Functions) │     │      (User's Workstation)       │
│  ├── /api/chat.js (30 req/min)  │     │  ├── Ollama Service (:11434)   │
│  ├── /api/composio.js (60/min)  │     │  ├── llama3.2 / deepseek-r1:8b │
│  └── Origin CORS & Payload Caps │     │  └── Zero Telemetry Egress     │
└──────────────────┬──────────────┘     └────────────────────────────────┘
                   │
┌──────────────────▼─────────────────────────────────────────────────────┐
│                 EXTERNAL CLOUD SERVICES & COLLABORATION                │
│  ├── Groq LPU Cloud (openai/gpt-oss-20b, gpt-oss-120b, qwen3.8-27b)    │
│  ├── Composio Platform Gateway (Managed MCP Authentication)            │
│  └── Collaboration Workspaces (Slack API, Teams API, Notion API)       │
└────────────────────────────────────────────────────────────────────────┘
```
- **Deployment & Scalability:** Static bundle served over Vercel Edge Network with dynamic route code splitting (`React.lazy`); serverless proxies isolate credentials and enforce rate limiting (`30 req/min` on `/api/chat.js`, `60 req/min` on `/api/composio.js`), while local Ollama offloads heavy enterprise inference entirely to client hardware.

---

## 6. Tools and Collaboration

### 6.1 Project Tracking Board
- **Tool Used:** GitHub Projects / Trello Kanban Workflow (`Backlog` → `To Do` → `In Progress` → `Review` → `Done`).
- **Task Tracking:** Every deliverable (`SRS`, `DFD`, `Groq/Ollama Router`, `Composio Proxy`, `Vitest Security Suite`) was tracked with owners, milestones, and acceptance checks.

### 6.2 GitHub Repository Structure
- **Repository URL:** [https://github.com/shree1071/catchup](https://github.com/shree1071/catchup)
- **Organized Folder Hierarchy:**
  - `/src` — React 19 UI components, TypeScript services, and configuration
  - `/api` — Serverless proxy endpoints (`chat.js`, `composio.js`)
  - `/tests` — 8 automated Vitest test suites (`31` passing test cases)
  - `/requirements`, `/planning`, `/diagrams`, `/report`, `/presentation` — Structured SEPM CCA deliverables

### 6.3 Contribution Evidence
- **Commit History:** Follows Conventional Commits (`feat:`, `fix:`, `perf:`, `docs:`, `refactor:`, `test:`), including key milestones `f01567a` (security headers), `a772e91` (rate limiting & 31 passing tests), `10ae78a` (multi-account Slack execution), `15136fa` (Summary/Assignments/Meetings views), and `4307004` / `df41012` (SEPM CCA deliverables).
- **Automated Verification:** `bunx tsc -b` passes cleanly; `bun test` executes **31 tests across 8 files (`322 expect()` assertions) with 0 failures**.

| Team Member (USN) | Role | Documented Evidence & Ownership |
| :--- | :--- | :--- |
| **Marella Venkata Deepak** (`1TD24CS154`) | Systems Analyst & QA Lead | SRS requirements, test scenario validation, heuristic fallback verification |
| **Mujawar Zaid Siraj** (`1TD24CS164`) | Software Architect & UX Modeler | DFD Level 0–2, Data Dictionary, UML Sequence diagrams, layered architecture |
| **Shreeharsha** (`1BY24CS269`) | Team Lead & Full-Stack AI Engineer | Git commits (`shree1071`), serverless proxies, Groq/Ollama engine, UI implementation |
| **Ayush Gupta** (`1TE24CS079`) | Scrum Master & Ethics Officer | WBS, Gantt schedule, Risk Register, Ethical Governance & presentation guide |

---

## 7. Ethical and Professional Considerations

*(Detailed standalone analysis available in [`report/ETHICAL_CONSIDERATIONS.md`](../report/ETHICAL_CONSIDERATIONS.md))*

### 7.1 Ethical Issues, Impact, and Mitigation
| Area | Issue Identified | Potential Impact | Technical & Process Mitigation |
| :--- | :--- | :--- | :--- |
| **Privacy & Data Protection** | Processing internal employee chat logs containing PII or confidential specs. | Unauthorized data disclosure; GDPR / HIPAA compliance breaches. | **Zero Remote Database:** Chat logs live only in volatile browser memory; **Ollama BYOM** keeps 100% of inference offline on the user's workstation. |
| **Security & Secrets** | Credential leakage or endpoint abuse on AI/MCP proxies. | API key theft, quota exhaustion, unauthorized workspace reads. | Credentials isolated in `.env` / server env; `/api/*` rate limiters (`30` & `60 req/min`), origin CORS checks, payload caps, and automated secret-scan tests in `tests/security.test.ts`. |
| **Accuracy & Hallucination** | AI inventing deadlines, assignees, or urgent incidents. | Operational confusion and missed real deliverables. | Strict JSON schema prompts grounded in verbatim channel text, fallback to deterministic regex (`localHeuristicSummarizer`), and UI verification disclaimers. |
| **Fairness & Accessibility** | Bias against non-native phrasing; inaccessible controls for keyboard users. | Misprioritized updates; exclusion of keyboard-only users. | Objective keyword/action extraction instructions; complete keyboard-first navigation (`⌘K`, `⌘J`, `⌘U`). |
| **Intellectual Property** | Unattributed third-party libraries or assets. | Licensing conflicts. | All open-source dependencies (`React`, `Tailwind CSS`, `Lucide`, `Three.js`, `Vite`, `Vitest`) tracked transparently in `package.json`. |

### 7.2 Professional Accountability
The team follows the **ACM/IEEE Software Engineering Code of Ethics**, ensuring human-in-the-loop transparency (*SignalBrief assists decisions rather than executing unverified actions*), honest limitation reporting, and collaborative attribution.

---

## 8. Conclusion and References

### 8.1 Summary
SignalBrief demonstrates how software engineering principles—iterative Scrum planning, balanced DFD and sequence modeling, strict TypeScript contracts, automated security testing, and ethical local-first design—combine to solve workplace communication overload without sacrificing enterprise privacy.

### 8.2 Limitations
1. **Volatile Session Persistence:** Intentionally omits a persistent cloud database; closing the browser session clears temporary summary caches.
2. **Text-Channel Focus:** Currently targets Slack, Microsoft Teams, and Notion text streams rather than audio/video meeting recordings.
3. **Local Hardware Dependency (Ollama Mode):** Running 7B–8B local models smoothly requires sufficient workstation RAM/VRAM; slower machines automatically fall back to Groq Cloud or deterministic heuristics.

### 8.3 Cited Sources
1. Pressman, R. S., & Maxim, B. R. *Software Engineering: A Practitioner's Approach* (9th ed.), McGraw-Hill.
2. Sommerville, I. *Software Engineering* (10th ed.), Pearson Education.
3. ACM/IEEE-CS Joint Task Force. *Software Engineering Code of Ethics and Professional Practice*.
4. Groq API Documentation — LPU Inference Engine: [https://console.groq.com/docs](https://console.groq.com/docs)
5. Ollama Local LLM Documentation: [https://ollama.com](https://ollama.com)
6. Composio Model Context Protocol (MCP) Documentation: [https://docs.composio.dev](https://docs.composio.dev)
7. React 19, Vite, Tailwind CSS v4, and Vitest Official Documentation.
