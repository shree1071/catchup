# CatchUp / SignalBrief — Frontend Component Map

Quick reference for who owns what in `src/`, and how a user action flows
through the layers. Companion to `diagrams/DESIGN_MODELS.md`.

## Layering

```text
Views (src/components)  ->  Services (src/services)  ->  Serverless API (api/*)
        |                         |
   src/config/siteConfig.ts   external SaaS (Groq, Composio, Slack/Teams/Notion)
```

## Components

| File | Role |
| --- | --- |
| `src/App.tsx` | App shell, view routing, lazy-loaded feature views, modal orchestration |
| `src/components/Navbar.tsx` | Top navigation, view switcher, Command Palette trigger (⌘K) |
| `src/components/Hero.tsx` + `RaycastHeroScene.tsx` | Landing hero and interactive 3D scene |
| `src/components/FeatureGrid.tsx` | Feature highlights grid on the landing view |
| `src/components/ExtensionsGrid.tsx` | Extensions store tiles from `siteConfig` |
| `src/components/TriageComparisonSection.tsx` | Before/after triage comparison section |
| `src/components/PlatformIcons.tsx` | Slack / Teams / Notion / Google brand icons (isolated for paint performance) |
| `src/components/AppWindowMockup.tsx` | Product window mockup used on the landing page |
| `src/components/ChatbotView.tsx` | AI Copilot chat view (⌘J): catch-up summaries, assignments, meetings |
| `src/components/MarkdownMessage.tsx` | Zero-dependency Markdown + GFM table renderer for AI responses |
| `src/components/TeamsCatchUpModal.tsx` | Teams/channel catch-up analyzer (⌘U) |
| `src/components/ConnectedWorkspaceView.tsx` | Connected workspace view: digests and live channel activity |
| `src/components/ComposioConnectSection.tsx` | Composio OAuth connect flow (fresh link generation + dashboard fallback) |
| `src/components/CommandPaletteModal.tsx` | ⌘K command palette |
| `src/components/QuickStartTerminal.tsx` | Quick-start terminal widget |
| `src/components/CustomizeDrawer.tsx` | Preset customizer drawer (exports `siteConfig` snippet) |
| `src/components/ZapierMcpModal.tsx` | Zapier MCP automation catalog (⌘Z) |
| `src/components/ErrorBoundary.tsx` | React 19 error boundary around feature views |
| `src/components/IconHelper.tsx` | Central icon registry used across views |
| `src/components/Footer.tsx` | Footer navigation and status strip |

## Services & API

| File | Role |
| --- | --- |
| `src/services/groqService.ts` | Groq/Ollama/heuristic AI pipeline client |
| `src/services/workspaceConnectorService.ts` | Slack/Teams/Notion ingestion via Composio MCP |
| `src/services/zapierMcpService.ts` | Zapier MCP tool execution |
| `api/chat.js` | Serverless Groq relay (rate-limited, key stays server-side) |
| `api/composio.js` | Serverless Composio multi-account execution proxy |
| `src/config/siteConfig.ts` | Central content config: features, commands, extensions |
| `src/types/api.ts` | Shared API contracts |

## Keyboard map

| Shortcut | Opens |
| --- | --- |
| ⌘K | Command Palette |
| ⌘J | AI Copilot |
| ⌘U | Teams Catch-Up |
| ⌘Z | Automation Catalog |
