# Stage 6: Ethical and Professional Considerations
**Course:** Software Engineering and Project Management (BCS501) — 2026-27 (Odd Sem)  
**Institution:** BMS Institute of Technology & Management, Bengaluru  
**Project:** CatchUp — Intelligent Communication Triage System  
**Mapping:** CO5 | SDG 9: Industry, Innovation and Infrastructure

---

### 1. Ethical Governance & Risk Mitigation Register

| Ethical Area | Identified Risk / Vulnerability | Real-World Impact | Technical & Architectural Mitigation |
| :--- | :--- | :--- | :--- |
| **1. Privacy & Data Minimization** | Processing private employee chat messages containing confidential business strategies or personal chat. | Potential unauthorized data exposure, regulatory non-compliance (GDPR / HIPAA). | **Local-First Zero Storage Architecture:** CatchUp does not store chat histories in any persistent remote database. Messages exist solely in volatile client memory during active triage. For sensitive enterprise workflows, users toggle **Ollama Local Edge AI (BYOM)** where 100% of data remains within the local device. |
| **2. Security & Credential Hygiene** | API key leakage or injection attacks via unauthorized proxy access. | Financial loss from key hijacking, corporate data interception. | Implemented serverless proxy architecture (`/api/chat`, `/api/composio`) with **in-memory rate limiting (`30 req/min` on chat, `60 req/min` on composio)**, strict origin validation, request body size limits (`64 KB` / `10 KB`), and automated Vitest credential scanning blocking commits of hardcoded keys. |
| **3. Fairness & Bias** | AI summarization engines unfairly downplaying contributions or misinterpreting sentiment from non-native English speakers. | Unfair performance perceptions, mischaracterized team dynamics. | System prompt instructs the model to use objective, factual extraction based on verbatim quotes and discrete keywords rather than subjective emotional profiling. Confidence levels and raw source channel references accompany every generated summary. |
| **4. Accuracy & Hallucination Mitigation** | Generating non-existent action items, false deadlines, or fictitious meeting schedules. | Team members acting on hallucinated deliverables, causing operational confusion. | Strict JSON schema enforcement with schema validation. Every action item must cite its source channel and originator. When confidence is below threshold or JSON parsing fails, the system seamlessly falls back to a deterministic, rule-based heuristic extractor. |
| **5. Intellectual Property & Licensing** | Utilization of open-source libraries, fonts, and frameworks without proper attribution. | Legal disputes, copyright infringement. | Strict compliance with MIT, Apache 2.0, and SIL Open Font licenses. External dependencies (React 19, Lucide, Tailwind CSS, Three.js, Vite, Vitest) are clearly declared and tracked in `package.json`. |
| **6. Transparency & Accountability** | Users assuming AI decisions are autonomous and final without verification. | Lack of human oversight over critical production triage decisions. | **Human-in-the-Loop Design:** CatchUp acts as an executive copilot, not an autonomous agent. The UI prominently displays a disclaimer (*"CatchUp provides AI summaries. Verify critical items directly in the native platform"*), and offers direct "Open in Slack / Teams" deeplinks for manual verification. |

---

### 2. Statement of Professional Responsibility (ACM / IEEE Code of Ethics)

The engineering team behind CatchUp adheres strictly to the **IEEE / ACM Software Engineering Code of Ethics and Professional Practice**:

1. **PUBLIC (Principle 1):** We prioritize the safety, privacy, and well-being of the public and workplace employees by ensuring automated systems do not covertly monitor or harvest human communications.
2. **CLIENT AND EMPLOYER (Principle 2):** By providing an air-gapped local AI alternative (Ollama BYOM), we protect intellectual property and enterprise trade secrets from third-party cloud data harvesting.
3. **PRODUCT (Principle 3):** We ensure high product standards through automated CI testing (Vitest, Bun test), TypeScript strict typing, and defensive error boundaries preventing silent crashes.
4. **JUDGMENT (Principle 4):** We maintain integrity and independence in technical evaluation, never concealing software limitations, known bugs, or dependencies.
5. **COLLEAGUES & TEAM (Principle 7):** Fair attribution of contributions across all team members, open code reviews via Git branches, and constructive collaboration.
