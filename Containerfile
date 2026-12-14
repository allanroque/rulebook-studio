# Imagem única: interface + API + motor. O backend roda o ansible-rulebook como
# subprocesso (STUDIO_RUNNER=local); o isolamento vem do pod (sem egress, sem token).
FROM registry.access.redhat.com/ubi9/nodejs-22-minimal AS ui
WORKDIR /opt/app-root/src
COPY --chown=1001:0 frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=1001:0 frontend/ ./
RUN npx vite build

# Mesmo digest do perfil em capabilities/engine-profiles.json
FROM quay.io/ansible/ansible-rulebook@sha256:608ec384a471bfb9e7b6389bbddf31822cbe7367f052411a960b3c5bb3ac0229
USER 0
COPY backend/requirements.txt /tmp/requirements.txt
RUN python3.12 -m pip install --no-cache-dir -r /tmp/requirements.txt && rm /tmp/requirements.txt
COPY backend/app /opt/studio/backend/app
COPY backend/runner /opt/studio/backend/runner
COPY capabilities /opt/studio/capabilities
COPY --from=ui /opt/app-root/src/dist /opt/studio/frontend/dist
ENV STUDIO_RUNNER=local \
    STUDIO_STATIC_DIR=/opt/studio/frontend/dist \
    HOME=/tmp \
    PYTHONDONTWRITEBYTECODE=1
USER 1001
WORKDIR /opt/studio/backend
EXPOSE 8080
CMD ["python3.12", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
