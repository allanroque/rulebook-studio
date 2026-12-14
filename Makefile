IMAGE ?= eda-rulebook-studio:0.3.0
PY := backend/.venv/bin/python

.PHONY: setup build dev test conformance image
setup:
	cd frontend && npm ci
	python3.12 -m venv backend/.venv && $(PY) -m pip install -q -r backend/requirements.txt pytest httpx
build:
	cd frontend && npm run build
dev: build  ## interface + API em http://127.0.0.1:8000
	cd backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
test:
	cd frontend && npm run typecheck && npm test
	cd backend && .venv/bin/python -m pytest -q
conformance:  ## roda a matriz no motor real e regrava a evidência (PROFILE=id para outro perfil)
	cd frontend && npm run conformance:emit
	cd backend && .venv/bin/python -m runner.conformance $(if $(PROFILE),--profile $(PROFILE))
image:
	podman build -t $(IMAGE) -f Containerfile .
