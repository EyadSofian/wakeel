/**
 * Agent → Settings (ADR-099 §2–3): the secrets its tools read, per environment, and export and
 * import. The page loads them itself; only the title, which the rail shows, is shared.
 */
export const agentSettingsEn = {
  "agentSettings.description": "The secrets this agent's tools read, and its export file.",
  "agentSettings.secrets": "Secrets",
  "agentSettings.secretsHelp":
    "Values are encrypted and never shown again. Test chats read the test value; live conversations read the live one.",
  "agentSettings.secretsTable": "Secrets",
  "agentSettings.col.name": "Name",
  "agentSettings.col.usedBy": "Used by",
  "agentSettings.col.draft": "Test",
  "agentSettings.col.production": "Live",
  "agentSettings.set": "Set",
  "agentSettings.notSet": "Not set",
  "agentSettings.setOn": "Set {date}",
  "agentSettings.unused": "No longer used",
  "agentSettings.add": "Set value",
  "agentSettings.replace": "Replace",
  "agentSettings.remove": "Remove",
  "agentSettings.readOnly": "Only owners and admins can set or remove secrets.",
  "agentSettings.empty.title": "No secrets",
  "agentSettings.empty.detail":
    "This agent's tools read no secrets. An HTTP tool or MCP server that needs a key names one in Build, and it appears here.",
  "agentSettings.dialog.set": "Set {name} for {env}",
  "agentSettings.dialog.value": "Value",
  "agentSettings.dialog.help": "Paste the key or token. It is encrypted, and nobody can read it back, you included.",
  "agentSettings.dialog.show": "Show value",
  "agentSettings.dialog.hide": "Hide value",
  "agentSettings.dialog.save": "Save",
  "agentSettings.dialog.saving": "Saving…",
  "agentSettings.dialog.cancel": "Cancel",
  "agentSettings.dialog.remove": "Remove {name} from {env}",
  "agentSettings.dialog.removeBody": "Tools that read it fail with a clear error until a value is set again.",
  "agentSettings.dialog.removing": "Removing…",
  "agentSettings.env.draft": "test",
  "agentSettings.env.production": "live",
  "agentSettings.export": "Export",
  "agentSettings.exportHelp":
    "Download this agent's draft as a file. Secret values are not in it, only their names. Import it in any workspace as a new agent.",
  "agentSettings.download": "Download export",
  "agentSettings.downloading": "Preparing…",
  "agentSettings.import": "Import an agent",
  "agentSettings.importHelp":
    "Create a new agent in this workspace from an export file. Knowledge and tables stay with the agent they came from.",
  "agentSettings.chooseFile": "Choose a file",
  "agentSettings.badFile":
    "This file is not an agent export from Wakeelk. Export the agent again and choose that file.",
  "agentSettings.preview": "{name} · {model} · {tools} tools",
  "agentSettings.dropped": "Left out: {items}. Add knowledge and tables to the new agent after importing.",
  "agentSettings.newName": "Name of the new agent",
  "agentSettings.importNow": "Import as a new agent",
  "agentSettings.importing": "Importing…",
} as const;
