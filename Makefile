# 3D Planner - Makefile

.DEFAULT_GOAL := help

.PHONY: help list-targets completion check-ports verify-ports install-hooks \
	install cert-setup config-bug-smasher \
	dev preview \
	build \
	deploy deploy-preview smoke \
	test test-watch test-coverage test-json test-e2e \
	lint lint-js lint-css typecheck format format-check audit check \
	clean

##@ General

help: ## Show this grouped list of targets
	@awk 'BEGIN {FS = ":.*## *"; printf "\n\033[1m3D Planner\033[0m — Available Targets\n"} \
		/^[a-zA-Z0-9_.-]+:.*##/ { printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2 } \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) }' $(MAKEFILE_LIST)
	@echo ""

list-targets: ## Print all target names (for shell completion)
	@awk -F: '/^[a-zA-Z0-9_.-]+:.*##/ { print $$1 }' $(MAKEFILE_LIST)

completion: ## Output bash target completion script (eval "$(make -s completion)")
	@printf '%s\n' \
		'_make_target_completion() {' \
		'  local cur dir="." file="" i' \
		'  cur="$${COMP_WORDS[COMP_CWORD]}"' \
		'  for ((i=1; i<COMP_CWORD; i++)); do' \
		'    case "$${COMP_WORDS[i]}" in' \
		'      -C|--directory) dir="$${COMP_WORDS[i+1]}"; ((i++)) ;;' \
		'      -f|--file|--makefile) file="$${COMP_WORDS[i+1]}"; ((i++)) ;;' \
		'    esac' \
		'  done' \
		'  if [[ -z "$$file" ]]; then' \
		'    for cand in GNUmakefile makefile Makefile; do' \
		'      if [[ -f "$$dir/$$cand" ]]; then file="$$dir/$$cand"; break; fi' \
		'    done' \
		'  elif [[ "$$file" != /* ]]; then' \
		'    file="$$dir/$$file"' \
		'  fi' \
		'  [[ -f "$$file" ]] || return 0' \
		'  local targets' \
		'  targets=$$(awk -F: '\''/^[a-zA-Z0-9_.-]+:([^=]|$$)/ && $$1 !~ /^\./ { print $$1 }'\'' "$$file")' \
		'  COMPREPLY=( $$(compgen -W "$$targets" -- "$$cur") )' \
		'}' \
		'complete -F _make_target_completion make'

##@ Setup

install: ## Install dependencies
	npm ci

install-hooks: ## Configure native Git hooks (.githooks/pre-commit)
	git config core.hooksPath .githooks && chmod +x .githooks/pre-commit

check-ports: ## Verify ports.json has no collisions or range violations
	node scripts/verify-ports.mjs

verify-ports: check-ports ## Alias for check-ports

cert-setup: ## Generate local mkcert TLS certificates (.certs/localhost.pem)
	npm run cert:setup

config-bug-smasher: ## Generate public/bug-smasher-config.json from .env.local
	npm run config:bug-smasher

##@ Development

dev: ## Start Vite dev server (default 4301, AI 4601, override via PORT / BE_PORT)
	npm run dev

preview: ## Preview production build over HTTPS
	npm run preview

##@ Build

build: ## Build production bundle with Vite
	npm run build

##@ Deployment

deploy: ## Build and deploy live site to Firebase Hosting (three-d-planner-c9d93)
	npm run deploy

deploy-preview: ## Build and deploy a temporary Firebase Hosting preview channel
	npm run deploy:preview

smoke: ## Probe live Firebase Hosting URL for status and required security headers
	@bash -euo pipefail -c '\
	url="https://three-d-planner-c9d93.web.app/"; \
	headers="$$(curl -sSI "$$url")"; \
	echo "$$headers" | head -n 1 | grep -q " 200"; \
	echo "$$headers" | grep -iq "^cache-control:.*no-store"; \
	echo "$$headers" | grep -iq "^cross-origin-opener-policy:.*same-origin"; \
	echo "$$headers" | grep -iq "^content-security-policy:"; \
	echo "$$headers" | grep -iq "^strict-transport-security:"; \
	echo "$$headers" | grep -iq "^x-frame-options:.*DENY"; \
	echo "Smoke check passed for $$url"'

##@ Testing

test: ## Run Vitest unit tests
	npm run test

test-watch: ## Run Vitest in watch mode
	npm run test:watch

test-coverage: ## Run Vitest unit tests with coverage report
	npm run test:coverage

test-json: ## Run Vitest unit tests with JSON reporter
	npm run test:json

test-e2e: ## Run headless Playwright E2E + axe suite on AI port
	npm run test:e2e

##@ Quality

lint: ## Run ESLint (JS) and Stylelint (CSS)
	npm run lint

lint-js: ## Run ESLint on JS files
	npm run lint:js

lint-css: ## Run Stylelint on CSS files
	npm run lint:css

typecheck: ## Run TypeScript checkJs static analysis
	npm run typecheck

format: ## Format files with Prettier
	npm run format

format-check: ## Check formatting with Prettier
	npm run format:check

audit: ## Audit production dependencies for known vulnerabilities
	npm audit --omit=dev

check: verify-ports lint typecheck test format-check audit build ## Run ports, lint, typecheck, test, format-check, audit, and build

##@ Cleanup

clean: ## Remove build artifacts
	rm -rf dist
