# Oral Demonstration & Presentation Walkthrough Guide
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**Project:** CatchUp — Intelligent Communication Triage System  
**Presentation Time:** 10–12 Minutes + Q&A

---

### Slide Deck / Talk Track Structure

| Slide / Topic | Key Points to Present | Live Demonstration Action | Speaker Role |
| :---: | :--- | :--- | :--- |
| **1. Title & Team** | Project title, problem formulation ("The Unread Problem"), Course Outcomes (CO1, CO3, CO5), SDG 9 alignment. | Open live landing page at [catchup22.vercel.app](https://catchup22.vercel.app) | Member 1 (Lead) |
| **2. Process Model & Plan** | Justification of Agile Scrum + Prototyping. Walk through the 4 sprint cycles, WBS, and risk management register. | Show [`planning/PROCESS_MODEL.md`](../planning/PROCESS_MODEL.md) and project board screenshot | Member 2 (Scrum Master) |
| **3. Design Models (DFD & Sequence)** | Explain DFD Level 0 Context boundary, Level 1 Subsystems, and Level 2 Triage Parser. Explain UML Sequence flow. | Walk through diagrams in [`diagrams/DESIGN_MODELS.md`](../diagrams/DESIGN_MODELS.md) | Member 3 (Architect) |
| **4. Live Demo: Core Workflow** | Demonstrate live triage: connect Slack, run ⌘U triage, toggle between Groq LPU (cloud) and Ollama (local). | Trigger ⌘U, show P0 alert detection, action item extraction, and meetings view | Member 1 / Member 4 |
| **5. Architecture & Security** | Explain 4-tier layered architecture, serverless proxy rate limiting, and zero-storage local-first privacy. | Show code in `api/composio.js` and `api/chat.js` with rate limit headers | Member 4 (Backend/Security) |
| **6. Ethical Governance & QA** | Walk through the ethical risk matrix (privacy, bias, hallucination mitigation). Show Vitest suite and clean build. | Run `bun test` and show GitHub repository commit history | Member 2 / Entire Team |
| **7. Q&A Defense** | All team members answer questions on architectural trade-offs, scalability bottlenecks, and individual contributions. | Ready to inspect source code and commit logs | All Members |

---

### Oral Demonstration Checklist (Section 7 Compliance)
- [x] **Problem & Intended Users:** Clear explanation of communication overload for engineering teams.
- [x] **Process Model:** Stated why Agile Scrum fits rapidly evolving AI APIs.
- [x] **Planning Tool:** Tasks, owners, milestones, and deliverables presented.
- [x] **DFD Decomposition:** Explained Level 0, Level 1, and Level 2 hierarchy with data dictionary.
- [x] **Sequence / Transaction:** Walked through ⌘U triage trigger and fallback state transitions.
- [x] **Architecture & Scalability:** Explained Vite/React 19, serverless proxies, and local daemon edge hosting.
- [x] **GitHub & Version Control:** Demonstrated clean README, Conventional Commits, and organized folder structure.
- [x] **Ethics & Mitigations:** Addressed data privacy (local-first), security (rate limits), and accountability (human-in-the-loop).
