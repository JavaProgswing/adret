"""Export your Echo vault's memories for Harbor (Apex Journal).

Run with Echo's own Python so its vault code and cryptography are available:

    path\\to\\Echo\\.venv\\Scripts\\python.exe tools\\echo_to_harbor.py

It asks for your Echo passphrase here (never echoed, never stored), decrypts
the memories and your profile, and writes them to a temporary JSON file that
Apex imports and then deletes. Photos are skipped; only text is exported.
"""
import getpass
import json
import os
import sys
import tempfile
from pathlib import Path

ECHO = Path(os.environ.get("ECHO_DIR", Path.home() / "Documents" / "Echo"))
sys.path.insert(0, str(ECHO))
from backend.vault import Vault  # noqa: E402  (Echo's own code)


def main() -> int:
    vault = Vault(ECHO / "data" / "echo.db")
    if not vault.exists:
        print("No Echo vault found at", ECHO / "data" / "echo.db")
        return 1
    for attempt in range(3):
        typed = getpass.getpass("Echo passphrase: ")
        # A pasted passphrase can pick up stray spaces or a newline.
        tries = [typed] + ([typed.strip()] if typed.strip() != typed else [])
        try:
            for i, pw in enumerate(tries):
                try:
                    vault.unlock(pw)
                    break
                except ValueError:
                    if i == len(tries) - 1:
                        raise
            break
        except ValueError as e:
            print(e, f"({2 - attempt} tries left)" if attempt < 2 else "")
    else:
        return 1
    memories = [
        {k: m.get(k) for k in ("title", "text", "date", "source", "kind", "include_in_chat", "tags", "context")}
        for m in vault.all("memory") if str(m.get("text", "")).strip()
    ]
    profile = vault.get("profile") or {}
    vault.lock()
    out = Path(tempfile.gettempdir()) / "echo-harbor-export.json"
    out.write_text(json.dumps({
        "type": "echo_export",
        "profile": {k: profile.get(k, "") for k in ("display_name", "about", "hopes", "reflection_preferences")},
        "memories": memories,
    }, ensure_ascii=False), encoding="utf-8")
    print(f"Exported {len(memories)} memories to {out}")
    print("Apex imports this file and then deletes it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
