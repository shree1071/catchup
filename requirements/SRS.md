# Software Requirements Specification (SRS)
## Project: CatchUp — Intelligent Communication Triage System
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**CO Mapping:** CO1, CO3, CO5 | **SDG Mapping:** SDG 9 (Industry, Innovation & Infrastructure)  
**Repository:** [github.com/shree1071/catchup](https://github.com/shree1071/catchup)

---

### 1. Problem Statement
In fast-paced modern engineering, corporate, and open-source teams, asynchronous messaging systems (Slack, Microsoft Teams, Notion) produce overwhelming volumes of communication daily. Software engineers and team leads face **"The Unread Problem"**:
- **Information Fragmentation & Fatigue:** Missing critical P0 production incidents, security alerts, and system degradations buried under hundreds of non-urgent status pings.
- **Lost Action Items:** Commitments, deliverables, and assignments made in passing threads are overlooked, delaying project releases.
- **Context Recovery Penalty:** Team members returning from focused work, meetings, or offline status waste 30 to 45 minutes manually parsing multi-channel threads to answer *"What did I miss?"*.
- **Privacy & Compliance Violations:** Traditional cloud AI copilots require transmitting sensitive internal message logs to third-party proprietary clouds, violating strict enterprise compliance frameworks (HIPAA, SOC 2, ISO 27001).

---

### 2. Objectives
1. Provide **instant executive summarization** of unread workspace chat threads categorized by priority (P0 Outage/Urgent, P1 Decision/Blocker, P2 FYI/Routine).
2. Automate extraction of **action items, deliverables, and assignees** from unstructured chat threads.
3. Automatically identify and extract **upcoming meetings, syncs, and schedule commitments**.
4. Support **dual-engine AI routing**:
   - **Groq LPU (Language Processing Unit):** Cloud accelerated sub-second inference.
   - **Ollama Edge AI (BYOM):** 100% local, air-gapped, zero-telemetry edge processing for total privacy.
5. Provide multi-channel integration via **Composio / Model Context Protocol (MCP)** across Slack, Teams, and Notion without storing credentials on third-party servers.

---

### 3. Stakeholder Analysis
| Stakeholder | Role & Responsibility | Needs & Expectations |
| :--- | :--- | :--- |
| **Engineering Leads / Managers** | Oversees team velocity, deliverables, sprint goals | Fast status aggregation, clear risk alerts, zero missed blocker threads |
| **Software Developers** | Focuses on deep work, coding, resolving tasks | Minimal context switching, rapid catch-up, clear action item checklists |
| **Enterprise Security / Compliance** | Enforces data sovereignty and confidentiality | Local-first processing option (Ollama), no unauthorized data retention, encrypted tokens |
| **Project Evaluators / Faculty** | Assesses software engineering rigor and execution | Traceability between requirements, design models, version control, and ethics |

---

### 4. Project Scope
#### In-Scope:
- Ingestion of live workspace conversations via Composio MCP integration (Slack, Microsoft Teams, Notion).
- Real-time client-side triage and heuristic classification (Outage/Incident, Decision Needed, Action Item, FYI).
- Natural language query interface powered by dual AI providers (Groq LPU and local Ollama daemon).
- Dedicated executive views: *Catch-Up Summary*, *Assignments*, and *Meetings*.
- Keyboard-first Command Center (⌘K Command Palette, ⌘J AI Chat, ⌘U Triage Modal).
- In-memory rate limiting and security headers for API proxy endpoints.

#### Out-of-Scope:
- Full bi-directional message drafting and publishing without explicit human-in-the-loop confirmation.
- Persistent database hosting of raw employee chat histories (adheres to local-first zero-storage privacy).
- Voice or video meeting transcription ingestion (focuses on text communication channels).

---

### 5. Assumptions and Dependencies
- **Assumptions:**
  1. Users have access to modern evergreen web browsers supporting Web Standards and modern JavaScript (ES2022+).
  2. For local privacy mode, Ollama is locally installed and running at `http://localhost:11434` with an open-weight model (e.g., `llama3.2`, `deepseek-r1:8b`).
  3. API keys for Groq and Composio are provided through secure environment variables (`.env`).
- **Dependencies:**
  1. React 19.2, TypeScript 6.0, Vite 8.3, Tailwind CSS v4.3.
  2. Bun runtime and package manager.
  3. Composio MCP for workspace tool invocation.
  4. Groq REST API & Ollama local REST API.

---

### 6. Requirements Specification

#### 6.1 Functional Requirements (FR)
- **FR-01: Workspace Authentication & Ingestion:** The system shall authenticate with collaboration tools (Slack, Teams, Notion) via OAuth 2.0 / MCP and ingest recent message histories securely.
- **FR-02: Urgency & Sentiment Triage:** The system shall analyze messages and classify conversations into urgency levels: `P0 - Critical`, `P1 - High`, `P2 - Moderate`, and `P3 - Low`.
- **FR-03: Action Item Extraction:** The system shall parse conversational text to identify discrete action items, assignees, and deadlines.
- **FR-04: Meeting Schedule Extraction:** The system shall detect proposed and scheduled meeting times, attendees, and topics, rendering them in a dedicated calendar agenda view.
- **FR-05: Dual AI Engine Switching:** The system shall allow real-time runtime toggling between Groq Cloud LPU inference and Local Ollama BYOM execution without page refresh.
- **FR-06: Command Palette Navigation:** The system shall provide keyboard-first command execution (⌘K / Ctrl+K) for instant feature navigation, model selection, and channel filtering.
- **FR-07: Offline Heuristic Fallback:** If internet connectivity or LLM API keys are unavailable, the system shall provide rule-based regex extraction and heuristic triage without crashing.

#### 6.2 Non-Functional Requirements (NFR)
- **NFR-01 (Performance & Latency):** Groq LPU inference shall return conversational summaries within 1.5 seconds under normal network conditions.
- **NFR-02 (Security & Privacy):** Raw message payloads shall not be persisted to any centralized remote database. Zero API keys shall be leaked into public client bundles.
- **NFR-03 (Reliability & Testability):** The codebase shall achieve >90% test suite pass rate across unit and integration tests (enforced via Vitest / Bun test).
- **NFR-04 (Usability & Accessibility):** The UI shall support full keyboard navigation, high-contrast visual hierarchy (dark mode #040506 with #ff6363 accents), and screen-reader compatible semantics.
- **NFR-05 (Maintainability):** Fully typed in TypeScript strict mode with modular component separation, standard ESLint rules, and zero circular dependencies.
