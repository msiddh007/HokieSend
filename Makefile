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

# Frontend convenience commands
.PHONY: frontend-install
frontend-install:
	cd frontend && npm install

.PHONY: frontend-dev
frontend-dev:
	cd frontend && npm run dev