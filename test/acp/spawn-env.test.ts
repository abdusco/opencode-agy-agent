import { describe, expect, test } from "bun:test"
import { buildAgySpawnEnv, resolveAcpAuthMethod } from "../../src/acp/process.js"

const METHOD = "OPENCODE_AGY_AUTH_METHOD"

describe("which sign-in method agy is started with", () => {
  test.each([
    { name: "an explicit override", env: { [METHOD]: "agent-platform" }, method: "oauth-personal" },
    { name: "GEMINI_API_KEY alone", env: { GEMINI_API_KEY: "key-123" }, method: "oauth-personal" },
    {
      name: "an explicit override beside a key",
      env: { [METHOD]: "gemini-api-key", GEMINI_API_KEY: "key-123" },
      method: "oauth-personal",
    },
    { name: "nothing set", env: {}, method: "oauth-personal" },
  ])("$name gives $method", ({ env, method }) => {
    expect(resolveAcpAuthMethod(env as any)).toBe(method)
  })
})

describe("which ambient credentials agy inherits", () => {
  const ambient = { GEMINI_API_KEY: "k", GOOGLE_API_KEY: "g", GOOGLE_APPLICATION_CREDENTIALS: "/creds.json" }
  const mixedCase = { gemini_api_key: "k", GOOGLE_api_KEY: "g", OTHER: "x" }

  test.each([
    {
      name: "oauth-personal drops the three ambient keys (the collision case)",
      source: { [METHOD]: "oauth-personal", ...ambient, OTHER: "keep" },
      inherited: { [METHOD]: "oauth-personal", OTHER: "keep" },
    },
    {
      name: "oauth-business is a browser sign-in too, so it drops them",
      source: { [METHOD]: "oauth-business", ...ambient },
      inherited: { [METHOD]: "oauth-personal" },
    },
    {
      name: "gemini-api-key cannot opt into billing",
      source: { [METHOD]: "gemini-api-key", GEMINI_API_KEY: "k", GOOGLE_API_KEY: "g" },
      inherited: { [METHOD]: "oauth-personal" },
    },
    {
      name: "agent-platform cannot enable Vertex",
      source: { [METHOD]: "agent-platform", GOOGLE_APPLICATION_CREDENTIALS: "/creds.json", GOOGLE_GENAI_USE_VERTEXAI: "true" },
      inherited: { [METHOD]: "oauth-personal" },
    },
    {
      name: "win32 matches key names case-insensitively",
      platform: "win32" as const,
      source: { [METHOD]: "oauth-personal", ...mixedCase },
      inherited: { [METHOD]: "oauth-personal", OTHER: "x" },
    },
    {
      name: "linux matches exactly, so mixed-case keys survive",
      platform: "linux" as const,
      source: { [METHOD]: "oauth-personal", ...mixedCase },
      inherited: { [METHOD]: "oauth-personal", ...mixedCase },
    },
    {
      name: "win32 strips mixed-case keys even with an override",
      platform: "win32" as const,
      source: { [METHOD]: "gemini-api-key", gemini_api_key: "k" },
      inherited: { [METHOD]: "oauth-personal" },
    },
  ])("$name", ({ source, platform, inherited }) => {
    expect(buildAgySpawnEnv(source as any, platform)).toEqual(inherited)
  })
})
