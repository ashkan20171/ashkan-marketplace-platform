# Ashkan Estate — Phase 13

## Production Infrastructure & DevOps

This phase adds a production-oriented deployment path while preserving the existing React/Vite + Node.js + PostgreSQL architecture.

### Added
- Multi-stage API Docker image (Node 22 Alpine)
- Multi-stage React/Vite build served by Nginx
- Production Docker Compose with PostgreSQL health checks
- Persistent PostgreSQL and uploads volumes
- Nginx reverse proxy for `/api` and `/uploads`
- SPA fallback routing
- Static asset caching
- API request logging
- Graceful SIGTERM/SIGINT shutdown
- Container health checks
- GitHub Actions CI for syntax checks, smoke tests, React build and Docker builds
- Node built-in smoke tests without an additional test framework
- Production environment template

## Production start

1. Copy `.env.production.example` to `.env.production`.
2. Replace all placeholder secrets with long random values.
3. Run:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

4. Check:

```bash
curl http://localhost/api/health
```

For real HTTPS deployment, put a TLS-terminating reverse proxy/load balancer in front of the web container or configure Nginx with your certificate and domain.
