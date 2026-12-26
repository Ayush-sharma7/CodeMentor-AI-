# CodeMentor AI — Isolated Remote Python Sandbox Service

Standalone HTTPS-ready execution microservice implementing the exact handshake and execution contract expected by [`backend/app/sandbox.py`](../backend/app/sandbox.py).

> **Security:** Never expose this service without `REMOTE_SANDBOX_API_KEY` (minimum 16 random characters) and HTTPS termination in front of it. Every student submission executes inside a disposable `codementor-sandbox:latest` container with `--network none`, `--ipc=none`, `--user 10001:10001`, `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `128 MB` RAM, `0.5` CPU, and `--pids-limit 64`.

## 1. Build Both Images on a Docker Host (VPS / VM)

```bash
# 1) Build the locked-down student execution image
docker build -f docker/sandbox.Dockerfile -t codementor-sandbox:latest .

# 2) Build the HTTP wrapper service
docker build -f sandbox_service/Dockerfile -t codementor-remote-sandbox:latest sandbox_service
```

## 2. Run Behind HTTPS (Caddy / Nginx / Cloudflare Tunnel)

```bash
export REMOTE_SANDBOX_API_KEY="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"

docker run -d --name codementor-remote-sandbox \
  --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -e REMOTE_SANDBOX_API_KEY="$REMOTE_SANDBOX_API_KEY" \
  -e SANDBOX_DOCKER_IMAGE=codementor-sandbox:latest \
  -e SANDBOX_MAX_CONCURRENCY=4 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  codementor-remote-sandbox:latest
```

> **Note:** Mounting `/var/run/docker.sock` grants container-creation control to the wrapper process itself, so keep this service on a dedicated isolated VM/VPS, bind strictly to `127.0.0.1`, put HTTPS + Bearer auth in front, and never run database secrets or the main backend on the same host.

## 3. Connect to Vercel Production

In **Vercel → Project Settings → Environment Variables** (Target: Production):

1. `REMOTE_SANDBOX_URL` = `https://<your-sandbox-domain>/run`
2. `REMOTE_SANDBOX_API_KEY` = *(same key configured above, type: Sensitive)*
3. Change `SANDBOX_MODE` from `disabled` to `remote`
4. Redeploy Vercel.

`/api/health` will automatically probe `https://<your-sandbox-domain>/health`, verify `{"status":"ok","isolated":true,"network_disabled":true,"languages":["python"]}`, and switch Playground from **Execution Disabled** to **Isolated (remote)**!
