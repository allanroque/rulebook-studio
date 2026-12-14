"""Execução de um rulebook no ansible-rulebook real, em modo match-only.

O rulebook recebido nunca é alterado: o teste roda sobre uma cópia temporária
em que as sources são trocadas pelo replay do Studio e as ações externas são
removidas. Cada regra ganha uma ação ``debug`` que registra o match.

Dois modos de isolamento:
- ``podman``: container sem rede, somente leitura, sem capabilities;
- ``local``: subprocesso no próprio container do backend (usado no OpenShift,
  onde o isolamento vem do pod: SCC restrita e NetworkPolicy sem egress).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

HERE = Path(__file__).resolve().parent
SOURCES_DIR = HERE / "sources"
PROFILES_FILE = HERE.parent.parent / "capabilities" / "engine-profiles.json"

MARKER = "@@STUDIO@@"
# Ações que só mexem no estado do próprio motor; todo o resto é removido no teste.
LOCAL_ACTIONS = {"debug", "print_event", "set_fact", "retract_fact", "post_event", "noop"}

MAX_EVENTS = 500
MAX_PAYLOAD_BYTES = 1_000_000
MAX_TOTAL_SECONDS = 300
STARTUP_ALLOWANCE = 45

_HEADER_RE = re.compile(r"^\*\* (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+) \[debug\]")
_ERROR_RE = re.compile(r" - (ERROR|CRITICAL) - |^Traceback|Exception")


class TestInputError(ValueError):
    """Entrada recusada antes de chegar ao motor."""


def load_profiles() -> List[Dict[str, Any]]:
    return json.loads(PROFILES_FILE.read_text(encoding="utf-8"))


def default_image() -> str:
    return os.environ.get("STUDIO_ENGINE_IMAGE") or load_profiles()[0]["image"]


def runner_mode() -> str:
    mode = os.environ.get("STUDIO_RUNNER", "auto")
    if mode != "auto":
        return mode
    return "local" if shutil.which("ansible-rulebook") else "podman"


def _marker_action(index: int) -> Dict[str, Any]:
    body = '{"rule": %d, "event": event | default(none), "events": events | default(none)}' % index
    return {"debug": {"msg": MARKER + "{{ " + body + " | tojson }}"}}


def instrument(rulebook_text: str, events_file: str, drain: float) -> tuple:
    """Devolve (documento instrumentado, metadados das regras)."""
    try:
        doc = yaml.safe_load(rulebook_text)
    except yaml.YAMLError as exc:
        raise TestInputError(f"YAML inválido: {exc}") from exc
    if not isinstance(doc, list) or not doc:
        raise TestInputError("O rulebook precisa ser uma lista de rulesets.")
    rules_meta: List[Dict[str, Any]] = []
    for ruleset in doc:
        if not isinstance(ruleset, dict) or not isinstance(ruleset.get("rules"), list):
            raise TestInputError("Cada ruleset precisa de uma lista 'rules'.")
        ruleset["sources"] = [{"studio_replay": {"events_file": events_file, "drain": drain}}]
        ruleset["hosts"] = "all"
        ruleset.pop("gather_facts", None)
        for rule in ruleset["rules"]:
            if not isinstance(rule, dict):
                raise TestInputError("Regra malformada.")
            index = len(rules_meta)
            original = rule.pop("actions", None) or [rule.pop("action", None)]
            rule.pop("action", None)
            kept, removed = [], []
            for action in original:
                if not isinstance(action, dict) or len(action) != 1:
                    continue
                name = next(iter(action))
                (kept if name in LOCAL_ACTIONS else removed).append(action if name in LOCAL_ACTIONS else name)
            rule["actions"] = [_marker_action(index)] + kept
            rules_meta.append(
                {
                    "index": index,
                    "ruleset": str(ruleset.get("name", "")),
                    "name": str(rule.get("name", "")),
                    "enabled": rule.get("enabled", True) is not False,
                    "removed_actions": removed,
                    "match_multiple": ruleset.get("match_multiple_rules") is True,
                    "multi": isinstance(rule.get("condition"), dict),
                    "throttle": "throttle" in rule,
                    "fired": 0,
                }
            )
    return doc, rules_meta


def _seqs(value: Any) -> List[int]:
    found: List[int] = []
    if isinstance(value, dict):
        if isinstance(value.get("studio_seq"), int):
            found.append(value["studio_seq"])
        else:
            for item in value.values():
                found.extend(_seqs(item))
    elif isinstance(value, list):
        for item in value:
            found.extend(_seqs(item))
    return found


def _received(value: Any) -> List[str]:
    found: List[str] = []
    if isinstance(value, dict):
        meta = value.get("meta")
        if isinstance(meta, dict) and isinstance(meta.get("received_at"), str):
            found.append(meta["received_at"])
        for item in value.values():
            found.extend(_received(item))
    elif isinstance(value, list):
        for item in value:
            found.extend(_received(item))
    return found


def _ts(text: str) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(text.replace("Z", "").replace(" ", "T"))
    except ValueError:
        return None


def parse_output(output: str, rules_meta: List[Dict[str, Any]], n_events: int) -> Dict[str, Any]:
    firings: List[Dict[str, Any]] = []
    errors: List[str] = []
    arrivals: Dict[int, datetime] = {}
    header: Optional[datetime] = None
    for line in output.splitlines():
        head = _HEADER_RE.match(line)
        if head:
            header = _ts(head.group(1))
            continue
        if line.startswith(MARKER):
            try:
                data = json.loads(line[len(MARKER):])
            except json.JSONDecodeError:
                errors.append("Marcador de match ilegível: " + line[:200])
                continue
            matched = data.get("event") if data.get("event") is not None else data.get("events")
            seqs = sorted(set(_seqs(matched)))
            for seq, stamp in zip(_seqs(matched), _received(matched)):
                when = _ts(stamp)
                if when and seq not in arrivals:
                    arrivals[seq] = when
            firings.append({"rule": data.get("rule"), "event_seqs": seqs, "_at": header})
            if isinstance(data.get("rule"), int) and data["rule"] < len(rules_meta):
                rules_meta[data["rule"]]["fired"] += 1
        elif _ERROR_RE.search(line):
            errors.append(line.strip()[:1000])
    for firing in firings:
        at = firing.pop("_at")
        base = [arrivals[s] for s in firing["event_seqs"] if s in arrivals]
        firing["delay_ms"] = round((at - max(base)).total_seconds() * 1000) if at and base else None
    events = [{"seq": i, "matched_rules": sorted({f["rule"] for f in firings if i in f["event_seqs"]})} for i in range(n_events)]
    return {"firings": firings, "events": events, "errors": errors}


def _validate_events(events: Any) -> List[Dict[str, Any]]:
    if not isinstance(events, list) or not events:
        raise TestInputError("Informe ao menos um evento.")
    if len(events) > MAX_EVENTS:
        raise TestInputError(f"Máximo de {MAX_EVENTS} eventos por teste.")
    clean = []
    for item in events:
        if not isinstance(item, dict) or not isinstance(item.get("event"), dict):
            raise TestInputError("Cada item precisa de um objeto 'event'.")
        delay = item.get("delay", 0)
        if not isinstance(delay, (int, float)) or delay < 0:
            raise TestInputError("delay precisa ser um número de segundos >= 0.")
        clean.append({"delay": float(delay), "event": item["event"]})
    if len(json.dumps(clean)) > MAX_PAYLOAD_BYTES:
        raise TestInputError("Eventos grandes demais para um teste.")
    return clean


def _command(mode: str, workdir: Path, image: str, name: str) -> List[str]:
    engine = ["ansible-rulebook", "-r", "{w}/rulebook.yml", "-i", "{w}/inventory.yml", "-S", "{w}/sources", "--vars", "{w}/vars.yml"]
    if mode == "local":
        return [part.format(w=workdir) for part in engine]
    mount = f"{workdir}:/w:ro" + (",Z" if sys.platform.startswith("linux") else "")
    return [
        "podman", "run", "--rm", "--name", name, "--network", "none", "--read-only", "--tmpfs", "/tmp",
        "--cap-drop", "all", "--security-opt", "no-new-privileges", "--memory", "1g", "--pids-limit", "512",
        "-e", "ANSIBLE_LOCAL_TEMP=/tmp/.ansible/tmp", "-e", "ANSIBLE_GALAXY_CACHE_DIR=/tmp/.ansible/galaxy_cache",
        "-v", mount, image,
    ] + [part.format(w="/w") for part in engine]


def engine_version(image: Optional[str] = None) -> str:
    mode = runner_mode()
    cmd = ["ansible-rulebook", "--version"]
    if mode == "podman":
        cmd = ["podman", "run", "--rm", "--network", "none", image or default_image()] + cmd
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False).stdout
    except (OSError, subprocess.TimeoutExpired):
        return "indisponível"
    match = re.search(r"ansible-rulebook \[([^\]]+)\]", out)
    return match.group(1) if match else "indisponível"


def run_test(
    rulebook: str,
    events: Any,
    variables: Optional[Dict[str, Any]] = None,
    drain: float = 2.0,
    image: Optional[str] = None,
) -> Dict[str, Any]:
    clean = _validate_events(events)
    if not isinstance(drain, (int, float)) or drain < 0 or drain > 120:
        raise TestInputError("O tempo de espera final deve ficar entre 0 e 120 segundos.")
    total = sum(item["delay"] for item in clean) + drain
    if total > MAX_TOTAL_SECONDS:
        raise TestInputError(f"O teste levaria {total:.0f}s; o limite é {MAX_TOTAL_SECONDS}s.")
    if variables is not None and not isinstance(variables, dict):
        raise TestInputError("vars precisa ser um objeto.")

    mode = runner_mode()
    image = image or default_image()
    workdir = Path(tempfile.mkdtemp(prefix="studio-run-"))
    name = "studio-run-" + uuid.uuid4().hex[:12]
    in_container = "/w" if mode == "podman" else str(workdir)
    started = time.monotonic()
    try:
        doc, rules_meta = instrument(rulebook, f"{in_container}/events.json", drain)
        (workdir / "rulebook.yml").write_text(yaml.safe_dump(doc, sort_keys=False, allow_unicode=True), encoding="utf-8")
        (workdir / "events.json").write_text(json.dumps(clean), encoding="utf-8")
        (workdir / "vars.yml").write_text(yaml.safe_dump(variables or {}), encoding="utf-8")
        (workdir / "inventory.yml").write_text("all:\n  hosts:\n    localhost:\n      ansible_connection: local\n", encoding="utf-8")
        shutil.copytree(SOURCES_DIR, workdir / "sources")
        os.chmod(workdir, 0o755)

        # HOME e ANSIBLE_HOME ficam como estão: há imagens com o motor e as collections no home.
        env = None
        if mode == "local":
            scratch = str(workdir / ".ansible")
            env = dict(os.environ, ANSIBLE_LOCAL_TEMP=scratch + "/tmp", ANSIBLE_GALAXY_CACHE_DIR=scratch + "/galaxy_cache")
        proc = subprocess.Popen(  # sem shell, argumentos controlados
            _command(mode, workdir, image, name),
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, start_new_session=True,
        )
        status = "completed"
        try:
            output, _ = proc.communicate(timeout=total + STARTUP_ALLOWANCE)
        except subprocess.TimeoutExpired:
            status = "timeout"
            if mode == "podman":
                subprocess.run(["podman", "kill", name], capture_output=True, check=False)
            else:
                os.killpg(proc.pid, signal.SIGKILL)
            output, _ = proc.communicate()
        parsed = parse_output(output or "", rules_meta, len(clean))
        if status == "completed" and (proc.returncode != 0 or (parsed["errors"] and not parsed["firings"] and proc.returncode != 0)):
            status = "error"
        return {
            "status": status,
            "mode": mode,
            "image": image if mode == "podman" else "container do backend",
            "returncode": proc.returncode,
            "rulebook_sha256": hashlib.sha256(rulebook.encode("utf-8")).hexdigest(),
            "duration_ms": round((time.monotonic() - started) * 1000),
            "rules": rules_meta,
            "log": (output or "")[-20000:],
            **parsed,
        }
    finally:
        if mode == "podman":
            subprocess.run(["podman", "rm", "-f", name], capture_output=True, check=False)
        shutil.rmtree(workdir, ignore_errors=True)
