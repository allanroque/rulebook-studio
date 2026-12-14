"""Roda a matriz de conformidade no motor real e grava a evidência.

Uso: python -m runner.conformance [--profile ID] [--only ID ...] [--jobs N]
Cada caso roda em um processo isolado do motor, com a expressão exatamente
como o Studio a emite.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from .engine import engine_version, load_profiles, run_test

ROOT = Path(__file__).resolve().parent.parent.parent
COMPILED = ROOT / "tests" / "conformance" / "compiled.json"
EVIDENCE = ROOT / "tests" / "conformance" / "evidence"
IMAGE = None  # definido por --profile


def run_case(case: dict) -> dict:
    result = run_test(case["rulebook"], case["events"], case["vars"], case["drain"], image=IMAGE)
    fired = result["rules"][0]["fired"]
    return {
        "id": case["id"],
        "group": case["group"],
        "condition": case["condition"],
        "throttle": case["throttle"],
        "expect": case["expect"],
        "fired": fired,
        "status": result["status"],
        "errors": result["errors"][:3],
        "expect_error": case["expectError"],
        "ok": (result["status"] == "error" and fired == 0)
        if case["expectError"]
        else (result["status"] == "completed" and not result["errors"] and fired == case["expect"]),
        "note": case["note"],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", nargs="*")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--profile", help="id em capabilities/engine-profiles.json (padrão: o primeiro)")
    args = parser.parse_args()
    profiles = load_profiles()
    profile = next((p for p in profiles if p["id"] == args.profile), None) if args.profile else profiles[0]
    if profile is None:
        parser.error(f"perfil desconhecido: {args.profile}")
    global IMAGE
    IMAGE = profile["image"]
    cases = json.loads(COMPILED.read_text(encoding="utf-8"))
    if args.only:
        cases = [c for c in cases if c["id"] in args.only]
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(run_case, cases))
    for r in results:
        if not r["ok"]:
            print(f"DIVERGE {r['id']}: esperado {r['expect']}, motor {r['fired']} ({r['status']}) {r['errors'][:1]}")
            if os.environ.get("GITHUB_ACTIONS"):  # aparece como anotação do job
                detail = " ".join(str(r["errors"][:1]).split())[:300]
                print(f"::error title=conformance {r['id']}::expected {r['expect']}, engine fired {r['fired']} ({r['status']}) {detail}")
    passed = sum(r["ok"] for r in results)
    print(f"{passed}/{len(results)} casos conforme o esperado")
    if not args.only:
        EVIDENCE.mkdir(parents=True, exist_ok=True)
        payload = {
            "profile": profile["id"],
            "image": IMAGE,
            "engine_version": engine_version(IMAGE),
            "executed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "results": results,
        }
        (EVIDENCE / f"{profile['id']}.json").write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
