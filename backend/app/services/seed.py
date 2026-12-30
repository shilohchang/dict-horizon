from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.rbac import ROLE_DEFINITIONS
from app.core.security import hash_password
from app.models.entities import (
    CityScoringPolicy,
    SensitiveWord,
    SysOrg,
    SysRole,
    SysUser,
    SysUserRole,
)

DEFAULT_DEMO_PASSWORD = "Horizon@2026"


def ensure_seed_data(db: Session) -> None:
    """
    仅初始化系统运行必需的基础元数据（无业务假数据）：
    1. 6 类标准 RBAC 角色
    2. 系统管理员 (admin) 与系统自动化账号 (system_bot)
    3. 默认市公司份额评分口径（数量份额目标 70% / 金额份额目标 65%）
    4. 基础合规敏感词规则
    """

    # 1. 6 类标准角色
    role_map: dict[str, SysRole] = {}
    for rdef in ROLE_DEFINITIONS:
        role = db.execute(
            select(SysRole).where(SysRole.role_code == rdef["role_code"])
        ).scalar_one_or_none()
        if not role:
            role = SysRole(
                role_code=rdef["role_code"],
                role_name=rdef["role_name"],
                description=rdef["description"],
                data_scope=rdef["data_scope"],
                permissions=rdef["permissions"],
            )
            db.add(role)
            db.flush()
        else:
            role.role_name = rdef["role_name"]
            role.description = rdef["description"]
            role.data_scope = rdef["data_scope"]
            role.permissions = rdef["permissions"]
        role_map[rdef["role_code"]] = role

    # 2. 默认根组织（若库中尚无组织）
    root_org = db.execute(
        select(SysOrg).where(SysOrg.org_code == "CITY_HQ")
    ).scalar_one_or_none()
    if not root_org:
        root_org = SysOrg(
            parent_id=None,
            org_code="CITY_HQ",
            org_name="市级分公司（三级机构）",
            org_level=3,
            region="默认区域",
            status="active",
        )
        db.add(root_org)
        db.flush()

    # 3. 系统必需基础账号（admin & system_bot）
    base_users = [
        {
            "username": "admin",
            "display_name": "系统管理员",
            "email": "admin@dict-horizon.local",
            "role_code": "sys_admin",
            "is_system": False,
        },
        {
            "username": "system_bot",
            "display_name": "系统自动化引擎",
            "email": "system@dict-horizon.local",
            "role_code": "system_bot",
            "is_system": True,
        },
    ]
    for uspec in base_users:
        user = db.execute(
            select(SysUser).where(SysUser.username == uspec["username"])
        ).scalar_one_or_none()
        if not user:
            user = SysUser(
                org_id=root_org.id,
                username=uspec["username"],
                display_name=uspec["display_name"],
                email=uspec["email"],
                password_hash=hash_password(DEFAULT_DEMO_PASSWORD),
                is_system_account=uspec["is_system"],
                status="active",
            )
            db.add(user)
            db.flush()

        role = role_map[uspec["role_code"]]
        link = db.execute(
            select(SysUserRole).where(
                SysUserRole.user_id == user.id,
                SysUserRole.role_id == role.id,
            )
        ).scalar_one_or_none()
        if not link:
            db.add(SysUserRole(user_id=user.id, role_id=role.id))

    # 4. 默认份额考核口径（数量份额 70% / 金额份额 65%）
    if not db.execute(select(CityScoringPolicy).limit(1)).scalar_one_or_none():
        db.add(
            CityScoringPolicy(
                policy_code="DICT_STD_POLICY",
                policy_name="政企 DICT 份额考核标准口径",
                count_share_weight=Decimal("0.40"),
                amount_share_weight=Decimal("0.60"),
                target_count_share=Decimal("0.70"),
                target_amount_share=Decimal("0.65"),
                exclude_ignored=True,
                base_score=Decimal("100.00"),
                bonus_cap=Decimal("120.00"),
                description="默认政企 DICT 份额考核口径：数量份额目标 70%、金额份额目标 65%，剔除非运营商中标的忽略项。",
                is_active=True,
            )
        )

    # 5. 基础合规敏感词规则
    words_spec = [
        ("保证中标", "commitment", "block", "请改为“力争满足评标要求，提升中标概率”"),
        ("承诺最低价", "commitment", "block", "严禁在草稿中做出承诺性报价，请经商务审核"),
        ("正式公文编号", "official_doc", "block", "本系统仅生成报批草稿，严禁伪造正式红头公文编号"),
        ("绝密", "compliance", "block", "严禁在本平台录入涉密或非公开信息"),
        ("内部底价", "compliance", "block", "请移除未公开底价信息，仅引用公开预算线索"),
        ("身份证号", "privacy", "block", "严禁采集或录入个人隐私信息"),
    ]
    for word, category, severity, hint in words_spec:
        exists = db.execute(
            select(SensitiveWord).where(SensitiveWord.word == word)
        ).scalar_one_or_none()
        if not exists:
            db.add(
                SensitiveWord(
                    word=word,
                    category=category,
                    severity=severity,
                    replacement_hint=hint,
                    is_enabled=True,
                )
            )

    db.commit()
