# CONTINUOUS COMPREHENSIVE ASSESSMENT (CCA) — FINAL PROJECT REPORT
# Course: Software Engineering
## Project Title: CatchUp — Intelligent Communication Triage System
**Assessment Type:** CCA – Team Activity | **Total Marks:** 20  
**Course Outcomes (COs):** CO1 (Requirements & Models), CO3 (Software Design & Architecture), CO5 (Ethics, Professionalism & Standards)  
**UN Sustainable Development Goal:** SDG 9 – Industry, Innovation, and Infrastructure  
**Date of Submission:** November 2026  

---

### Team Information & Contributions
| Team Member Name | USN / Student ID | Primary Role | Core Contributions |
| :--- | :--- | :--- | :--- |
| **Shreeharsha (Lead)** | Team Lead | Full-Stack & AI Systems Lead | System architecture, dual-engine AI pipeline (Groq + Ollama), Composio MCP integration, security headers & Vercel deployment. |
| **Team Member 2** | Evaluator / Analyst | Systems Analyst & QA Lead | Requirements gathering (SRS), user persona modeling, Vitest test suite automation, and heuristic fallback validation. |
| **Team Member 3** | Designer / Modeler | Software Architect & UX | DFD decomposition (Level 0, 1, 2), sequence diagram with state transitions, component architecture, and Raycast-style UI design. |
| **Team Member 4** | Project / Ethics Lead | Scrum Master & Ethics Officer | Agile sprint planning (WBS, Gantt, RACI), ethical risk register (privacy, zero storage, bias mitigation), and presentation walkthrough. |

---

### Project Repository & Tracking Links
- **GitHub Repository:** [https://github.com/shree1071/catchup](https://github.com/shree1071/catchup)
- **Live Deployment:** [https://catchup22.vercel.app](https://catchup22.vercel.app)
- **Project Tracking Board:** [https://github.com/shree1071/catchup/projects](https://github.com/shree1071/catchup) (GitHub Projects / Trello Kanban Workflow)

---

## 1. Introduction & Problem Statement
Modern enterprise collaboration tools (Slack, Microsoft Teams, Notion) have created unprecedented communication volume. Knowledge workers experience **"The Unread Bottleneck"**:
- Critical production outages (P0) get lost in casual chatter.
- Explicit action items, deadlines, and deliverables are buried in lengthy threads.
- Returning team members expend 30 to 45 minutes manually triaging channels to answer *"What did I miss?"*.
- Traditional cloud copilots require leaking proprietary corporate chats to third-party cloud data centers, violating HIPAA, SOC 2, and corporate data sovereignty policies.

**Objectives:** CatchUp addresses this by providing an executive, local-first operational command center that:
1. Instantly categorizes unread messages into P0 (Urgent/Outage), P1 (Decisions/Blockers), and P2 (FYI).
2. Extracts discrete action items, assignees, and deadlines into an interactive checklist.
3. Automatically scans and schedules upcoming meetings mentioned across team channels.
4. Provides a **Dual-Engine AI Pipeline**: Cloud LPU ultra-high throughput (Groq) or 100% Local-First Edge AI (Ollama BYOM) with zero cloud data egress.

---

## 2. Requirements & Scope
- **Stakeholders:** Engineering Leads, Software Developers, Enterprise Security & Compliance Officers, Academic Evaluators.
- **Scope:** Ingestion of Slack, Microsoft Teams, and Notion messages via Composio Model Context Protocol (MCP); heuristic and LLM-driven urgency classification; keyboard-driven UI (⌘K / ⌘J / ⌘U); and air-gapped local processing.
- **Detailed SRS Reference:** See [`requirements/SRS.md`](../requirements/SRS.md) for full Functional and Non-Functional requirement matrices.

---

## 3. Selected Software Process Model
- **Process Model:** Agile Scrum hybridized with Incremental Prototyping.
- **Justification:** Rapidly evolving AI APIs (Groq SDK, Ollama daemon, Composio MCP) required iterative 1-to-2 week sprints. Building working increments enabled immediate ergonomic evaluation of the command palette and validation of the dual-engine fallback before full integration.
- **Detailed Reference:** See [`planning/PROCESS_MODEL.md`](../planning/PROCESS_MODEL.md).

---

## 4. Project Plan, Scheduling & Risk Management
- **Work Breakdown Structure (WBS):** 5 high-level milestones encompassing 10 core engineering and documentation tasks.
- **Schedule:** 8-week structured roadmap with milestone gates for architecture, implementation, automated QA, and security audits.
- **Risk Mitigation:** Proactive handling of API rate limits (via local Ollama fallback), token leakage (via serverless proxy isolation), and LLM hallucinations (via structured JSON schemas and heuristic regex fallbacks).
- **Detailed Reference:** See [`planning/PROJECT_PLAN.md`](../planning/PROJECT_PLAN.md).

---

## 5. Software Design & Modeling
- **Data Flow Diagrams:**
  - *Level 0 (Context):* Single-process view delineating the system boundary between workspace entities, users, and AI engines.
  - *Level 1 (Subsystems):* Decomposes ingestion, sanitization, AI routing, parsing, and UI presentation.
  - *Level 2 (Triage Engine):* Models syntax validation, urgency scoring, and heuristic failovers.
- **Data Dictionary:** Formal specification of `ChatMessage`, `TriageResult`, `ActionItem`, and `MeetingSchedule`.
- **UML Sequence Diagram:** Complete transaction walkthrough of the ⌘U executive triage flow.
- **Layered Architecture:** 4-tier model (Presentation, Application Edge, Serverless Proxy / Local Daemon, External Hubs).
- **Detailed Reference:** See [`diagrams/DESIGN_MODELS.md`](../diagrams/DESIGN_MODELS.md).

---

## 6. Tools, Collaboration & Version Control Workflow
- **Version Control & Repository:** Git and GitHub (`main` branch protected, structured commits following Conventional Commits format, e.g., `feat:`, `fix:`, `docs:`, `test:`).
- **Testing & Quality Assurance:** Automated test suites implemented with **Vitest / Bun test** (31 automated unit and integration tests verifying security hygiene, environment configuration, and formatting utilities).
- **Build & Package Management:** Bun runtime, TypeScript strict mode (`tsc -b` clean build), Vite 6 bundling, and Tailwind CSS v4 styling.

---

## 7. Ethical and Professional Considerations
- **Privacy & Data Protection:** Zero remote persistence of chat histories. Client-side volatile memory processing with local air-gapped execution for full GDPR/HIPAA compliance.
- **Security Engineering:** Serverless proxy endpoints with in-memory sliding window rate limiting (60 req/min per IP), strict origin validation, and absence of client-exposed secrets.
- **Fairness, Accuracy & Accountability:** Explicit source citations, verbatim grounding, and transparent UI disclaimers preserving human-in-the-loop oversight.
- **Detailed Reference:** See [`report/ETHICAL_CONSIDERATIONS.md`](../report/ETHICAL_CONSIDERATIONS.md).

---

## 8. Conclusion & Future Enhancements
CatchUp successfully proves that modern workspace communication overload can be solved without compromising enterprise confidentiality. Future iterations will explore localized on-device fine-tuning for team-specific acronyms, integration with local SQLite vector databases for semantic search, and expanding Composio toolkits to GitHub Pull Request triage.
