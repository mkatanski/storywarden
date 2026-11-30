// Public API of @storywarden/play/ai-providers: the module an app passes to `PlayModule` when its
// sessions run the internal GM, for the TUI, which imports only play. It is an entry point of its
// own, apart from play's main one, because it brings every provider SDK into a bundle, and the MCP
// server, which runs no GM, imports play's main entry point.
export { AiModule } from '@storywarden/core/ai-providers';
