# Contributing

Thanks for your interest. Issues and pull requests are welcome, in English or Portuguese.

## Ground rules

- The real `ansible-rulebook` is the source of truth for semantics, not documentation or
  intuition. Any new operator or behaviour comes with a case in
  `frontend/src/core/conformance-cases.ts` and refreshed evidence (`make conformance`).
- Do not offer what the engine rejects.
- YAML always comes from the intermediate representation through the serializer
  (`frontend/src/core/serialize.ts`); never concatenate user text into YAML.
- The Quick Preview answers MATCH / NO_MATCH only when the evidence supports it;
  otherwise it returns `REQUIRES_ENGINE`.
- The Engine Test must never run an external action.

## Before opening a pull request

```bash
make test
```

If you changed anything that affects generated expressions, also run `make conformance`
and commit the updated evidence.

## Reporting engine findings

If the Studio and the engine disagree, please include the condition, the event, the
engine image (digest) and the engine output. A minimal case is worth more than a description.
