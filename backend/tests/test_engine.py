"""Testes do runner. Os marcados com 'engine' executam o ansible-rulebook real."""

import shutil

import pytest
import yaml

from runner import engine

RULEBOOK = """
- name: demo
  hosts: all
  sources:
    - ansible.eda.webhook: {host: 0.0.0.0, port: 5000}
  rules:
    - name: disco
      condition: event.payload.disk_usage > 90
      action:
        run_job_template: {name: Remediar, organization: Default}
    - name: estado
      condition: event.payload.alert == "x"
      actions:
        - set_fact: {fact: {seen: true}}
        - run_playbook: {name: site.yml}
"""

needs_engine = pytest.mark.skipif(not (shutil.which("podman") or shutil.which("ansible-rulebook")), reason="motor indisponível")


def test_instrument_remove_acoes_externas_e_sources():
    doc, meta = engine.instrument(RULEBOOK, "/w/events.json", 1)
    text = yaml.safe_dump(doc)
    assert "run_job_template" not in text and "run_playbook" not in text and "webhook" not in text
    assert list(doc[0]["sources"][0]) == ["studio_replay"]
    assert meta[0]["removed_actions"] == ["run_job_template"]
    assert meta[1]["removed_actions"] == ["run_playbook"]
    assert [next(iter(a)) for a in doc[0]["rules"][1]["actions"]] == ["debug", "set_fact"]


def test_instrument_nao_altera_o_original():
    before = str(RULEBOOK)
    engine.instrument(RULEBOOK, "/w/events.json", 1)
    assert RULEBOOK == before


@pytest.mark.parametrize("bad", ["{not: a list}", "- name: x", ": : :", "!!python/object/apply:os.system ['id']"])
def test_instrument_recusa_yaml_invalido_ou_malicioso(bad):
    with pytest.raises(engine.TestInputError):
        engine.instrument(bad, "/w/events.json", 1)


def test_limites_de_entrada():
    with pytest.raises(engine.TestInputError):
        engine.run_test(RULEBOOK, [])
    with pytest.raises(engine.TestInputError):
        engine.run_test(RULEBOOK, [{"delay": 400, "event": {}}])
    with pytest.raises(engine.TestInputError):
        engine.run_test(RULEBOOK, [{"delay": 0, "event": {"x": "a" * 2_000_000}}])


@needs_engine
def test_motor_real_match_positivo_e_negativo():
    events = [{"delay": 0, "event": {"payload": {"disk_usage": 96}}}, {"delay": 0, "event": {"payload": {"disk_usage": 10}}}]
    result = engine.run_test(RULEBOOK, events, drain=1)
    assert result["status"] == "completed", result["log"][-800:]
    assert result["events"][0]["matched_rules"] == [0]
    assert result["events"][1]["matched_rules"] == []
    assert "Remediar" not in result["log"]


@needs_engine
def test_motor_real_reporta_erro_de_sintaxe():
    bad = RULEBOOK.replace("event.payload.disk_usage > 90", "event.payload.disk_usage >>> 90")
    result = engine.run_test(bad, [{"delay": 0, "event": {"payload": {}}}], drain=0)
    assert result["status"] == "error" and result["errors"]


CORRELATION = """
- name: demo
  hosts: all
  MMR
  sources: []
  rules:
    - name: single
      condition: event.payload.alert == "disk_full"
      action: {debug: {msg: x}}
    - name: corr
      condition:
        all:
          - events.disk << event.payload.alert == "disk_full"
          - events.svc << (event.payload.alert == "service_down" and event.payload.host == events.disk.payload.host)
        timeout: 10 seconds
      action: {debug: {msg: x}}
"""
PAIR = [
    {"delay": 0, "event": {"payload": {"alert": "disk_full", "host": "a"}}},
    {"delay": 0.5, "event": {"payload": {"alert": "service_down", "host": "a"}}},
]


@needs_engine
@pytest.mark.parametrize("flag,expected", [("", 0), ("match_multiple_rules: true", 1)])
def test_motor_real_evento_e_consumido_pela_primeira_regra(flag, expected):
    """Evidência: sem match_multiple_rules o evento não alimenta a segunda regra."""
    result = engine.run_test(CORRELATION.replace("MMR", flag), PAIR, drain=2)
    assert result["status"] == "completed", result["log"][-800:]
    assert [r["fired"] for r in result["rules"]] == [1, expected]
