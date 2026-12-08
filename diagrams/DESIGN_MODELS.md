# Stage 4: Software Design and Modeling Specification
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**Project:** CatchUp — Intelligent Communication Triage System

---

### 1. Data Flow Diagrams (DFD)

#### 1.1 DFD Level 0 (Context Diagram)
The Context Diagram defines the system boundary for CatchUp, illustrating the primary external entities and high-level data interactions.

```
       ┌─────────────────────────────┐
       │   Enterprise User / Lead    │
       └─────────────────────────────┘
              │               ▲
     Natural  │               │ Executive Summaries,
     Queries, │               │ Action Items &
     Commands │               │ P0 Outage Alerts
              ▼               │
       ┌─────────────────────────────┐
       │                             │
       │           0.0               │
       │       CATCHUP AI            │
       │    TRIAGE COPILOT           │
       │                             │
       └─────────────────────────────┘
         ▲      ▲             ▲      ▲
Channel  │      │ OAuth       │      │ Model Responses /
Metadata │      │ Tokens      │ Prompts│ Generated JSON
& Raw    │      │             │      │
Messages ▼      ▼             ▼      ▼
┌──────────────────────┐   ┌───────────────────────────┐
│ External Workspaces  │   │ Dual AI Inference Engines │
│ Slack / Teams /      │   │ • Groq LPU (Cloud)        │
│ Notion (via Composio)│   │ • Ollama Daemon (Local)   │
└──────────────────────┘   └───────────────────────────┘
```

---

#### 1.2 DFD Level 1 (Decomposition into Major Subsystems)
Decomposes Process 0.0 into major functional processes and intermediate stores while preserving Level 0 input/output balancing.

```mermaid
flowchart TD
    User([User / Engineering Lead])
    Workspace([Workspace Platforms: Slack / Teams / Notion])
    GroqEngine([Groq LPU Cloud])
    OllamaEngine([Ollama Local Daemon])

    subgraph CatchUp System Boundary
        P1[1.0 Workspace Ingestion & OAuth Orchestrator]
        P2[2.0 Message Preprocessing & Context Builder]
        P3[3.0 AI Inference Router & Prompt Builder]
        P4[4.0 Structured JSON Parser & Urgency Classifier]
        P5[5.0 Command Palette & Reactive Presenter]

        D1[(D1: Session State & Config)]
        D2[(D2: Active Message Cache)]
        D3[(D3: Triage Artifacts Store)]
    end

    User -->|Connect Auth & Channels| P1
    Workspace <-->|OAuth Handshake & Fetch History| P1
    P1 -->|Raw Message Payloads| P2
    P2 -->|Normalized Context Strings| D2

    User -->|Trigger ⌘U Triage / Chat Query| P5
    P5 -->|Query Intent| P3
    D2 -->|Fetch Cached Messages| P3
    D1 <-->|Read/Update Provider Choice| P3

    P3 -->|LPU Inference Request| GroqEngine
    GroqEngine -->|Completion Payload| P4
    P3 -->|Local Edge REST Request| OllamaEngine
    OllamaEngine -->|Air-Gapped Completion| P4

    P4 -->|Store Categorized Items| D3
    D3 -->|Render Summaries, Actions & Meetings| P5
    P5 -->|Display Rich UI to User| User
```

---

#### 1.3 DFD Level 2 (Decomposition of Process 4.0: Structured Triage & Classification)
Further decomposes Process 4.0 to illustrate JSON extraction, schema validation, urgency classification, and heuristic failover.

```mermaid
flowchart TD
    RawInput[Raw AI Response Text / Offline Trigger] --> P4_1[4.1 Syntax Extraction & JSON Normalizer]
    P4_1 -->|Extracted JSON Block| P4_2[4.2 Schema Validator & Fallback Evaluator]

    P4_2 -->|Schema Valid| P4_3[4.3 Priority & Urgency Scoring Engine]
    P4_2 -->|Parse Error / Offline / No Key| P4_4[4.4 Heuristic Regex Fallback Parser: localHeuristicSummarizer]

    P4_3 --> P4_5[4.5 Entity Segregator: Decisions vs ActionItems vs MissedMentions]
    P4_4 --> P4_5

    P4_5 --> OutP0[(UrgencyLevel: P0-P3 Alerts)]
    P4_5 --> OutAct[(ActionItems & Assignees)]
    P4_5 --> OutMtg[(Deadlines & Meeting Items)]
```

---

### 2. Data Dictionary

| Data Element / Store Name | Type | Description | Structure / Field Specification (from codebase) |
| :--- | :--- | :--- | :--- |
| **`ChatMessage`** | Composite | Chat turn message in the AI Copilot view (`src/services/groqService.ts`) | `{ id: string, role: 'user' \| 'assistant' \| 'system', content: string, reasoning?: string, timestamp: number, metrics?: { latencyMs, tokensPerSecond?, completionTokens?, totalTokens? } }` |
| **`LiveMessage`** | Composite | Ingested Slack workspace message (`src/services/workspaceConnectorService.ts`) | `{ id?: string, ts: string, user: string, userName?: string, text: string, channel: string, channelName: string, timeFormatted: string, category?: 'alert' \| 'decision' \| 'task' \| 'general' }` |
| **`TeamsMessage`** | Composite | Microsoft Teams channel message (`src/services/workspaceConnectorService.ts`) | `{ id: string, channel: string, author: string, role: string, timeFormatted: string, text: string, level?: 'P0' \| 'P1' \| 'Info', isActionable?: boolean }` |
| **`TeamsCatchUpSummary`** | Composite | Structured executive triage output (`src/services/groqService.ts`) | `{ channelName: string, totalMessages: number, unreadCount: number, urgencyLevel: 'P0 - Critical' \| 'P1 - High' \| 'P2 - Moderate' \| 'P3 - Low', urgencyReason: string, tldr: string[], decisions: string[], actionItems: ActionItem[], missedMentions: MentionItem[], deadlines: DeadlineItem[], participants: string[], metrics: InferenceMetrics, isLocalFallback?: boolean, providerUsed?: AIProvider, modelUsed?: string }` |
| **`ActionItem`** | Composite | Discrete action item extracted from channel messages | `{ id: string, task: string, assignee: string, priority: 'P0' \| 'P1' \| 'P2', deadline?: string, completed: boolean }` |
| **`AIProvider`** | Enumeration | Active model inference routing provider (`src/services/groqService.ts`) | `'groq' \| 'ollama' \| 'local'` |
| **`D1: Session State`** | Ephemeral Store | Holds active workspace session, selected integration, and AI provider preferences | Stored in React state and browser `localStorage` / `sessionStorage`. |
| **`D2: Active Message Cache`** | In-Memory Buffer | Temporary buffer holding channel payloads for active triage window | Exists strictly in volatile browser memory; cleared on reset/tab close. |

---

### 3. Transaction / UML Sequence Diagram

#### Scenario: User Initiates "What Did I Miss?" Executive Triage (⌘U)

##### A. Normal Execution Flow (Successful Triage via Cloud LPU / Serverless Proxy)
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Lead
    participant UI as Frontend App (Hero / TeamsCatchUpModal)
    participant ComposioProxy as Composio Proxy (/api/composio)
    participant Slack as Enterprise Slack / Teams
    participant ChatProxy as Chat Proxy (/api/chat)
    participant Groq as Groq LPU Cloud Engine

    Note over User,UI: State: IDLE -> FETCHING_WORKSPACE
    User->>UI: Clicks "Catch Up on Chats" / Presses ⌘U
    UI->>ComposioProxy: Request recent channel history (e.g., #all-inmodel)
    ComposioProxy->>Slack: Fetch messages via OAuth session
    Slack-->>ComposioProxy: Return recent thread messages
    ComposioProxy-->>UI: Return normalized message array

    Note over UI: State: SANITIZING_PAYLOAD -> INFERENCE_PENDING
    UI->>UI: Format context & construct triage system prompt
    UI->>ChatProxy: POST /api/chat (messages, model: openai/gpt-oss-20b)
    ChatProxy->>ChatProxy: Enforce rate limit (30 req/min) & origin check
    ChatProxy->>Groq: Forward authenticated completion request
    Groq-->>ChatProxy: Return JSON triage payload
    ChatProxy-->>UI: Return 200 OK with completion & metrics

    Note over UI: State: PARSING_TRIAGE -> DISPLAYING_RESULTS
    UI->>UI: Parse JSON, render P0-P3 badges, action items, missed @mentions
    UI-->>User: Display interactive Executive Triage Modal
```

##### B. Alternative & Edge-Case Flows (Air-Gapped Local BYOM & Network Failure Fallback)
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Lead
    participant UI as Frontend App (TeamsCatchUpModal)
    participant ChatProxy as Chat Proxy (/api/chat)
    participant Ollama as Local Ollama Daemon (:11434)
    participant Heuristic as localHeuristicSummarizer (groqService.ts)

    alt Path 1: Local Air-Gapped Mode (Ollama BYOM)
        Note over User,UI: State: LOCAL_MODE_ACTIVE
        User->>UI: Selects "Ollama" (e.g., llama3.2 / deepseek-r1:8b)
        UI->>Ollama: POST /api/ollama or http://localhost:11434/api/chat
        Ollama-->>UI: Return local model inference
        Note over UI: State: DISPLAYING_LOCAL_TRIAGE
        UI-->>User: Display air-gapped summary (Zero-Egress)
    else Path 2: Network Outage / Cloud API Failure / Invalid JSON
        Note over User,UI: State: CLOUD_ERROR_DETECTED
        UI->>ChatProxy: POST /api/chat
        ChatProxy-->>UI: 429 Rate Limit / 503 Unavailable / Network Error
        Note over UI: State: TRIGGERING_HEURISTIC_FAILOVER
        UI->>Heuristic: Invoke localHeuristicSummarizer(chatContent)
        Heuristic-->>UI: Return deterministic regex-parsed actions & P0 alerts
        Note over UI: State: DISPLAYING_FALLBACK_RESULTS
        UI-->>User: Display heuristic triage with isLocalFallback indicator
    end
```

#### Key State Transitions
1. `IDLE`: User viewing landing page or workspace overview.
2. `FETCHING_WORKSPACE`: Ingestion of live message streams through `/api/composio` MCP gateway.
3. `SANITIZING_PAYLOAD`: Formatting message threads into structured context windows.
4. `INFERENCE_PENDING`: Request dispatched to selected engine (Groq Cloud LPU or Ollama Local Daemon).
5. `PARSING_TRIAGE`: Normalizing raw model completion into typed `TeamsCatchUpSummary` JSON schema.
6. `TRIGGERING_HEURISTIC_FAILOVER`: Automatic failover to `localHeuristicSummarizer` if cloud API fails, rate limit triggers, or JSON parsing errors occur.
7. `DISPLAYING_RESULTS`: Active presentation with P0-P3 urgency badges, interactive action checkboxes, and missed mentions.

---

### 4. System Component and Layered Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────────┐
│                   PRESENTATION LAYER (Client Browser)                  │
│  React 19.2 • Tailwind CSS v4.3 • Geist Mono & Inter                   │
│  ├── Navigation & ⌘K Palette (CommandPaletteModal.tsx)                 │
│  ├── Hero & Tactical Visualizer (Hero.tsx, RaycastHeroScene.tsx)       │
│  ├── Executive Views: Catch-Up Summary, Assignments & Meetings         │
│  └── Zero-Dependency Markdown Renderer (MarkdownMessage.tsx)           │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │ HTTPS / Localhost Fetch
┌────────────────────────────────────▼───────────────────────────────────┐
│               APPLICATION & EDGE LOGIC (Vite 8 / TypeScript)           │
│  ├── Workspace Connector Service (workspaceConnectorService.ts)        │
│  ├── Dual-Engine AI & Heuristic Fallback (groqService.ts)              │
│  └── Automation Catalog Service (zapierMcpService.ts)                  │
└──────────────────┬─────────────────────────────────┬───────────────────┘
                   │                                 │
┌──────────────────▼──────────────┐     ┌────────────▼───────────────────┐
│   SERVERLESS BACKEND PROXY      │     │     LOCAL AIR-GAPPED SYSTEM    │
│   (Vercel Serverless Functions) │     │      (User's Workstation)      │
│  ├── /api/chat.js (30 req/min)  │     │  ├── Ollama Service (:11434)   │
│  ├── /api/composio.js (60/min)  │     │  ├── llama3.2 / deepseek-r1:8b │
│  └── Origin CORS & Size Limits  │     │  └── Zero Telemetry Egress     │
└──────────────────┬──────────────┘     └────────────────────────────────┘
                   │
┌──────────────────▼─────────────────────────────────────────────────────┐
│                 EXTERNAL CLOUD SERVICES & COLLABORATION                │
│  ├── Groq LPU Cloud (openai/gpt-oss-20b, gpt-oss-120b, qwen3.8-27b)    │
│  ├── Composio Platform Gateway (Managed MCP Authentication)            │
│  └── Collaboration Workspaces (Slack API, Teams API, Notion API)       │
└────────────────────────────────────────────────────────────────────────┘
```

#### Scalability & Deployment Assessment:
- **Deployment Strategy:** Frontend static assets and `/api/*` serverless handlers are hosted on Vercel Edge Network, backed by strict CSP, HSTS, and security headers in `vercel.json`.
- **Client Latency:** Route-level lazy loading (`React.lazy` for `ChatbotView`, `ConnectedWorkspaceView`, and modals) and manual vendor chunking in `vite.config.ts` keep the initial entry bundle minimal.
- **Bottlenecks & Mitigation:** Third-party LLM rate limits and endpoint abuse are mitigated by IP-based in-memory rate limiters (`30 req/min` on `/api/chat.js`, `60 req/min` on `/api/composio.js`), payload size caps (`64 KB` chat / `10 KB` composio), and client-side failover to Ollama or `localHeuristicSummarizer`.
