"""Passenger WSGI entry point, also checks maintenance before Django is loaded."""
import os
import sys
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))
from hosting_env import load_hosting_environment
load_hosting_environment(APP_ROOT)
from config.wsgi import application as django_application
from whitenoise import WhiteNoise

# Public assets bypass Django's request/middleware stack on Passenger.
# Neither MEDIA_ROOT nor private-media is registered here.
public_application = WhiteNoise(django_application, max_age=604800)
assets = APP_ROOT / 'frontend_public'
for directory in ['images', 'fonts']:
    if (assets / directory).is_dir():
        public_application.add_files(str(assets / directory), prefix=f'/{directory}/')


def application(environ, start_response):
    if (APP_ROOT / 'tmp' / 'hosting-maintenance').exists():
        body = 'در حال به‌روزرسانی سایت هستیم؛ کمی بعد دوباره تلاش کنید.'.encode('utf-8')
        start_response('503 Service Unavailable', [('Content-Type', 'text/plain; charset=utf-8'), ('Retry-After', '60'), ('Cache-Control', 'no-store'), ('Content-Length', str(len(body)))])
        return [body]
    return public_application(environ, start_response)
