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
  expect(status).toContain("acknowledged /compact via ACP")
  expect(status).toContain("checkpoint not verified")
})

test("automatic compaction and failed resumes never prompt or start fresh", async () => {
  expect((await compact("auto")).calls).toEqual([])
  expect((await compact("manual", "missing")).calls).toEqual([])
})

test("giving up on /compact cancels it and holds the next turn until agy answers", async () => {
  const ctx = fakeBridgeContext({
    storage: { [agySessionStorageKey("test")]: "existing" },
    sessionContext: () => [{ type: "compaction", status: "running", reason: "manual" }],
  })
  let proc: any
  const bridge = new SessionBridgeManager(ctx, "/tmp/acp-test-dir", {
    createProc: () => (proc = fakeAcpProcess({ prompt: "defer" })),
  })
  try {
    const abort = new AbortController()
    const result = bridge.compact("test", abort.signal)
    while (!proc?._state.deferred.length) await new Promise((r) => setTimeout(r, 1))
    abort.abort()
    expect((await result).status).toContain("unconfirmed")
    expect(proc._state.cancels).toEqual(["existing"])
    const session = (bridge as any).sessions.get("test")
    expect(session.checkpoint).toBeUndefined()
    expect(session.foregroundCount).toBe(0)
    const settling = session.settlingPrompt
    expect(settling).toBeDefined()
    proc._state.deferred[0].resolve({ stopReason: "cancelled" })
    await settling
    expect(session.settlingPrompt).toBeUndefined()
  } finally {
    await bridge.disposeAll()
  }
})

test("a new turn waits for a running checkpoint instead of failing", async () => {
  const bridge = new SessionBridgeManager(fakeBridgeContext(), "/tmp/acp-test-dir", {
    createProc: () => fakeAcpProcess(),
  })
  try {
    const session = (bridge as any).getOrCreateSession("test")
    let release!: () => void
    session.checkpoint = { replied: false, done: new Promise<void>((r) => (release = r)) }
    let ensured = false
    ;(bridge as any).ensureAcpSession = async () => {
      ensured = true
      throw new Error("stop after setup")
    }
    const turn = (bridge as any)
      .startTurn(session, "gemini", undefined, { prompt: [] }, undefined)
      .catch((e: Error) => e)
    await new Promise((r) => setTimeout(r, 20))
    expect(ensured).toBe(false)
    session.checkpoint = undefined
    release()
    expect((await turn).message).toBe("stop after setup")
    expect(ensured).toBe(true)
  } finally {
    await bridge.disposeAll()
  }
})

test("ordinary replies, cancellation and missing usage never claim a checkpoint", async () => {
  for (const mode of ["chat", "cancel", "silent"]) {
    expect((await compact("manual", mode)).status).toContain("unconfirmed")
  }
})
