# Notes for anyone (or anything) changing this repository

- The source of truth for semantics is the real `ansible-rulebook`. Every new operator or
  behaviour needs a case in `frontend/src/core/conformance-cases.ts` and evidence
  refreshed with `make conformance`.
- Do not invent operators. If the engine rejects it, the Studio does not offer it (e.g. `*`).
- YAML always comes from the IR through `core/serialize.ts`; never concatenate user text.
- The Quick Preview answers MATCH / NO_MATCH only when the evidence supports it; when in
  doubt, `REQUIRES_ENGINE`.
- The Engine Test never runs an external action. Changes to `backend/runner/engine.py`
  must keep `backend/tests/` passing.
- Relative imports in `core` use the `.ts` extension and erasable syntax only, because
  the conformance script runs directly on Node.
- Interface text and `docs/` are in Brazilian Portuguese for now; code, identifiers and
  top-level docs are in English.
- Before finishing: `make test`.
