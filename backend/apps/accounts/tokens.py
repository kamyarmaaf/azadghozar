from datetime import datetime, timezone

from django.db import transaction
from django.utils.crypto import constant_time_compare
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import AccessToken as JWTAccessToken, RefreshToken as JWTRefreshToken

from .models import AuthSession, User


class RefreshToken(JWTRefreshToken):
    @classmethod
    @transaction.atomic
    def for_user(cls, user):
        current = User.objects.select_for_update().get(pk=user.pk)
        if not current.is_active or not constant_time_compare(current.password, user.password):
            raise AuthenticationFailed('اعتبار ورود تغییر کرده است؛ دوباره وارد شوید.')
        token = super().for_user(current)
        session = AuthSession.objects.create(
            user=current, refresh_jti=token[api_settings.JTI_CLAIM], auth_hash=current.get_session_auth_hash(),
            expires_at=datetime.fromtimestamp(token['exp'], tz=timezone.utc),
        )
        token['sid'] = str(session.pk)
        return token


class AccessToken(JWTAccessToken):
    @classmethod
    def for_user(cls, user):
        # Internal fixtures/tools issuing an access token still use the real
        # session issuer, rather than creating an unrevocable signed token.
        return RefreshToken.for_user(user).access_token
