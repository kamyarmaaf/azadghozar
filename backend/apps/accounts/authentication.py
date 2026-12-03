from rest_framework_simplejwt.authentication import JWTAuthentication

from .sessions import require_live_session, token_identity


class SessionJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        token_identity(validated_token)
        user = super().get_user(validated_token)
        require_live_session(validated_token, user)
        return user
