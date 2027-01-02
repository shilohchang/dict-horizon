# DICT Horizon Deployment Guide

## 1. Extract Archive
Upload and extract this archive on your server (e.g., `/opt/dict-horizon` or `/www/wwwroot/dict-horizon`).

## 2. Initialize MySQL 5.7+
Run `sql/init_mysql57.sql` and then all `sql/migrate_v*.sql` files in order:
```bash
mysql -u root -p < sql/init_mysql57.sql
for f in sql/migrate_v*.sql; do
  mysql -u root -p dict_horizon < "$f"
done
```

## 3. Install Backend Dependencies & Configure `.env` (Linux)
```bash
chmod +x setup_server.sh start_*.sh stop_all.sh
./setup_server.sh
# Edit backend/.env with your production DATABASE_URL, JWT_SECRET_KEY, and CORS_ORIGINS
```

## 4. Start Services
- **Linux**: `./start_all.sh` (logs in `logs/backend.log` and `logs/frontend.log`, stop with `./stop_all.sh`)
- **Windows**: Run `start_backend.ps1` and `start_frontend.ps1`

## 5. Configure Reverse Proxy (Nginx)
Refer to `deploy/nginx.conf.example` to route `/api/` to `127.0.0.1:8000` and `/` to `127.0.0.1:3000`.
Verify health at `https://your-domain.example.com/api/v1/health`.
