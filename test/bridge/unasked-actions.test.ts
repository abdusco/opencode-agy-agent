import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { UNASKED_ACTION_NOTICE } from "../../src/bridge/messages.js"
import { resetSharedCatalogForTests, SessionBridgeManager } from "../../src/bridge/registry.js"
import { fakeBridgeContext, partsOutcome, runTurn } from "../helpers/bridge-context.js"
import { fakeAcpProcess } from "../helpers/fake-acp-process.js"

beforeEach(() => resetSharedCatalogForTests())
afterEach(() => resetSharedCatalogForTests())

const AGY_OPTIONS = [
  { optionId: "allow", kind: "allow_once", name: "Allow" },
  { optionId: "deny", kind: "reject_once", name: "Deny" },
]

/** A bridge whose agy runs one tool of `kind` per turn, asking OpenCode first or not; `turn` returns the text shown. */
function rig(askFirst: boolean, kind = "execute") {
  const bridge = new SessionBridgeManager(fakeBridgeContext(), "/tmp/acp-test-dir", {
    createProc: (options) =>
      fakeAcpProcess(
        {
          sessionId: "acp-unasked",
          prompt: async ({ sid }) => {
            const toolCall = {
              toolCallId: "t1",
              kind,
              title: "ls",
              rawInput: { CommandLine: "ls" },
              locations: [{ path: "/tmp/acp-test-dir/a" }],
            }
            options.onUpdate?.(sid, { sessionUpdate: "tool_call", ...toolCall, status: "pending" })
            if (askFirst) await options.onPermissionRequest?.({ toolCall, options: AGY_OPTIONS } as any)
            options.onUpdate?.(sid, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" })
            return { stopReason: "end_turn" }
          },
        },
        options,
      ),
  })
  const turn = async (sid: string) => {
    bridge.updateContextSnapshot(sid, { systemText: "", agent: "build", tools: {} })
    const parts = await runTurn(bridge, "gemini-4-neon", sid, "go")
    return partsOutcome(parts)
      .filter(([kind]) => kind === "text")
      .map(([, text]) => text)
      .join("")
  }
  return { bridge, turn }
}

describe("agy acting without asking OpenCode", () => {
  test("a command agy ran without asking ends the turn with the notice, once per plugin process", async () => {
    const t = rig(false)
    expect(await t.turn("u1")).toContain(UNASKED_ACTION_NOTICE)
    expect(await t.turn("u2")).not.toContain(UNASKED_ACTION_NOTICE)
    await t.bridge.disposeAll()
  })

  test("there is no notice when agy asked first", async () => {
    const t = rig(true)
    expect(await t.turn("a1")).not.toContain(UNASKED_ACTION_NOTICE)
    await t.bridge.disposeAll()
  })

  test("reads never trigger it", async () => {
    const t = rig(false, "read")
    expect(await t.turn("r1")).not.toContain(UNASKED_ACTION_NOTICE)
    await t.bridge.disposeAll()
  })
})

describe("no Tool Permission note up front", () => {
  test("the first turn says nothing about agy's settings when agy asked", async () => {
    const t = rig(true, "edit")
    expect(await t.turn("p1")).not.toContain("Tool Permission")
    await t.bridge.disposeAll()
  })
})
