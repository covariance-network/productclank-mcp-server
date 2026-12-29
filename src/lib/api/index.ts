/**
 * ProductClank Agent REST API client — barrel.
 *
 * Import as `import * as api from "../lib/api/index.js"`. Each domain file owns
 * its typed request functions; add a new endpoint by extending the matching
 * domain (or adding a new domain file) and re-exporting it here.
 */

export { ApiError, request } from "./client.js";
export * from "./keys.js";
export * from "./credits.js";
export * from "./products.js";
export * from "./boost.js";
export * from "./content.js";
export * from "./contentStudio.js";
export * from "./campaigns.js";
export * from "./participation.js";
export * from "./games.js";
export * from "./support.js";
export * from "./scout.js";
export * from "./growthAssistant.js";
export * from "./quoteAuthority.js";
export * from "./watchQuiz.js";
export * from "./aiVisibility.js";
export * from "./aiCreators.js";
export * from "./actionTasks.js";
export * from "./spaces.js";
export * from "./posts.js";
export * from "./inboundPitches.js";
