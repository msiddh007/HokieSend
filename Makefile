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
	cd mobile_frontend && npx expo start --tunnel

# Save current database (schema + data) from the Docker volume into db/init/schema_dump.sql for Git
.PHONY: db-save
db-save:
	docker compose exec -T db sh -c 'pg_dump -U "$$POSTGRES_USER" -d "$$POSTGRES_DB" --clean --if-exists --no-owner --inserts' > db/init/schema_dump.sql

# Apply db/init/schema_dump.sql directly into the running database volume
.PHONY: db-load
db-load:
	docker compose exec -T db sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < db/init/schema_dump.sql