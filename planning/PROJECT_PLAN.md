# Stage 3: Project Planning, Scheduling, and Risk Management
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**Project:** CatchUp — Intelligent Communication Triage System

---

### 1. Work Breakdown Structure (WBS)

```
1.0 CatchUp AI System Development
├── 1.1 Requirements Engineering & Scope Definition
│   ├── 1.1.1 Problem formulation & stakeholder identification
│   ├── 1.1.2 Functional & Non-Functional Requirements definition
│   └── 1.1.3 Security & privacy compliance specification
├── 1.2 System Architecture & Design
│   ├── 1.2.1 Data Flow Diagrams (Level 0, 1, 2)
│   ├── 1.2.2 Sequence & state transition modelling
│   └── 1.2.3 Layered component architecture & data dictionary
├── 1.3 Core Engineering & Implementation
│   ├── 1.3.1 Workspace Ingestion Layer (Composio MCP & OAuth)
│   ├── 1.3.2 Dual-Engine AI Service (Groq LPU + Ollama Edge)
│   ├── 1.3.3 Frontend Command Center (⌘K palette, modal triage, feature views)
│   └── 1.3.4 Serverless Proxy Layer (`api/chat.js`, `api/composio.js`)
├── 1.4 Verification & Quality Assurance
│   ├── 1.4.1 Unit & integration testing (Vitest, Bun test)
│   ├── 1.4.2 Security audits (credential scanning, CSP, rate limiting)
│   └── 1.4.3 Browser cross-compatibility & performance benchmarking
└── 1.5 Project Management & Ethical Governance
    ├── 1.5.1 Git workflow, commit hygiene & semantic versioning
    ├── 1.5.2 Ethical risk register & privacy safeguards
    └── 1.5.3 Academic report & oral presentation preparation
```

---

### 2. Task Allocation Matrix & RACI Chart

| Task ID | Task Description | Owner / Role | RACI Status | Est. Duration | Milestone Deliverable |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **T-01** | Stakeholder interviews & SRS documentation | Team Lead / Systems Analyst | **R**esponsible / **A**ccountable | 3 Days | SRS Document v1.0 |
| **T-02** | Process model selection & sprint breakdown | Project Manager / Scrum Master | **R**esponsible / **A**ccountable | 2 Days | Sprint Plan & Process Doc |
| **T-03** | DFD Level 0, 1, 2 & Data Dictionary | Software Architect | **R**esponsible / **C**onsulted | 4 Days | System Design Package |
| **T-04** | Sequence & Architecture Diagrams | Backend / AI Lead | **R**esponsible / **C**onsulted | 3 Days | Component Architecture Diagram |
| **T-05** | Composio MCP Workspace Integration | Backend Engineer | **R**esponsible / **I**nformed | 5 Days | Live Slack/Teams Ingestion |
| **T-06** | Dual-Engine AI Pipeline (Groq & Ollama) | AI / ML Engineer | **R**esponsible / **A**ccountable | 4 Days | Inference & Triage Engine |
| **T-07** | Frontend UI & Command Palette (React 19) | Frontend Specialist | **R**esponsible / **C**onsulted | 6 Days | Interactive Web Application |
| **T-08** | Unit & Integration Test Automation | QA / Test Engineer | **R**esponsible / **A**ccountable | 4 Days | 31 Passing Vitest Specs |
| **T-09** | Security Hardening & Rate Limiting | Security Officer | **R**esponsible / **C**onsulted | 3 Days | Hardened Serverless Endpoints |
| **T-10** | Ethical Risk Register & Final Report | Entire Team | **A**ccountable / **R**esponsible | 4 Days | Final CCA Project Report |

---

### 3. Project Schedule & Milestone Gantt Chart

```mermaid
gantt
    title CatchUp Project Development Schedule
    dateFormat  YYYY-MM-DD
    section Stage 1: Requirements
    Problem Definition & Scope          :done,    des1, 2026-10-01, 2026-10-04
    Stakeholder & Functional Specs      :done,    des2, 2026-10-05, 2026-10-08
    section Stage 2: Architecture
    DFD & Sequence Modeling             :done,    des3, 2026-10-09, 2026-10-14
    Dual-Engine Pipeline Design         :done,    des4, 2026-10-15, 2026-10-18
    section Stage 3: Implementation
    Composio MCP Workspace Ingestion   :done,    des5, 2026-10-19, 2026-10-25
    Groq & Ollama AI Core               :done,    des6, 2026-10-26, 2026-11-01
    Frontend Command Center UI          :done,    des7, 2026-11-02, 2026-11-08
    section Stage 4: Testing & Hardening
    Vitest Suite & Rate Limiting        :done,    des8, 2026-11-09, 2026-11-14
    Security Audits & Docs              :done,    des9, 2026-11-15, 2026-11-19
    section Stage 5: Final Submission
    CCA Report & Live Presentation Prep :active,  des10, 2026-11-20, 2026-11-25
```

---

### 4. Risk Management & Mitigation Register

| Risk ID | Risk Description | Category | Severity (1–5) | Probability (1–5) | Risk Score (S × P) | Proactive Mitigation Strategy |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **RSK-01** | Third-party cloud LLM rate limits or service outage during live demonstration. | Technical | 4 | 3 | **12** | Built offline heuristic fallback parser and local Ollama edge processing (BYOM) requiring zero cloud connectivity. |
| **RSK-02** | Exposure of private API keys in client-side JavaScript bundles. | Security | 5 | 2 | **10** | Implemented serverless proxy architecture (`/api/chat`, `/api/composio`) and automated secret scanning tests in Vitest. |
| **RSK-03** | Third-party OAuth token expiration across Slack / Teams integrations. | Operational | 3 | 3 | **9** | Dynamic OAuth link generation with multi-account fallback loop (`slack_hin-gonne` → `slack_pory-uvito`). |
| **RSK-04** | Excessive browser latency when parsing large unread conversation histories. | Performance | 3 | 2 | **6** | Client-side lazy-loading, code splitting, message chunking, and memoized React 19 components. |
| **RSK-05** | Misinterpretation of critical operational messages due to AI hallucination. | Ethical / Quality | 4 | 2 | **8** | Grounding summaries strictly in verbatim message snippets, structured JSON schemas, and clear confidence badges. |
