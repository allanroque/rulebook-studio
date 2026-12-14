# Imagem única: interface + API + motor. O backend roda o ansible-rulebook como
# subprocesso (STUDIO_RUNNER=local); o isolamento vem do pod (sem egress, sem token).
FROM registry.access.redhat.com/ubi9/nodejs-22-minimal AS ui
WORKDIR /opt/app-root/src
COPY --chown=1001:0 frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=1001:0 frontend/ ./
RUN npx vite build

# Same digest as the first profile in capabilities/engine-profiles.json (release v1.3.2)
FROM quay.io/ansible/ansible-rulebook@sha256:5940908110db3d1e9592a2add1d3829e27832dcd45221348f47ab43346d92f5c
USER 0
COPY backend/requirements.txt /tmp/requirements.txt
RUN python3.12 -m pip install --no-cache-dir --prefix /usr/local -r /tmp/requirements.txt && rm /tmp/requirements.txt
COPY backend/app /opt/studio/backend/app
COPY backend/runner /opt/studio/backend/runner
COPY capabilities /opt/studio/capabilities
COPY --from=ui /opt/app-root/src/dist /opt/studio/frontend/dist
ENV STUDIO_RUNNER=local \
    STUDIO_STATIC_DIR=/opt/studio/frontend/dist \
    HOME=/app \
    PYTHONUSERBASE=/app/.local \
    ANSIBLE_LOCAL_TEMP=/tmp/.ansible/tmp \
    ANSIBLE_GALAXY_CACHE_DIR=/tmp/.ansible/galaxy_cache \
    PYTHONDONTWRITEBYTECODE=1
USER 1001
WORKDIR /opt/studio/backend
EXPOSE 8080
CMD ["python3.12", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
