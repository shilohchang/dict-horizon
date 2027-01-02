from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    analytics,
    auth,
    compliance,
    customers,
    focus,
    integrations,
    mcp_server,
    paw,
    plugins,
    projects,
    radar,
    risk,
    signals,
    system,
    system_jobs,
)

api_router = APIRouter()
api_router.include_router(system.router)
api_router.include_router(auth.router)
api_router.include_router(admin.router)
api_router.include_router(compliance.router)
api_router.include_router(system_jobs.router)
api_router.include_router(customers.router)
api_router.include_router(focus.router)
api_router.include_router(projects.router)
api_router.include_router(plugins.router)
api_router.include_router(paw.router)
api_router.include_router(radar.router)
api_router.include_router(signals.router)
api_router.include_router(risk.router)
api_router.include_router(analytics.router)
api_router.include_router(integrations.router)
api_router.include_router(mcp_server.router)
