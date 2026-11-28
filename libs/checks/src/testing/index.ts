// Test support that specs in other projects import as `@storywarden/checks/testing`.
// Production code never imports it.
export { ResolutionService } from '../application/checks.service';
export { resolutionResultSchema } from '../presenters/mcp/checks.tools';
