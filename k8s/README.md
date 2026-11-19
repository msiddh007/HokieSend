# Deploying HokieSend to the VT CS Cluster (`cloud.cs.vt.edu`)

This directory contains the Kubernetes manifests to run **PostgreSQL**, **FastAPI**, and the **Expo PWA Frontend** on the Virginia Tech CS Cloud (`cloud.cs.vt.edu`).

## Architecture on `cloud.cs.vt.edu`
1. **`hokiesend-db` ([postgres.yaml](./postgres.yaml)):**
   * Runs `postgres:18-alpine` backed by a **5Gi PersistentVolumeClaim (`hokiesend-postgres-pvc`)**.
   * Your database persists across pod restarts and redeployments, so your team shares a single live database that continuously grows.
2. **`hokiesend-app` ([hokiesend-app.yaml](./hokiesend-app.yaml)):**
   * Built from [docker/Dockerfile.prod](../docker/Dockerfile.prod).
   * Bundles **both** the Expo Web PWA (`mobile_frontend/dist`) and the FastAPI backend into one container on port `8000`.
   * **Auto-Seeds on First Boot:** On startup, FastAPI checks if `public.users` exists in Postgres. If the PVC is brand new and empty, it automatically initializes all tables and seed data from [db/init/schema_dump.sql](../db/init/schema_dump.sql). On every subsequent deployment, it leaves your live data untouched.
3. **`hokiesend-ingress` ([hokiesend-app.yaml](./hokiesend-app.yaml)):**
   * Exposes the app over HTTPS at `https://hokiesend.discovery.cs.vt.edu` (or your chosen `*.discovery.cs.vt.edu` hostname) with automatic Let's Encrypt TLS certificates.

---

## Step-by-Step Deployment Guide

### Step 1: Build & Push the Production Image (for `linux/amd64` cluster nodes)
Since Macs with Apple Silicon are `arm64` and `cloud.cs.vt.edu` nodes are `linux/amd64`, build with `--platform linux/amd64` (or `make build-prod`):

```bash
# Log in to VT CS GitLab Container Registry (code.vt.edu) or Docker Hub
docker login container.cs.vt.edu

# Build and push the combined Frontend PWA + FastAPI Backend image
docker buildx build --platform linux/amd64 \
  -f docker/Dockerfile.prod \
  -t container.cs.vt.edu/<your-vt-pid>/hokiesend:latest \
  --push .
```

*(Note: If your `code.vt.edu` repo is private, either set the Container Registry visibility to Public in GitLab Settings -> General -> Visibility, or configure an `imagePullSecret` in Rancher).*

### Step 2: Sync Your `.env` File to the Cluster & Deploy
Your `.yaml` files are like `docker-compose.yml` for Kubernetes—they don't store your secret keys so they are 100% safe to commit to Git. Instead, `make k8s-deploy` reads your local `.env` file directly and uploads it as a Kubernetes Secret (`hokiesend-secrets`):

```bash
make k8s-deploy
```

*(Or if you are using the Rancher web UI at `https://cloud.cs.vt.edu` instead of `kubectl`: go to **Storage $\rightarrow$ Secrets $\rightarrow$ Create $\rightarrow$ Opaque**, name it `hokiesend-secrets`, and add `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `SECRET_KEY`, `GEMINI_API_KEY`, and the video upload keys `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APP_KEY` (plus `B2_REGION` if your endpoint isn't `https://s3.<region>.backblazeb2.com`) from your `.env` file, then import `k8s/postgres.yaml` and `k8s/hokiesend-app.yaml`).*

### Step 3: Video Uploads (Backblaze B2)
Videos go straight from the app to a private B2 bucket using short-lived signed URLs, so they never pass through the cluster (no ingress upload-size limit applies).

1. **Pick the bucket.** By default production uses whatever `B2_BUCKET` is in your `.env` (the dev bucket). To give production its own bucket, create one in the B2 dashboard (private), create an application key limited to it, copy `.env` to `.env.prod` (gitignored), set the `B2_*` values there, and deploy with:
   ```bash
   make k8s-deploy K8S_ENV_FILE=.env.prod
   ```
2. **Allow browser uploads (once per bucket).** Browsers block the web app's upload unless the bucket's CORS rules list the site. With the backend container running and the bucket's settings in `.env`:
   ```bash
   make b2-cors
   ```
   This allows `https://hokiesend.discovery.cs.vt.edu` and `http://localhost:8081`. Set `B2_CORS_ORIGINS` to change the list. The key needs the `writeBuckets` capability; otherwise add the same rules in the B2 dashboard (bucket → CORS Rules). The phone apps don't need CORS.

Without the `B2_*` keys the app still runs; only video uploads return 503.

### Step 4: How to Deploy Future Code Updates
Whenever you or your teammates update the frontend or backend:
```bash
docker buildx build --platform linux/amd64 \
  -f docker/Dockerfile.prod \
  -t container.cs.vt.edu/<your-vt-pid>/hokiesend:latest \
  --push .

kubectl rollout restart deployment/hokiesend-app
```
Your PostgreSQL database in `hokiesend-postgres-pvc` stays untouched while the new frontend/backend rolls out in seconds!
