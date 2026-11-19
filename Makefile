# Builds our base python image for backend
.PHONY: build-base
build-base:
	docker build -f docker/Dockerfile.base -t hokiesend-backend:latest .

# Builds up all services
.PHONY: up
up:
	docker compose up -d 

# Removes all services
.PHONY: down
down:
	docker compose down

# Execute into the backend container
.PHONY: shell-backend
shell-backend:
	docker exec -it backend /bin/bash

# Open an interactive psql shell inside the db container
.PHONY: shell-db
shell-db:
	docker compose exec db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# Frontend convenience commands
.PHONY: frontend-install
frontend-install:
	cd mobile_frontend && npm install

.PHONY: frontend-dev
frontend-dev:
	cd mobile_frontend && npx expo start

# Let the web app upload videos to the B2 bucket in .env (run once per bucket)
.PHONY: b2-cors
b2-cors:
	docker exec backend python -m backend.scripts.setup_b2_cors

# Save current database (schema + data) from the Docker volume into db/init/schema_dump.sql for Git
.PHONY: db-save
db-save:
	docker compose exec -T db sh -c 'pg_dump -U "$$POSTGRES_USER" -d "$$POSTGRES_DB" --clean --if-exists --no-owner --inserts' > db/init/schema_dump.sql

# Apply db/init/schema_dump.sql directly into the running database volume
.PHONY: db-load
db-load:
	docker compose exec -T db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < db/init/schema_dump.sql

# Export static PWA web bundle into mobile_frontend/dist
.PHONY: pwa-export
pwa-export:
	cd mobile_frontend && npx expo export --platform web

# Build production amd64 image (FastAPI + bundled PWA) for cloud.cs.vt.edu
IMAGE_REPO ?= container.cs.vt.edu/ryanlee05/hokiesend:latest
.PHONY: build-prod
build-prod:
	docker buildx build --platform linux/amd64 -f docker/Dockerfile.prod -t $(IMAGE_REPO) --push .

# Upload env variables into the cloud.cs.vt.edu Kubernetes Secret.
# Defaults to .env; use a separate file for production settings (e.g. its own video bucket):
#   make k8s-deploy K8S_ENV_FILE=.env.prod
K8S_NAMESPACE ?= hokiesend
K8S_ENV_FILE ?= .env
.PHONY: k8s-secrets
k8s-secrets:
	kubectl create secret generic hokiesend-secrets -n $(K8S_NAMESPACE) --from-env-file=$(K8S_ENV_FILE) --dry-run=client -o yaml | kubectl apply -n $(K8S_NAMESPACE) -f -

# Deploy or update ALL manifests on cloud.cs.vt.edu (first-time setup or secret/YAML changes)
.PHONY: k8s-deploy
k8s-deploy: k8s-secrets
	kubectl apply -n $(K8S_NAMESPACE) -f k8s/postgres.yaml
	kubectl apply -n $(K8S_NAMESPACE) -f k8s/hokiesend-app.yaml
	kubectl rollout restart deployment/hokiesend-app -n $(K8S_NAMESPACE)

# Safe app-only update: rebuilds/pushes app image and restarts hokiesend-app WITHOUT touching Postgres or PVC
.PHONY: k8s-update
k8s-update: build-prod
	kubectl apply -n $(K8S_NAMESPACE) -f k8s/hokiesend-app.yaml
	kubectl rollout restart deployment/hokiesend-app -n $(K8S_NAMESPACE)
	kubectl rollout status deployment/hokiesend-app -n $(K8S_NAMESPACE)

# Back up the live cloud.cs.vt.edu PostgreSQL database into db/init/schema_dump.sql
.PHONY: k8s-db-backup
k8s-db-backup:
	kubectl exec -n $(K8S_NAMESPACE) deployment/hokiesend-db -- sh -c 'pg_dump -U "$$POSTGRES_USER" -d "$$POSTGRES_DB" --clean --if-exists --no-owner --inserts' > db/init/schema_dump.sql