# EDA Rulebook Studio

English · [Português](README.pt-BR.md)

A visual builder and test lab for [Event-Driven Ansible](https://www.redhat.com/en/technologies/management/ansible/event-driven-ansible)
rulebooks. Start from the event instead of the YAML: click a field in the JSON, it
becomes a condition, the rulebook is generated as you go, and the test runs on the real
`ansible-rulebook` engine without launching any automation.

> Independent prototype. Not affiliated with or endorsed by Red Hat or the Ansible
> project. The interface is currently in Brazilian Portuguese.

## What works today

| Area | Status |
|---|---|
| Event Explorer | Samples, import of JSON / list / NDJSON, clickable tree, filter, field presence and types across samples, masking of secret-looking keys |
| Rule Builder | Multiple rules, nested `and` / `or` / `not` groups, 23 operators with contextual help, typed operands, field-to-field references, `vars`, addition and subtraction, free-form expressions |
| Multi-event | `all`, `any`, `not_all`, aliases, timeout, correlation key from a clicked field |
| Throttling and actions | `once_within`, `once_after`, `accumulate_within`; `debug`, `print_event`, `run_job_template`, `run_workflow_template`, `set_fact`, `retract_fact`, `post_event` |
| YAML | Serialized from a typed intermediate representation; structural validation with errors and warnings; exports `.yml` and fixtures |
| Quick Preview | Approximate evaluation in the browser; answers "needs the engine" when unsure |
| Engine Test | Runs the rulebook on the real `ansible-rulebook`, isolated and offline, replaying your events with external actions removed |
| Conformance | 148 cases executed on the engine; evidence is versioned under `tests/conformance/evidence/` |

Not there yet: importing existing YAML back into the editor, a capture webhook,
AAP and Git integration, authentication, server-side persistence.

## Engine behaviour worth knowing

Everything the Studio offers was executed on the engine, not inferred from documentation.
Some results differ from what one might expect (details in
[docs/compatibility.md](docs/compatibility.md), in Portuguese):

- `*` is rejected in conditions; `+` and `-` work.
- `is not select` / `is not selectattr` match when *some* item fails the test, not when
  *no* item passes it. For "none", negate the group: `not (field is select(...))`.
- By default an event is delivered only to the first rule it fires; set
  `match_multiple_rules: true` for one event to feed several rules.
- Strings have no quote escaping, and an empty list literal is a syntax error.

Tested profiles: upstream `ansible-rulebook` 1.4.0.dev81 and the AAP 2.7
`de-supported` image (`ansible-rulebook` 1.3.0.dev1), with identical results. The
Decision Environment ran in a local container, not as an activation inside EDA Controller.

## Run locally

Requirements: Node 22+, Python 3.12 and Podman (for the Engine Test).

```bash
make setup
```

```bash
make dev
```

Open http://127.0.0.1:8000. Without Podman the interface still works; only the Engine
Test is unavailable.

## Tests

```bash
make test
```

```bash
make conformance
```

`make conformance` re-runs the whole matrix on the engine (about one minute) and rewrites
the evidence. Unit tests compare the serializer and the Quick Preview against that
evidence: the preview must never contradict the engine. To test another engine image, add
it to `capabilities/engine-profiles.json` and run `make conformance PROFILE=<id>`.

## OpenShift

One image carries the interface, the API and the engine. In the cluster the backend runs
`ansible-rulebook` as a subprocess of its own pod; isolation comes from the pod: no
service account token, read-only filesystem and a NetworkPolicy with no egress.

```bash
make image
```

Push the image to your cluster registry, then:

```bash
oc apply -n eda-rulebook-studio -k deploy/openshift/base
```

The route has no authentication. Use it in a lab only.

## How the Engine Test stays safe

- The submitted rulebook is never modified; the test runs on a temporary copy.
- Sources are replaced by a local replay. Only actions that touch the engine's own state
  are kept (`debug`, `print_event`, `set_fact`, `retract_fact`, `post_event`); anything
  else is removed.
- The container has no network, a read-only filesystem, no capabilities, and limits on
  memory, processes and time.
- YAML is read with a safe loader. Event count and size are capped.

## Layout

```text
frontend/src/core/   IR, operator catalog, paths, serializer, validation, preview, conformance cases
frontend/src/ui/     React interface
backend/app/         FastAPI API
backend/runner/      engine execution (podman or local), replay source, conformance runner
capabilities/        engine profiles (images pinned by digest)
tests/conformance/   compiled cases and engine evidence
deploy/openshift/    manifests (base and overlays)
docs/                original specification and compatibility notes (Portuguese)
prototype/           original HTML prototype, kept for reference
```

## License

[Apache-2.0](LICENSE).
