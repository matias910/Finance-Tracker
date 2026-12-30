from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, ["localhost", "127.0.0.1"]),
    DJANGO_SECRET_KEY=(str, "insecure-dev-only-change-me"),
    DJANGO_CSRF_TRUSTED_ORIGINS=(
        list,
        ["http://localhost:5173", "http://127.0.0.1:5173"],
    ),
    FX_CACHE_TTL_HOURS=(int, 4),
    FX_HTTP_TIMEOUT_SECONDS=(int, 5),
    LOGIN_RATE_LIMIT=(str, "5/min"),
    SHEETS_WEBHOOK_URL=(str, ""),
    SHEETS_WEBHOOK_SECRET=(str, ""),
)

env_file = REPO_ROOT / ".env"
if env_file.exists():
    environ.Env.read_env(env_file)

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env("DJANGO_DEBUG")
ALLOWED_HOSTS = env("DJANGO_ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env("DJANGO_CSRF_TRUSTED_ORIGINS")
COOKIE_SECURE = env.bool("DJANGO_COOKIE_SECURE", default=not DEBUG)

# Single-origin frontend serving (enabled in production Docker image, off in local Vite dev)
SERVE_FRONTEND = env.bool("DJANGO_SERVE_FRONTEND", default=not DEBUG)
FRONTEND_DIST_DIR = Path(env("FRONTEND_DIST_DIR", default=str(REPO_ROOT / "frontend" / "dist")))

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "finance",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": env.db(
        "DATABASE_URL",
        default="postgres://finance_tracker:finance_tracker_dev@127.0.0.1:5433/finance_tracker",
    )
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "America/Bogota"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}

_NO_CACHE_FILENAMES = {
    "index.html",
    "sw.js",
    "registerSW.js",
    "manifest.webmanifest",
}


def _whitenoise_headers(headers: dict[str, str], path: str, url: str) -> None:
    if Path(path).name in _NO_CACHE_FILENAMES:
        headers["Cache-Control"] = "no-cache"


WHITENOISE_ADD_HEADERS_FUNCTION = _whitenoise_headers
if SERVE_FRONTEND and FRONTEND_DIST_DIR.is_dir():
    WHITENOISE_ROOT = str(FRONTEND_DIST_DIR)

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Session & CSRF Cookie Security (ADR-001 Decision #8)
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = COOKIE_SECURE
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = COOKIE_SECURE

# HTTPS / Reverse Proxy / Security Headers (Milestone 5 Hardening)
USE_X_FORWARDED_PROTO = env.bool("DJANGO_USE_X_FORWARDED_PROTO", default=not DEBUG)
if USE_X_FORWARDED_PROTO:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=not DEBUG)
SECURE_REDIRECT_EXEMPT = [r"^healthz/$"]
SECURE_HSTS_SECONDS = env.int("DJANGO_SECURE_HSTS_SECONDS", default=0 if DEBUG else 31536000)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool(
    "DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS",
    default=not DEBUG,
)
SECURE_HSTS_PRELOAD = env.bool("DJANGO_SECURE_HSTS_PRELOAD", default=not DEBUG)
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"

# Cache backend: PostgreSQL DatabaseCache in production so login throttling is shared across workers
CACHE_BACKEND_MODE = (
    env(
        "DJANGO_CACHE_BACKEND",
        default="locmem" if DEBUG else "database",
    )
    .strip()
    .lower()
)

if CACHE_BACKEND_MODE == "database":
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.db.DatabaseCache",
            "LOCATION": "django_cache_table",
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "finance-tracker-default",
        }
    }

_raw_num_proxies = env("DJANGO_NUM_PROXIES", default=None)
if _raw_num_proxies is None or str(_raw_num_proxies).strip() == "":
    DRF_NUM_PROXIES = None if DEBUG else 1
else:
    DRF_NUM_PROXIES = int(_raw_num_proxies)

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "COERCE_DECIMAL_TO_STRING": True,
    "NUM_PROXIES": DRF_NUM_PROXIES,
    "DEFAULT_THROTTLE_RATES": {
        "login": env("LOGIN_RATE_LIMIT"),
    },
}

# Live USD/COP FX Configuration (ADR-001 Decision #7)
FX_CACHE_TTL_HOURS = env("FX_CACHE_TTL_HOURS")
FX_HTTP_TIMEOUT_SECONDS = env("FX_HTTP_TIMEOUT_SECONDS")
FX_PRIMARY_URL = "https://open.er-api.com/v6/latest/USD"
FX_FALLBACK_URL = (
    "https://www.datos.gov.co/resource/32sa-8ii3.json?$order=vigenciadesde%20DESC&$limit=1"
)

# Optional one-way Google Sheets mirror webhook (M5.2 parallel run)
SHEETS_WEBHOOK_URL = env("SHEETS_WEBHOOK_URL").strip()
SHEETS_WEBHOOK_SECRET = env("SHEETS_WEBHOOK_SECRET").strip()

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "WARNING",
    },
}
