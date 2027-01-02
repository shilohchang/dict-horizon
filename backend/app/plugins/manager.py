from __future__ import annotations

import hashlib
import importlib.util
import inspect
import logging
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.rbac import AuthUser
from app.models.entities import (
    CollectorPluginConfig,
    DataSource,
    DictProject,
    Opportunity,
    PolicySignal,
    RawDocument,
    SystemTaskRun,
)
from app.plugins.base import BaseCollectorPlugin
from app.services.audit import write_audit_log
from app.services.sc_ggzyjy_crawler import compare_item_with_opportunities

logger = logging.getLogger(__name__)

PLUGINS_DIR = Path(__file__).resolve().parent / "collectors"


@dataclass
class LoadedPluginRecord:
    plugin_id: str
    file_name: str
    file_path: str
    instance: BaseCollectorPlugin | None
    load_status: str  # loaded | error
    load_error: str = ""


class CollectorPluginManager:
    """采集器插件自动扫描、配置管理与统一执行引擎"""

    def __init__(self, plugins_dir: Path = PLUGINS_DIR) -> None:
        self.plugins_dir = plugins_dir
        self._registry: dict[str, LoadedPluginRecord] = {}
        self._file_errors: list[dict[str, str]] = []

    def scan_directory(self, db: Session | None = None) -> dict[str, Any]:
        """自动扫描 backend/app/plugins/collectors/*.py 并同步配置表"""
        self.plugins_dir.mkdir(parents=True, exist_ok=True)
        new_registry: dict[str, LoadedPluginRecord] = {}
        file_errors: list[dict[str, str]] = []

        for py_file in sorted(self.plugins_dir.glob("*.py")):
            if py_file.name.startswith("_"):
                continue
            module_name = f"dict_horizon_collector_plugin_{py_file.stem}"
            try:
                spec = importlib.util.spec_from_file_location(module_name, str(py_file))
                if spec is None or spec.loader is None:
                    raise RuntimeError("无法创建模块加载器")
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)

                found_classes: list[type[BaseCollectorPlugin]] = []
                for _, obj in inspect.getmembers(module, inspect.isclass):
                    if (
                        issubclass(obj, BaseCollectorPlugin)
                        and obj is not BaseCollectorPlugin
                        and not inspect.isabstract(obj)
                    ):
                        found_classes.append(obj)

                if not found_classes:
                    file_errors.append(
                        {
                            "file_name": py_file.name,
                            "error": "未找到继承 BaseCollectorPlugin 的有效插件类",
                        }
                    )
                    continue

                for cls in found_classes:
                    inst = cls()
                    meta = getattr(inst, "meta", None)
                    if meta is None or not getattr(meta, "plugin_id", "").strip():
                        raise ValueError(f"{cls.__name__} 缺少有效的 meta.plugin_id")
                    pid = meta.plugin_id.strip()
                    new_registry[pid] = LoadedPluginRecord(
                        plugin_id=pid,
                        file_name=py_file.name,
                        file_path=str(py_file),
                        instance=inst,
                        load_status="loaded",
                    )
            except Exception as exc:
                logger.exception("Failed to load collector plugin %s", py_file.name)
                file_errors.append({"file_name": py_file.name, "error": str(exc)})

        self._registry = new_registry
        self._file_errors = file_errors

        if db is not None:
            self._sync_db_configs(db)

        return {
            "plugins_dir": str(self.plugins_dir),
            "loaded_count": len(self._registry),
            "error_count": len(self._file_errors),
            "plugin_ids": list(self._registry.keys()),
            "file_errors": self._file_errors,
        }

    def _sync_db_configs(self, db: Session) -> None:
        for pid, rec in self._registry.items():
            assert rec.instance is not None
            meta = rec.instance.meta
            row = db.execute(
                select(CollectorPluginConfig).where(CollectorPluginConfig.plugin_id == pid)
            ).scalar_one_or_none()
            default_cfg = meta.default_config()
            if not row:
                row = CollectorPluginConfig(
                    plugin_id=pid,
                    plugin_name=meta.name,
                    version=meta.version,
                    file_name=rec.file_name,
                    source_type=meta.source_type,
                    is_enabled=True,
                    config_json=default_cfg,
                    last_status="idle",
                )
                db.add(row)
            else:
                row.plugin_name = meta.name
                row.version = meta.version
                row.file_name = rec.file_name
                row.source_type = meta.source_type
                merged = {**default_cfg, **(row.config_json or {})}
                row.config_json = merged
        db.commit()

    def list_plugins(self, db: Session) -> dict[str, Any]:
        if not self._registry:
            self.scan_directory(db)
        rows = {
            r.plugin_id: r
            for r in db.execute(
                select(CollectorPluginConfig).order_by(CollectorPluginConfig.id)
            ).scalars().all()
        }

        items: list[dict[str, Any]] = []
        for pid, rec in self._registry.items():
            assert rec.instance is not None
            meta = rec.instance.meta
            cfg_row = rows.get(pid)
            raw_saved = dict((cfg_row.config_json or {}) if cfg_row else {})
            schedule_val = str(raw_saved.pop("_schedule", "") or meta.default_schedule)
            schedule_enabled = bool(raw_saved.pop("_schedule_enabled", True))
            effective_cfg = {
                **meta.default_config(),
                **raw_saved,
            }
            items.append(
                {
                    "plugin_id": pid,
                    "file_name": rec.file_name,
                    "file_path": rec.file_path,
                    "load_status": rec.load_status,
                    "load_error": rec.load_error,
                    "meta": meta.to_dict(),
                    "is_enabled": bool(cfg_row.is_enabled) if cfg_row else True,
                    "schedule": schedule_val,
                    "schedule_enabled": schedule_enabled,
                    "config": effective_cfg,
                    "last_run_at": cfg_row.last_run_at.isoformat()
                    if cfg_row and cfg_row.last_run_at
                    else None,
                    "last_status": cfg_row.last_status if cfg_row else "idle",
                    "last_summary": cfg_row.last_summary if cfg_row else "",
                }
            )

        return {
            "plugins_dir": str(self.plugins_dir),
            "total_loaded": len(items),
            "enabled_count": sum(1 for i in items if i["is_enabled"]),
            "items": items,
            "file_errors": self._file_errors,
        }

    def list_quick_actions(
        self,
        db: Session,
        mount_target: str | None = None,
    ) -> list[dict[str, Any]]:
        """返回已启用插件声明的快捷操作入口（可按目标挂载页面 mount_target 筛选）"""
        if not self._registry:
            self.scan_directory(db)
        rows = {
            r.plugin_id: r
            for r in db.execute(select(CollectorPluginConfig)).scalars().all()
        }
        actions: list[dict[str, Any]] = []
        target = (mount_target or "").strip()
        for pid, rec in sorted(self._registry.items()):
            if not rec.instance:
                continue
            cfg_row = rows.get(pid)
            if cfg_row and not cfg_row.is_enabled:
                continue
            meta = rec.instance.meta
            for qa in meta.quick_actions:
                if target and qa.mount_target not in (target, "global"):
                    continue
                actions.append(
                    {
                        "plugin_id": pid,
                        "plugin_name": meta.name,
                        "plugin_logo": meta.logo,
                        "plugin_logo_color": meta.logo_color,
                        **qa.to_dict(),
                    }
                )
        return actions

    def run_quick_action(
        self,
        db: Session,
        plugin_id: str,
        action_id: str,
        *,
        user: AuthUser | None = None,
    ) -> SystemTaskRun:
        if plugin_id not in self._registry:
            self.scan_directory(db)
        rec = self._registry.get(plugin_id)
        if not rec or not rec.instance:
            raise KeyError(f"未找到插件：{plugin_id}")
        qa = next((a for a in rec.instance.meta.quick_actions if a.action_id == action_id), None)
        if not qa:
            raise KeyError(f"插件 {plugin_id} 未声明快捷操作：{action_id}")
        return self.run_plugin(
            db,
            plugin_id,
            override_config=dict(qa.params_override),
            trigger_mode=f"quick_action:{action_id}",
            user=user,
        )

    def update_plugin_config(
        self,
        db: Session,
        plugin_id: str,
        *,
        is_enabled: bool | None = None,
        schedule: str | None = None,
        schedule_enabled: bool | None = None,
        config: dict[str, Any] | None = None,
        user: AuthUser | None = None,
    ) -> dict[str, Any]:
        if plugin_id not in self._registry:
            self.scan_directory(db)
        rec = self._registry.get(plugin_id)
        if not rec or not rec.instance:
            raise KeyError(f"未找到插件：{plugin_id}")

        row = db.execute(
            select(CollectorPluginConfig).where(CollectorPluginConfig.plugin_id == plugin_id)
        ).scalar_one_or_none()
        if not row:
            self._sync_db_configs(db)
            row = db.execute(
                select(CollectorPluginConfig).where(CollectorPluginConfig.plugin_id == plugin_id)
            ).scalar_one()

        if is_enabled is not None:
            row.is_enabled = is_enabled
        existing_json = dict(row.config_json or {})
        merged = {**rec.instance.meta.default_config(), **existing_json}
        if config is not None:
            for k, v in config.items():
                if not str(k).startswith("_"):
                    merged[k] = v
        if schedule is not None and schedule.strip():
            merged["_schedule"] = schedule.strip()[:64]
        if schedule_enabled is not None:
            merged["_schedule_enabled"] = bool(schedule_enabled)
        row.config_json = merged
        db.commit()
        db.refresh(row)

        out_cfg = {k: v for k, v in (row.config_json or {}).items() if not str(k).startswith("_")}
        out_schedule = str((row.config_json or {}).get("_schedule") or rec.instance.meta.default_schedule)
        out_schedule_enabled = bool((row.config_json or {}).get("_schedule_enabled", True))

        write_audit_log(
            db,
            action="plugin_config_update",
            resource_type="collector_plugin",
            resource_id=plugin_id,
            detail={
                "is_enabled": row.is_enabled,
                "schedule": out_schedule,
                "schedule_enabled": out_schedule_enabled,
                "config": out_cfg,
            },
            user=user,
        )
        return {
            "plugin_id": plugin_id,
            "is_enabled": row.is_enabled,
            "schedule": out_schedule,
            "schedule_enabled": out_schedule_enabled,
            "config": out_cfg,
        }

    def _ensure_data_source(self, db: Session, plugin: BaseCollectorPlugin) -> DataSource:
        meta = plugin.meta
        src = db.execute(
            select(DataSource).where(DataSource.name == meta.name)
        ).scalar_one_or_none()
        if not src:
            src = DataSource(
                name=meta.name[:128],
                source_type=meta.source_type[:32],
                base_url=meta.base_url[:512] or f"plugin://{meta.plugin_id}",
                region=meta.default_region[:64],
                industry=meta.default_industry[:64],
                schedule_cron=meta.default_schedule[:64],
                rate_limit_rpm=30,
                respect_robots=True,
                compliance_status="approved",
                compliance_note=f"由采集器插件 {meta.plugin_id} (v{meta.version}) 自动注册",
                is_enabled=True,
                last_status="idle",
            )
            db.add(src)
            db.commit()
            db.refresh(src)
        return src

    @staticmethod
    def _parse_dt(dt_str: str) -> datetime | None:
        if not dt_str:
            return None
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
            try:
                return datetime.strptime(dt_str.strip()[:19], fmt)
            except ValueError:
                continue
        return None

    def run_plugin(
        self,
        db: Session,
        plugin_id: str,
        *,
        override_config: dict[str, Any] | None = None,
        trigger_mode: str = "manual",
        user: AuthUser | None = None,
    ) -> SystemTaskRun:
        """统一执行指定采集器插件，并完成去重入库、商机比对与审计留痕"""
        if plugin_id not in self._registry:
            self.scan_directory(db)
        rec = self._registry.get(plugin_id)
        if not rec or not rec.instance:
            raise KeyError(f"未找到插件：{plugin_id}")

        plugin = rec.instance
        meta = plugin.meta
        cfg_row = db.execute(
            select(CollectorPluginConfig).where(CollectorPluginConfig.plugin_id == plugin_id)
        ).scalar_one_or_none()
        effective_cfg = {
            **meta.default_config(),
            **((cfg_row.config_json or {}) if cfg_row else {}),
            **(override_config or {}),
        }

        actor = user.username if user else "system_bot"
        started = datetime.utcnow()
        source = self._ensure_data_source(db, plugin)

        task_type = "sc_ggzyjy_crawl" if plugin_id == "sc_ggzyjy_s004" else f"plugin:{plugin_id}"
        task = SystemTaskRun(
            task_type=task_type[:32],
            trigger_mode=trigger_mode,
            triggered_by=actor,
            status="running",
            started_at=started,
        )
        db.add(task)
        db.commit()
        db.refresh(task)

        try:
            existing_hashes = set(
                db.execute(
                    select(RawDocument.url_hash).where(RawDocument.source_id == source.id)
                ).scalars().all()
            )
            run_res = plugin.collect(effective_cfg, existing_url_hashes=existing_hashes)

            opportunities = db.execute(
                select(Opportunity).where(Opportunity.is_deleted == False)  # noqa: E712
            ).scalars().all()
            projects = db.execute(
                select(DictProject).where(DictProject.is_deleted == False)  # noqa: E712
            ).scalars().all()

            new_count = 0
            updated_count = 0
            matched_count = 0
            matched_samples: list[dict[str, Any]] = []

            for item in run_res.items:
                if not item.source_url:
                    continue
                url_hash = hashlib.sha256(item.source_url.encode("utf-8")).hexdigest()
                existing_doc = db.execute(
                    select(RawDocument).where(RawDocument.url_hash == url_hash)
                ).scalar_one_or_none()

                cleaned_text = (
                    existing_doc.cleaned_text
                    if existing_doc and existing_doc.cleaned_text and not item.cleaned_text
                    else item.cleaned_text
                )
                extracted = dict(item.extracted or {})
                extracted.setdefault("title", item.title)
                extracted.setdefault("region", item.region or meta.default_region)
                extracted.setdefault("industry", item.industry or meta.default_industry)
                extracted.setdefault("trading_source", item.source_name or meta.name)

                matches = compare_item_with_opportunities(
                    extracted, cleaned_text, opportunities, projects
                )
                if matches:
                    matched_count += 1
                    if len(matched_samples) < 8:
                        matched_samples.append(
                            {
                                "title": item.title,
                                "detail_url": item.source_url,
                                "top_match": matches[0],
                            }
                        )

                meta_payload = {
                    "plugin_id": plugin_id,
                    "extracted": extracted,
                    "matched_opportunities": matches,
                    "source_record_id": item.external_id,
                    "raw_record_summary": {
                        k: v for k, v in (item.raw_record or {}).items() if k != "content"
                    },
                }
                content_hash = hashlib.sha256(cleaned_text.encode("utf-8")).hexdigest()
                pub_dt = self._parse_dt(item.published_at)
                region_val = (item.region or meta.default_region)[:60]
                industry_val = (item.industry or meta.default_industry)[:60]
                dept_val = (item.department or item.source_name or meta.name)[:120]

                if existing_doc:
                    existing_doc.metadata_json = meta_payload
                    existing_doc.region = region_val
                    existing_doc.industry = industry_val
                    existing_doc.department = dept_val
                    if cleaned_text and not existing_doc.cleaned_text:
                        existing_doc.cleaned_text = cleaned_text[:60000]
                    existing_doc.parse_status = "parsed"
                    raw_doc = existing_doc
                    updated_count += 1
                else:
                    raw_doc = RawDocument(
                        source_id=source.id,
                        source_type=meta.source_type[:32],
                        title=(item.title or "未命名公告")[:250],
                        source_url=item.source_url[:500],
                        url_hash=url_hash,
                        content_hash=content_hash,
                        published_at=pub_dt,
                        collected_at=datetime.utcnow(),
                        region=region_val,
                        department=dept_val,
                        industry=industry_val,
                        raw_text=None,
                        cleaned_text=cleaned_text[:60000],
                        metadata_json=meta_payload,
                        parse_status="parsed",
                    )
                    db.add(raw_doc)
                    db.flush()
                    new_count += 1

                sig = db.execute(
                    select(PolicySignal).where(PolicySignal.raw_doc_id == raw_doc.id)
                ).scalar_one_or_none()
                ann_type = str(extracted.get("announcement_type") or "公开情报")
                tags = [ann_type, region_val, industry_val]
                if matches:
                    tags.append("已匹配商机")
                alert_level = "high" if matches else "normal"
                summary_txt = str(extracted.get("summary") or item.title)[:480]

                if sig:
                    sig.title = raw_doc.title
                    sig.summary = summary_txt
                    sig.department = dept_val
                    sig.region = region_val
                    sig.industry = industry_val
                    sig.tags = tags
                    sig.alert_level = alert_level
                    sig.is_opportunity_candidate = bool(matches or industry_val != "工程建设")
                else:
                    db.add(
                        PolicySignal(
                            raw_doc_id=raw_doc.id,
                            title=raw_doc.title,
                            signal_type=meta.source_type[:32],
                            source_name=(item.source_name or meta.name)[:120],
                            source_url=raw_doc.source_url,
                            published_at=pub_dt,
                            collected_at=datetime.utcnow(),
                            region=region_val,
                            department=dept_val,
                            industry=industry_val,
                            summary=summary_txt,
                            tags=tags,
                            alert_level=alert_level,
                            is_opportunity_candidate=bool(matches or industry_val != "工程建设"),
                        )
                    )

            duration = round((datetime.utcnow() - started).total_seconds(), 2)
            summary = (
                f"插件[{meta.name}]执行完成：远程 {run_res.total_remote} 条，"
                f"本次处理 {len(run_res.items)} 条（新增 {new_count} / 更新比对 {updated_count}），"
                f"命中系统商机/项目 {matched_count} 条，耗时 {duration}s。"
            )
            detail: dict[str, Any] = {
                "plugin_id": plugin_id,
                "config_used": effective_cfg,
                "total_remote": run_res.total_remote,
                "fetched": len(run_res.items),
                "new_count": new_count,
                "updated_count": updated_count,
                "detail_errors": run_res.errors,
                "matched_count": matched_count,
                "matched_samples": matched_samples,
                "duration_sec": duration,
            }
            source.last_run_at = datetime.utcnow()
            source.last_status = "success"
            source.last_error = ""
            if cfg_row:
                cfg_row.last_run_at = datetime.utcnow()
                cfg_row.last_status = "success"
                cfg_row.last_summary = summary[:490]

            task.status = "success"
            task.summary = summary
            task.detail_json = detail
            task.finished_at = datetime.utcnow()
            db.commit()
            db.refresh(task)

            write_audit_log(
                db,
                action="plugin_run",
                resource_type="collector_plugin",
                resource_id=plugin_id,
                result="success",
                detail={"trigger_mode": trigger_mode, "summary": summary, "matched_count": matched_count},
                user=user,
                username=actor,
                role_code=",".join(user.role_codes) if user else "system_bot",
            )
            return task
        except Exception as exc:
            source.last_run_at = datetime.utcnow()
            source.last_status = "failed"
            source.last_error = str(exc)[:450]
            if cfg_row:
                cfg_row.last_run_at = datetime.utcnow()
                cfg_row.last_status = "failed"
                cfg_row.last_summary = f"执行失败：{str(exc)[:300]}"
            task.status = "failed"
            task.summary = f"插件[{meta.name}]执行失败：{str(exc)[:300]}"
            task.detail_json = {"plugin_id": plugin_id, "error": str(exc)}
            task.finished_at = datetime.utcnow()
            db.commit()
            db.refresh(task)
            return task

    def run_all_enabled(
        self,
        db: Session,
        *,
        trigger_mode: str = "scheduled",
        user: AuthUser | None = None,
    ) -> list[SystemTaskRun]:
        self.scan_directory(db)
        enabled_rows = db.execute(
            select(CollectorPluginConfig)
            .where(CollectorPluginConfig.is_enabled == True)  # noqa: E712
            .order_by(CollectorPluginConfig.id)
        ).scalars().all()
        runs: list[SystemTaskRun] = []
        for row in enabled_rows:
            if row.plugin_id in self._registry:
                runs.append(
                    self.run_plugin(
                        db,
                        row.plugin_id,
                        trigger_mode=trigger_mode,
                        user=user,
                    )
                )
        return runs


plugin_manager = CollectorPluginManager()
