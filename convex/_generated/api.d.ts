/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as archive from "../archive.js";
import type * as archiveTestData from "../archiveTestData.js";
import type * as auth from "../auth.js";
import type * as feedback from "../feedback.js";
import type * as http from "../http.js";
import type * as observations from "../observations.js";
import type * as pieces from "../pieces.js";
import type * as practice from "../practice.js";
import type * as prompts from "../prompts.js";
import type * as replyFixtures from "../replyFixtures.js";
import type * as seed from "../seed.js";
import type * as submissions from "../submissions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  archive: typeof archive;
  archiveTestData: typeof archiveTestData;
  auth: typeof auth;
  feedback: typeof feedback;
  http: typeof http;
  observations: typeof observations;
  pieces: typeof pieces;
  practice: typeof practice;
  prompts: typeof prompts;
  replyFixtures: typeof replyFixtures;
  seed: typeof seed;
  submissions: typeof submissions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
