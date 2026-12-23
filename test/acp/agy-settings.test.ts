import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { AGY_CLI_DIR_NAME, agySettingsPath, ensureStrictAgySettings } from "../../src/acp/agy-settings.js"

const roots: string[] = []

/** A settings file path in its own temp directory, with the given raw content (none: the file does not exist). */
function settingsFile(content?: string, nested = false): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agy-settings-"))
  roots.push(root)
  const file = nested ? path.join(root, AGY_CLI_DIR_NAME, "settings.json") : path.join(root, "settings.json")
  if (content !== undefined) fs.writeFileSync(file, content)
  return file
}

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"))

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe("the plugin's own agy settings file", () => {
  test("a missing file and its directory are created with Tool Permission strict", () => {
    const file = settingsFile(undefined, true)
    expect(ensureStrictAgySettings(file)).toBe(true)
    expect(read(file)).toEqual({ toolPermission: "strict" })
  })

  test("other keys are kept, and a different Tool Permission is set back to strict", () => {
    const file = settingsFile('{"toolPermission":"always-proceed","trustedWorkspaces":["/w"]}')
    expect(ensureStrictAgySettings(file)).toBe(true)
    expect(read(file)).toEqual({ toolPermission: "strict", trustedWorkspaces: ["/w"] })
  })

  test("a file that already says strict is not rewritten", () => {
    const content = '{"toolPermission":"strict","x":1}'
    const file = settingsFile(content)
    expect(ensureStrictAgySettings(file)).toBe(true)
    expect(fs.readFileSync(file, "utf8")).toBe(content)
  })

  test.each(["{not json", "[]", "null"])("a file that is not a JSON object (%s) is replaced", (content) => {
    const file = settingsFile(content)
    expect(ensureStrictAgySettings(file)).toBe(true)
    expect(read(file)).toEqual({ toolPermission: "strict" })
  })

  test("a file that cannot be written reports false and leaves no temp file", () => {
    const file = settingsFile('{"toolPermission":"request"}')
    const dir = path.dirname(file)
    fs.chmodSync(dir, 0o500)
    try {
      expect(ensureStrictAgySettings(file)).toBe(false)
    } finally {
      fs.chmodSync(dir, 0o700)
    }
    expect(fs.readdirSync(dir)).toEqual(["settings.json"])
  })

  test("under the test runner the real settings file is never touched", () => {
    expect(ensureStrictAgySettings(undefined, { NODE_ENV: "test" })).toBeUndefined()
  })

  test("the path is the plugin's subdirectory of agy's CLI data directory, never agy's own settings file", () => {
    expect(agySettingsPath("/home/u")).toBe(
      path.join("/home/u", ".gemini", "antigravity-cli", "opencode-agy-agent", "settings.json"),
    )
  })
})
