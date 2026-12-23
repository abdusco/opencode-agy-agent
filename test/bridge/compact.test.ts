import { expect, test } from "bun:test"
import { SessionBridgeManager } from "../../src/bridge/registry.js"
import { fakeBridgeContext } from "../helpers/bridge-context.js"
import { agySessionStorageKey, fakeAcpProcess } from "../helpers/fake-acp-process.js"

async function compact(reason: string, mode = "ok") {
  const ctx = fakeBridgeContext({
    storage: { [agySessionStorageKey("test")]: "existing" },
    sessionContext: () => [{ type: "compaction", status: "running", reason }],
  })
  const calls: unknown[] = []
  const bridge = new SessionBridgeManager(ctx, "/tmp/acp-test-dir", {
    createProc: (options) =>
      fakeAcpProcess({
        resumeSession: () => {
          if (mode === "missing") throw new Error("gone")
          options.onUpdate?.("existing", { sessionUpdate: "usage_update", used: 80000 })
          return { sessionId: "existing" }
        },
        newSession: () => calls.push("unexpected new session"),
        prompt: ({ sid, prompt }) => {
          calls.push([sid, prompt])
          if (mode === "chat") options.onUpdate?.(sid, { sessionUpdate: "agent_message_chunk" })
          if (mode !== "silent") options.onUpdate?.(sid, { sessionUpdate: "usage_update", used: 10000 })
          return { stopReason: mode === "cancel" ? "cancelled" : "end_turn" }
        },
      }),
  })
  try {
    const { status } = await bridge.compact("test", new AbortController().signal)
    return { calls, status }
  } finally {
    await bridge.disposeAll()
  }
}

test("manual compaction resumes the stored session and sends only the bare command", async () => {
  const { calls, status } = await compact("manual")
  expect(calls).toEqual([["existing", [{ type: "text", text: "/compact" }]]])
  expect(status).toContain("/compact completed via ACP")
})

test("automatic compaction and failed resumes never prompt or start fresh", async () => {
  expect((await compact("auto")).calls).toEqual([])
  expect((await compact("manual", "missing")).calls).toEqual([])
})

test("ordinary replies, cancellation and missing usage never claim a checkpoint", async () => {
  for (const mode of ["chat", "cancel", "silent"]) {
    expect((await compact("manual", mode)).status).toContain("unconfirmed")
  }
})
