from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

from .models import AuthSession, User
from .sessions import INVALID_SESSION, require_live_session, token_identity
from .tokens import RefreshToken


class RefreshInput(serializers.Serializer):
    refresh = serializers.CharField(max_length=8192, trim_whitespace=False)


class SessionTokenRefreshView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'

    @transaction.atomic
    def post(self, request):
        form = RefreshInput(data=request.data)
        form.is_valid(raise_exception=True)
        try:
            token = RefreshToken(form.validated_data['refresh'])
        except TokenError as error:
            raise InvalidToken(INVALID_SESSION) from error
        user_id, _, _ = token_identity(token)
        user = User.objects.select_for_update().filter(pk=user_id, is_active=True).first()
        if user is None:
            raise InvalidToken(INVALID_SESSION)
        require_live_session(token, user, for_refresh=True, lock=True)
        response = Response({'access': str(token.access_token)})
        response['Cache-Control'] = 'no-store'
        return response


class LogoutView(APIView):
    # The refresh credential authenticates only its own session. This works
    # after access expiry and after the browser immediately clears local state.
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @transaction.atomic
    def post(self, request):
        form = RefreshInput(data=request.data)
        form.is_valid(raise_exception=True)
        try:
            token = RefreshToken(form.validated_data['refresh'])
            user_id, session_id, jti = token_identity(token)
        except (TokenError, InvalidToken):
            # Already unusable credentials need no further revocation.
            return Response(status=204)
        # Same user -> session lock order as issuance and refresh. Invalid or
        # repeated logout must never revoke another login or disclose its state.
        User.objects.select_for_update().filter(pk=user_id).first()
        AuthSession.objects.filter(pk=session_id, user_id=user_id, refresh_jti=jti, revoked_at__isnull=True).update(revoked_at=timezone.now())
        response = Response(status=204)
        response['Cache-Control'] = 'no-store'
        return response
