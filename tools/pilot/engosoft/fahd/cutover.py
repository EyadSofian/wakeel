#!/usr/bin/env python3
"""
Moves Fahd's live Chatwoot traffic from Botpress to Wakeelk, and back (docs/pilot/fahd/README.md).

Run by the owner, because it carries secrets between systems he owns: they go from Railway and two
hidden prompts straight to the adapter's env file over SSH, and are never printed or written here.

  cutover.py urls                      the webhook address to give Fahd's Bridge connection
  cutover.py pair                      add Fahd's router pair to the adapter (customers unaffected)
  cutover.py test --conversation 123   send one message as a customer in YOUR test conversation
  cutover.py switch                    send customers to Wakeelk
  cutover.py rollback                  send customers back to Botpress

Needs `railway` signed in and SSH access to the server. State (the pair id and the Botpress address
to go back to) is kept, mode 600, in the git-ignored docs/pilot/engosoft/private/fahd/cutover.json.
"""

import argparse
import getpass
import json
import os
import pathlib
import secrets
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[4]
STATE = ROOT / "docs/pilot/engosoft/private/fahd/cutover.json"
SERVER = os.environ.get("WAKEELK_SSH", "")
ADAPTER = "https://chatwoot.wakeelk.org"
BRIDGE = "https://api.wakeelk.org"
ROUTER = "https://chatwoot-actions-production-028c.up.railway.app"
RAILWAY = ["--project", "Chatwoot-Actions", "--environment", "production", "--service", "Chatwoot-Actions"]
# What Botpress's timeout flow posts today, after the same four silent minutes.
NOTE = "⏱️ **تنبيه:** انتهت مدة انتظار رد العميل. تم فتح المحادثة للمتابعة."

# Runs on the server: reads the pair on stdin, keeps a copy of the env file, and puts the copy back
# when the adapter does not come up with the new one.
REMOTE = r"""
import json, os, pathlib, re, shutil, subprocess, sys, time, urllib.request
new = json.load(sys.stdin)
env = pathlib.Path("/opt/wakeel/env/adapter-chatwoot.env")
copy = env.with_name(env.name + ".before-fahd-" + time.strftime("%Y%m%dT%H%M%S"))
shutil.copy2(env, copy)
lines = env.read_text().splitlines()
at = next(i for i, l in enumerate(lines) if l.startswith("ADAPTER_PAIRS="))
raw = lines[at].split("=", 1)[1].strip()
if raw[:1] in "'\"" and raw[-1:] == raw[:1]:
    raw = raw[1:-1]
pairs = [p for p in json.loads(raw) if p["id"] != new["id"]] + [new]
lines[at] = "ADAPTER_PAIRS='" + json.dumps(pairs).replace("'", "\\u0027") + "'"
def compose(*args):
    return subprocess.run(["docker", "compose", *args], cwd="/opt/wakeel", stdin=subprocess.DEVNULL,
                          capture_output=True, text=True)
def healthy():
    try:
        return urllib.request.urlopen("https://chatwoot.wakeelk.org/healthz", timeout=3).status == 200
    except OSError:
        return False
def up():
    # From outside: the image is distroless, so nothing can be run inside the container.
    if compose("up", "-d", "--force-recreate", "adapter-chatwoot").returncode != 0:
        return False
    good, end = 0, time.time() + 30
    while time.time() < end:
        time.sleep(1)
        good = good + 1 if healthy() else 0
        if good == 3:
            return True
    return False
def reason():
    # The adapter names the field that is wrong, never its value; nothing else is repeated here.
    out = compose("logs", "--no-color", "--tail", "60", "adapter-chatwoot")
    found = re.findall(r"(?:Invalid adapter configuration|ADAPTER_PAIRS must be)[^\n]*", out.stdout + out.stderr)
    return found[-1] if found else "the adapter gave no configuration error"
def put(text):
    env.write_text(text)
    os.chmod(env, 0o600)
put("\n".join(lines) + "\n")
if not up():
    why = reason()
    put(copy.read_text())
    back = "The old settings are back." if up() else "THE OLD SETTINGS DID NOT START EITHER: check the adapter now."
    sys.exit("The adapter did not start with the new pair: " + why + ". " + back)
print("The adapter runs with", len(pairs), "pairs. Copy of the old settings:", copy.name)
"""


def fail(message):
    sys.exit(f"Stopped: {message}")


def load():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.touch(mode=0o600)
    os.chmod(STATE, 0o600)
    STATE.write_text(json.dumps(state, indent=2) + "\n")


def pair_id(state):
    if "pairId" not in state:
        state["pairId"] = secrets.token_hex(16)
        save(state)
    return state["pairId"]


def railway_variables():
    run = subprocess.run(["railway", "variable", "list", *RAILWAY, "--json"], capture_output=True, text=True)
    if run.returncode != 0:
        fail("Railway did not answer. Run `railway login`, then try again.")
    return json.loads(run.stdout)


def set_webhook(url):
    """Over stdin, so the address is in no process list; Railway redeploys the service by itself."""
    run = subprocess.run(
        ["railway", "variable", "set", "BOTPRESS_WEBHOOK_URL", "--stdin", *RAILWAY],
        input=url, capture_output=True, text=True,
    )
    if run.returncode != 0:
        fail("Railway did not save the address. Nothing changed for customers.")


def inbound_url(state):
    return f"{ADAPTER}/router/{pair_id(state)}/messages"


def build_pair(state, variables, bridge_key, signing_secret):
    return {
        "kind": "router",
        "id": pair_id(state),
        "routerBaseUrl": ROUTER,
        "routerSecret": variables["WEBHOOK_SECRET"],
        "bridgeBaseUrl": BRIDGE,
        "bridgeKey": bridge_key,
        "bridgeSigningSecrets": [signing_secret],
        "chatwootBaseUrl": "https://chat.engosoft.com",
        "chatwootAccountId": int(variables["CHATWOOT_ACCOUNT_ID"]),
        "chatwootToken": variables["CHATWOOT_API_TOKEN"],
        "inactivity": {"minutes": 4, "note": NOTE, "label": "needs-bot"},
    }


def cmd_urls(state, _args):
    print(f"Webhook URL for Fahd's Bridge connection:\n{ADAPTER}/bridge/{pair_id(state)}/webhook")


def cmd_pair(state, _args):
    if not SERVER:
        fail("set WAKEELK_SSH to the server, for example WAKEELK_SSH=root@<address>")
    variables = railway_variables()
    key = getpass.getpass("Bridge key (wk_bridge_…, hidden): ").strip()
    if not key.startswith("wk_bridge_"):
        fail("a Bridge key starts with wk_bridge_")
    signing = getpass.getpass("Signing secret (hidden): ").strip()
    if not signing:
        fail("the signing secret is empty")
    pair = build_pair(state, variables, key, signing)
    # The program travels as an argument and the pair, with its secrets, on stdin.
    program = REMOTE.replace("'", "'\"'\"'")
    done = subprocess.run(["ssh", SERVER, f"python3 -c '{program}'"], input=json.dumps(pair), text=True)
    if done.returncode != 0:
        fail("the server did not take the pair. Customers are still on Botpress.")
    state["paired"] = True
    save(state)


def cmd_test(state, args):
    if not state.get("paired"):
        fail("run `pair` first")
    conversation = f"chatwoot-conv-{args.conversation}"
    context = {"chatwootConversationId": args.conversation, "chatwootUserId": "cutover-test", "senderName": args.name}
    body = {
        "userId": "chatwoot-user-cutover-test",
        "messageId": f"msg-cutover-{secrets.token_hex(4)}",
        "conversationId": conversation,
        "text": args.text,
        "metadata": context,
        **context,
    }
    request = urllib.request.Request(
        inbound_url(state), data=json.dumps(body).encode(), headers={"content-type": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            print(f"Accepted ({response.status}). Fahd's reply should appear in conversation {args.conversation}.")
    except urllib.error.HTTPError as error:
        fail(f"the adapter answered {error.code}")


def cmd_switch(state, _args):
    if not state.get("paired"):
        fail("run `pair` and `test` first")
    current = railway_variables().get("BOTPRESS_WEBHOOK_URL", "")
    if current == inbound_url(state):
        fail("customers are already on Wakeelk")
    if not current:
        fail("BOTPRESS_WEBHOOK_URL is empty, so there would be nothing to roll back to")
    if input("Send real customers in inbox 27 to Fahd on Wakeelk? Type yes: ").strip() != "yes":
        fail("nothing changed")
    # Saved before the change, so a rollback is possible whatever happens next.
    state["botpressUrl"] = current
    save(state)
    set_webhook(inbound_url(state))
    print("Done. Railway is restarting Chatwoot-Actions. Keep the Botpress bot until real hand-overs look right.")


def cmd_rollback(state, _args):
    if not state.get("botpressUrl"):
        fail("there is no saved Botpress address; `switch` has not run from this folder")
    set_webhook(state["botpressUrl"])
    print("Done. Customers go back to Botpress once Railway restarts Chatwoot-Actions.")


def main():
    parser = argparse.ArgumentParser(description="Move Fahd between Botpress and Wakeelk")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("urls", "pair", "switch", "rollback"):
        commands.add_parser(name)
    test = commands.add_parser("test")
    test.add_argument("--conversation", type=int, required=True, help="a Chatwoot conversation of your own")
    test.add_argument("--text", default="السلام عليكم، عايز أعرف تفاصيل كورس الريفيت")
    test.add_argument("--name", default="تجربة")
    args = parser.parse_args()
    actions = {"urls": cmd_urls, "pair": cmd_pair, "test": cmd_test, "switch": cmd_switch, "rollback": cmd_rollback}
    actions[args.command](load(), args)


if __name__ == "__main__":
    main()
