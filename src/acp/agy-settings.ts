/**
 * The plugin's own agy settings file, so OpenCode's permissions decide every edit and command (F36).
 *
 * `agy acp --cli_dir_name=<name>` reads its CLI settings from `~/.gemini/antigravity-cli/<name>/settings.json` instead
 * of the person's own file; conversations and sign-in stay where they are. The plugin keeps `toolPermission: "strict"`
 * in that file and never touches the person's own settings, so `agy` used on its own behaves as they set it.
 */

import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/** The settings subdirectory `agy acp` is started with (`--cli_dir_name`). */
export const AGY_CLI_DIR_NAME = "opencode-agy-agent"

/** agy's Tool Permission value under which it asks before every edit and command. */
const STRICT = "strict"

/** The plugin's settings file: `~/.gemini/antigravity-cli/opencode-agy-agent/settings.json`. */
export function agySettingsPath(home: string = os.homedir()): string {
  return path.join(home, ".gemini", "antigravity-cli", AGY_CLI_DIR_NAME, "settings.json")
}

/**
 * Makes sure the plugin's settings file sets Tool Permission to `strict`. Other keys in it (the person's or agy's own)
 * are kept; a file that is not a JSON object is replaced. Writes only when something changes, through a temp file and a
 * rename so a concurrent reader never sees half a file.
 *
 * Returns whether the file now says `strict`. Under a test runner the real file is never touched unless a path is
 * given, and the result is `undefined`.
 */
export function ensureStrictAgySettings(file?: string, env: NodeJS.ProcessEnv = process.env): boolean | undefined {
  if (file === undefined && env.NODE_ENV === "test") return undefined
  const target = file ?? agySettingsPath()
  let settings: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, "utf8"))
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) settings = parsed as Record<string, unknown>
  } catch {}
  if (settings.toolPermission === STRICT) return true
  const temp = `${target}.${process.pid}.tmp`
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(temp, `${JSON.stringify({ ...settings, toolPermission: STRICT }, null, 2)}\n`)
    fs.renameSync(temp, target)
    return true
  } catch {
    try {
      fs.rmSync(temp, { force: true })
    } catch {}
    return false
  }
}
