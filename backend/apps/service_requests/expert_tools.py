import unicodedata
from uuid import UUID
from django.db.models import Count, Q, CharField
from django.db.models.functions import Cast
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from .models import ServiceRequest, ServiceReportAttachment
from .permissions import IsExpertOrAdmin


def expert_scope(queryset, user):
    return queryset if user.is_staff else queryset.filter(assigned_expert=user)


def search_missions(queryset, query):
    query = ''.join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in query.strip()[:100])
    queryset = queryset.alias(tracking_text=Cast('public_id', CharField()))
    for term in query.split()[:8]:
        tracking = Q(tracking_text__icontains=term)
        try:
            tracking |= Q(public_id=UUID(term))
        except ValueError:
            pass
        phone = '98'+term[1:] if term.startswith('09') and term.isdecimal() else term
        queryset = queryset.filter(Q(contact_name__icontains=term) | Q(contact_phone__icontains=phone)
            | Q(vehicle_type__icontains=term) | Q(listing__brand_name__icontains=term)
            | Q(listing__model_name__icontains=term) | tracking)
    return queryset


class ExpertSummaryView(APIView):
    permission_classes = (IsExpertOrAdmin,)

    def get(self, request):
        queryset = expert_scope(ServiceRequest.objects.all(), request.user)
        counts = queryset.aggregate(total=Count('pk'), **{key: Count('pk', filter=Q(status=key)) for key in ServiceRequest.Status.values})
        return Response(counts, headers={'Cache-Control': 'private, no-store'})


def report_attachment_response(item):
    try:
        stream = item.file.open('rb')
    except OSError as exc:
        raise Http404 from exc
    response = FileResponse(stream, as_attachment=True, filename=item.original_name, content_type=item.content_type)
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Content-Security-Policy'] = "default-src 'none'; sandbox"
    return response


class ReportAttachmentDownloadView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, request_id, attachment_id):
        queryset = ServiceReportAttachment.objects.filter(service_request__public_id=request_id)
        if not request.user.is_staff:
            queryset = queryset.filter(Q(service_request__requester=request.user) | Q(service_request__assigned_expert=request.user, service_request__assigned_expert__role='expert'))
        item = get_object_or_404(queryset, pk=attachment_id)
        return report_attachment_response(item)
