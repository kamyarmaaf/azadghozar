from uuid import UUID

from django.utils import timezone
from django.utils.crypto import constant_time_compare
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.settings import api_settings

from .models import AuthSession

INVALID_SESSION = 'نشست شما باطل یا منقضی شده است؛ دوباره وارد شوید.'


def token_identity(token):
    try:
        raw_user = token[api_settings.USER_ID_CLAIM]
        raw_sid = token['sid']
        raw_jti = token[api_settings.JTI_CLAIM]
        if isinstance(raw_user, bool) or not isinstance(raw_user, (str, int)):
            raise ValueError
        user_text = str(raw_user)
        if not user_text.isascii() or not user_text.isdecimal() or not 0 < int(user_text) < 2**63:
            raise ValueError
        if not isinstance(raw_sid, str) or not isinstance(raw_jti, str) or not 0 < len(raw_jti) <= 255:
            raise ValueError
        return int(user_text), UUID(raw_sid), raw_jti
    except (KeyError, ValueError, TypeError, AttributeError) as error:
        raise InvalidToken(INVALID_SESSION) from error


def require_live_session(token, user, *, for_refresh=False, lock=False):
    user_id, session_id, jti = token_identity(token)
    if user_id != user.pk or not user.is_active:
        raise InvalidToken(INVALID_SESSION)
    queryset = AuthSession.objects.filter(pk=session_id, user_id=user_id)
    if lock:
        queryset = queryset.select_for_update()
    session = queryset.first()
    if (session is None or session.revoked_at is not None or session.expires_at <= timezone.now()
            or not constant_time_compare(session.auth_hash, user.get_session_auth_hash())
            or (for_refresh and session.refresh_jti != jti)):
        raise InvalidToken(INVALID_SESSION)
    return session
