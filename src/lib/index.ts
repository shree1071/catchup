/**
 * CatchUp offline triage engine — public barrel.
 *
 * Every module is dependency-free TypeScript and runs fully on-device.
 */

export * from './conversationParser';
export { extractMentions } from './heuristicTriage';
export * from './heuristicTriage';
export * from './priorityScoring';
export * from './threadAnalysis';
export * from './deadlineParser';
export * from './actionItemStore';
export * from './searchEngine';
export * from './teamAnalytics';
export * from './digestBuilder';
export * from './exportFormats';
export * from './localStore';
