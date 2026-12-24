# Isolated Execution Sandbox Image for CodeMentor AI
# Runs untrusted student code with no network, non-root user, read-only FS, and tight memory/CPU limits.
FROM python:3.12-slim

RUN useradd --create-home --shell /bin/false sandboxuser

WORKDIR /workspace
RUN chown sandboxuser:sandboxuser /workspace

USER sandboxuser

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

CMD ["python", "-I", "-u"]
