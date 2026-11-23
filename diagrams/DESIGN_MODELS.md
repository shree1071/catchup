# Stage 4: Software Design and Modeling Specification
**Course:** Software Engineering — Continuous Comprehensive Assessment (CCA)  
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
Decomposes Process 0.0 into major functional processes and intermediate stores.

```mermaid
flowchart TD
    User([User / Engineering Lead])
    Workspace([Workspace Platforms: Slack / Teams / Notion])
    GroqEngine([Groq LPU Cloud])
    OllamaEngine([Ollama Local Daemon])

    subgraph CatchUp System Boundary
        P1[1.0 Workspace Ingestion & OAuth Orchestrator]
        P2[2.0 Message Preprocessing & Anonymizer]
        P3[3.0 AI Inference Router & Prompt Builder]
        P4[4.0 Structured JSON Parser & Urgency Classifier]
        P5[5.0 Command Palette & Reactive Presenter]

        D1[(D1: Session State & Config)]
        D2[(D2: Sanitized Message Cache)]
        D3[(D3: Triage Artifacts Store)]
    end

    User -->|Connect Auth & Channels| P1
    Workspace <-->|OAuth Handshake & Fetch History| P1
    P1 -->|Raw Message Payloads| P2
    P2 -->|Sanitize & Strip Secrets| D2
    
    User -->|Trigger ⌘U Triage / Chat Query| P5
    P5 -->|Query Intent| P3
    D2 -->|Fetch Cached Messages| P3
    D1 <-->|Read/Update Provider Choice| P3
    
    P3 -->|LPU Inference Request| GroqEngine
    GroqEngine -->|Streaming Completion| P4
    P3 -->|Local Edge REST Request| OllamaEngine
    OllamaEngine -->|Air-Gapped Completion| P4
    
    P4 -->|Store Categorized Items| D3
    D3 -->|Render Summaries, Actions & Meetings| P5
    P5 -->|Display Rich UI to User| User
```

---

#### 1.3 DFD Level 2 (Decomposition of Process 4.0: Structured Triage & Classification)
Focuses specifically on how raw completions are balanced, validated, and classified.

```mermaid
flowchart TD
    RawInput[Raw AI Stream / Response Text] --> P4_1[4.1 Syntax Extraction & JSON Normalizer]
    P4_1 -->|Extracted JSON Block| P4_2[4.2 Schema Validator & Fallback Evaluator]
    
    P4_2 -->|Schema Valid| P4_3[4.3 Priority & Urgency Scoring Engine]
    P4_2 -->|Parse Error / Malformed| P4_4[4.4 Heuristic Regex Fallback Parser]
    
    P4_3 --> P4_5[4.5 Entity Segregator: Actions vs Meetings vs Summaries]
    P4_4 --> P4_5
    
    P4_5 --> OutP0[(Urgent P0 Alerts)]
    P4_5 --> OutAct[(Action Items & Assignees)]
    P4_5 --> OutMtg[(Calendar Syncs & Meetings)]
```

---

### 2. Data Dictionary

| Data Element / Store Name | Type | Description | Structure / Field Specification |
| :--- | :--- | :--- | :--- |
| **`ChatMessage`** | Composite | Ingested individual message from collaboration platform | `{ id: string, sender: string, content: string, timestamp: number, channel: string, avatarUrl?: string }` |
| **`UrgencyLevel`** | Enumeration | Categorization priority for conversational threads | `'URGENT' \| 'ATTENTION' \| 'LOW'` |
| **`ActionItem`** | Composite | Discrete task extracted from conversation | `{ id: string, task: string, owner: string, deadline?: string, priority: 'High' \| 'Medium' \| 'Low', completed: boolean }` |
| **`MeetingSchedule`** | Composite | Extracted event or synchronous discussion | `{ id: string, title: string, time: string, day: string, attendees: string[], sourceChannel: string }` |
| **`TriageResult`** | Composite | Comprehensive summary output of an analyzed channel | `{ summary: string, urgency: UrgencyLevel, actionItems: ActionItem[], keyDecisions: string[], missedMentions: string[] }` |
| **`AIProvider`** | Enumeration | Active model inference routing provider | `'groq' \| 'ollama'` |
| **`D1: Session State`** | In-Memory Store | Holds ephemeral user choices, active channel selection, and theme settings | Stored in React local state and browser `sessionStorage` (zero disk write of confidential data). |
| **`D2: Sanitized Cache`** | In-Memory Buffer | Temporary buffer holding message arrays for active analysis window | Automatically purged when switching channels or terminating session. |

---

### 3. Transaction / UML Sequence Diagram

#### Scenario: User Initiates "What Did I Miss?" Executive Triage (⌘U)
##### A. Normal Execution Flow (Successful Triage via Cloud LPU)
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Lead
    participant UI as Frontend App (Hero / ⌘U Modal)
    participant Proxy as Serverless Proxy (/api/chat)
    participant Groq as Groq LPU Cloud Engine
    participant Composio as Composio MCP Gateway
    participant Slack as Enterprise Slack / Teams

    Note over User,UI: State: IDLE -> FETCHING_WORKSPACE
    User->>UI: Clicks "Catch Up on Chats" / Presses ⌘U
    UI->>Composio: Request recent channel history (#all-inmodel)
    Composio->>Slack: Fetch messages via OAuth session
    Slack-->>Composio: Return 25 latest thread messages
    Composio-->>UI: Return message array
    
    Note over UI: State: SANITIZING_PAYLOAD -> INFERENCE_PENDING
    UI->>UI: Sanitize text & construct prompt with system instructions
    UI->>Proxy: POST /api/chat with messages & LPU model tag
    Proxy->>Proxy: Enforce in-memory rate limit & origin check
    Proxy->>Groq: Forward authenticated completion request
    Groq-->>Proxy: Return JSON triage payload
    Proxy-->>UI: Return 200 OK with TriageResult
    
    Note over UI: State: PARSING_TRIAGE -> DISPLAYING_RESULTS
    UI->>UI: Parse JSON, render P0 badges, action items, and meetings
    UI-->>User: Display interactive Executive Triage Modal
```

##### B. Alternative & Edge-Case Flows (Air-Gapped Local BYOM & Network Failure Fallback)
```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Lead
    participant UI as Frontend App (Hero / ⌘U Modal)
    participant Proxy as Serverless Proxy (/api/chat)
    participant Ollama as Local Ollama Daemon (:11434)
    participant Heuristic as Client Heuristic Engine

    alt Path 1: Local Air-Gapped Mode (Ollama BYOM)
        Note over User,UI: State: LOCAL_MODE_ACTIVE
        User->>UI: Selects "Ollama (Llama 3.2 / DeepSeek R1)"
        UI->>Ollama: POST http://localhost:11434/api/generate
        Ollama-->>UI: Return local streaming inference
        Note over UI: State: DISPLAYING_LOCAL_TRIAGE
        UI-->>User: Display air-gapped summary with Zero-Egress badge
    else Path 2: Network Outage / Cloud API Failure / Invalid JSON
        Note over User,UI: State: CLOUD_ERROR_DETECTED
        UI->>Proxy: POST /api/chat
        Proxy-->>UI: 503 Service Unavailable / Rate Limit Exceeded
        Note over UI: State: TRIGGERING_HEURISTIC_FAILOVER
        UI->>Heuristic: Invoke localHeuristicSummarizer(chatContent)
        Heuristic-->>UI: Return deterministic regex-parsed actions & P0 alerts
        Note over UI: State: DISPLAYING_FALLBACK_RESULTS
        UI-->>User: Display cached triage with "Offline Heuristic Mode" badge
    end
```

#### Key State Transitions
During the executive triage lifecycle, the system moves across these deterministic states:
1. `IDLE`: User viewing workspace overview or landing page.
2. `FETCHING_WORKSPACE`: Ingestion of recent message streams from Slack/Teams through Composio MCP.
3. `SANITIZING_PAYLOAD`: Client-side scrubbing of authentication tokens, PII, and formatting into token-efficient context.
4. `INFERENCE_PENDING`: Request dispatched to selected engine (Groq Cloud LPU or Ollama Local Daemon).
5. `PARSING_TRIAGE`: Normalizing raw model completion into typed JSON schema (`TriageResult`).
6. `TRIGGERING_HEURISTIC_FAILOVER`: Triggered automatically if cloud API fails, rate limit is struck, or network is disconnected.
7. `DISPLAYING_RESULTS`: Active presentation in modal with urgent P0 badges, interactive checkboxes, and meeting agendas.

---

### 4. System Component and Layered Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────────┐
│                   PRESENTATION LAYER (Client Browser)                  │
│  React 19 • Tailwind CSS v4 • Geist Mono & Inter • Raycast Crimson UI  │
│  ├── Navigation & ⌘K Palette (CommandPaletteModal.tsx)                 │
│  ├── Hero & Tactical Visualizer (Hero.tsx, RaycastHeroScene.tsx)       │
│  ├── Executive Views: Catch-Up Summary, Assignments & Meetings         │
│  └── Dual-Engine Control Panel (Ollama BYOM vs Groq Switcher)          │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │ HTTPS / Localhost Fetch
┌────────────────────────────────────▼───────────────────────────────────┐
│               APPLICATION & EDGE LOGIC (Vite / Node / Edge)            │
│  ├── Workspace Connector Service (workspaceConnectorService.ts)        │
│  ├── Dual-Engine AI Routing Service (groqService.ts)                   │
│  ├── Heuristic Triage & Regex Fallback (catchupAnalyzer.ts)            │
│  └── Zero-Dependency Markdown Formatter (markdownMessage.ts)           │
└──────────────────┬─────────────────────────────────┬───────────────────┘
                   │                                 │
┌──────────────────▼─────────────┐     ┌─────────────▼───────────────────┐
│   SERVERLESS BACKEND PROXY     │     │     LOCAL AIR-GAPPED SYSTEM     │
│   (Vercel Edge Functions)      │     │      (User's Workstation)       │
│  ├── /api/chat.js (Groq Proxy) │     │  ├── Ollama Service (:11434)    │
│  ├── /api/composio.js (MCP)    │     │  ├── Llama 3.2 / DeepSeek R1    │
│  └── In-Memory Rate Limiter    │     │  └── Zero Telemetry Egress      │
└──────────────────┬─────────────┘     └─────────────────────────────────┘
                   │
┌──────────────────▼─────────────────────────────────────────────────────┐
│                 EXTERNAL CLOUD SERVICES & COLLABORATION                │
│  ├── Groq LPU Cloud (OpenAI GPT-OSS, Llama 3.3 70B, Gemma 2)           │
│  ├── Composio Platform Gateway (Managed MCP Authentication)            │
│  └── Collaboration Workspaces (Slack API, Teams API, Notion API)       │
└────────────────────────────────────────────────────────────────────────┘
```

#### Scalability & Deployment Assessment:
- **Deployment Strategy:** Frontend static assets and serverless proxies are deployed to Vercel's global Edge Network, ensuring sub-50ms TTFB globally.
- **Client Latency:** Bundles are chunked via dynamic imports (`lazy()` for Chatbot, Connect Hub, and Modals) with code-splitting reducing initial download to <150 KB.
- **Bottlenecks & Mitigation:** Third-party LLM rate limits are mitigated by proxy caching, rate limit headers (`X-RateLimit-Limit: 60`), and seamless local Ollama fallback.
