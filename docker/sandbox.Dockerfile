# Isolated Execution Sandbox Image for CodeMentor AI
# Runs untrusted student code with no network, fixed non-root UID/GID, read-only FS, and tight memory/CPU limits.
FROM python:3.12.7-slim

RUN groupadd --gid 10001 sandboxuser && \
    useradd --uid 10001 --gid 10001 --create-home --shell /usr/sbin/nologin sandboxuser

WORKDIR /workspace
RUN chown 10001:10001 /workspace

USER 10001:10001

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

CMD ["python", "-I", "-u"]
