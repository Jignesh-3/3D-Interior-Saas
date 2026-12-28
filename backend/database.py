"""
Database configuration, SQLAlchemy engine/session setup, and strict
multi-tenant TenantRepository base helper for InteriorSaaS.
"""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path
from typing import Any, Generator, Generic, Sequence, TypeVar

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import Select, create_engine, select
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    """Application settings loaded from `backend/.env`."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Local MySQL 8+ credentials
    DB_HOST: str = "127.0.0.1"
    DB_PORT: int = 3306
    DB_USER: str = "root"
    DB_PASSWORD: str = ""
    DB_NAME: str = "interior_saas"
    DATABASE_URL: str = ""

    # Local storage
    LOCAL_STORAGE_DIR: str = "./local_storage"
    FILES_URL_PREFIX: str = "/files"

    # Gemini AI
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-4-hydrogen"

    # App defaults
    APP_ENV: str = "development"
    APP_HOST: str = "127.0.0.1"
    APP_PORT: int = 8000
    DEFAULT_GST_RATE: Decimal = Decimal("18.00")
    DEMO_OTP_CODE: str = "123456"

    def get_storage_dir(self) -> Path:
        """Resolve local storage directory relative to `backend/` if not absolute."""
        raw = Path(self.LOCAL_STORAGE_DIR)
        return raw.resolve() if raw.is_absolute() else (BACKEND_DIR / raw).resolve()

    def get_sqlalchemy_url(self, include_database: bool = True) -> str | URL:
        """
        Return a SQLAlchemy URL for MySQL + PyMySQL.
        Uses explicit DATABASE_URL if set; otherwise builds via URL.create()
        so passwords containing special characters (@, #, $, %, /) work safely.
        """
        if self.DATABASE_URL and self.DATABASE_URL.strip() and include_database:
            return self.DATABASE_URL.strip()
        return URL.create(
            drivername="mysql+pymysql",
            username=self.DB_USER,
            password=self.DB_PASSWORD,
            host=self.DB_HOST,
            port=self.DB_PORT,
            database=self.DB_NAME if include_database else None,
            query={"charset": "utf8mb4"},
        )


settings = Settings()


class Base(DeclarativeBase):
    """Shared SQLAlchemy 2.0 Declarative Base."""


engine = create_engine(
    settings.get_sqlalchemy_url(include_database=True),
    pool_pre_ping=True,
    pool_recycle=3600,
    echo=False,
    future=True,
)

SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy Session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


ModelT = TypeVar("ModelT", bound=Base)


class TenantRepository(Generic[ModelT]):
    """
    Base multi-tenant CRUD helper.

    Every tenant-owned query MUST pass through this repository so `studio_id`
    scoping is guaranteed across reads, writes, locks (`FOR UPDATE`), and deletes.
    """

    def __init__(self, db: Session, studio_id: int, model: type[ModelT]) -> None:
        if studio_id is None or studio_id <= 0:
            raise ValueError("TenantRepository requires a positive integer studio_id.")
        if not hasattr(model, "studio_id"):
            raise TypeError(
                f"Model {model.__name__} does not define a `studio_id` column."
            )
        self.db = db
        self.studio_id = studio_id
        self.model = model

    def base_query(self) -> Select[tuple[ModelT]]:
        """Return a SELECT statement strictly scoped to `self.studio_id`."""
        return select(self.model).where(self.model.studio_id == self.studio_id)

    def get_by_id(
        self,
        record_id: int,
        *,
        for_update: bool = False,
    ) -> ModelT | None:
        """Fetch a single tenant-scoped record by primary key, optionally locking the row."""
        stmt = self.base_query().where(self.model.id == record_id)
        if for_update:
            stmt = stmt.with_for_update()
        return self.db.execute(stmt).scalar_one_or_none()

    def get_one(
        self,
        *filters: Any,
        for_update: bool = False,
    ) -> ModelT | None:
        """Fetch a single tenant-scoped record matching additional filters."""
        stmt = self.base_query().where(*filters)
        if for_update:
            stmt = stmt.with_for_update()
        return self.db.execute(stmt).scalar_one_or_none()

    def list_all(
        self,
        *filters: Any,
        order_by: Any | None = None,
        limit: int | None = None,
        offset: int | None = None,
    ) -> Sequence[ModelT]:
        """List all tenant-scoped records matching optional filters."""
        stmt = self.base_query()
        if filters:
            stmt = stmt.where(*filters)
        if order_by is not None:
            if isinstance(order_by, (list, tuple)):
                stmt = stmt.order_by(*order_by)
            else:
                stmt = stmt.order_by(order_by)
        if offset is not None:
            stmt = stmt.offset(offset)
        if limit is not None:
            stmt = stmt.limit(limit)
        return self.db.execute(stmt).scalars().all()

    def create(self, **kwargs: Any) -> ModelT:
        """Instantiate and add a new tenant-scoped record (forces `studio_id`)."""
        provided_studio = kwargs.get("studio_id")
        if provided_studio is not None and provided_studio != self.studio_id:
            raise PermissionError(
                f"Cross-tenant write blocked: expected studio_id={self.studio_id}, "
                f"got {provided_studio}."
            )
        kwargs["studio_id"] = self.studio_id
        instance = self.model(**kwargs)
        self.db.add(instance)
        return instance

    def delete(self, instance: ModelT) -> None:
        """Delete an instance only if it belongs to `self.studio_id`."""
        if getattr(instance, "studio_id", None) != self.studio_id:
            raise PermissionError("Cross-tenant delete blocked.")
        self.db.delete(instance)
