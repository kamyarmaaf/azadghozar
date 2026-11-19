from django.contrib import admin
from .models import HomepageBanner, NewsletterSubscriber, OrganizationCase, PaymentGateway, SiteSettings, Wallet

admin.site.register([HomepageBanner, NewsletterSubscriber, OrganizationCase, SiteSettings])


@admin.register(PaymentGateway)
class PaymentGatewayAdmin(admin.ModelAdmin):
    list_display = ('provider', 'enabled', 'priority')
    list_editable = ('enabled', 'priority')
    readonly_fields = ('provider',)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Wallet)
class WalletAdmin(admin.ModelAdmin):
    list_display = ('user', 'initial_credit', 'sandbox_credit')
    search_fields = ('user__username', 'user__phone_number')
    readonly_fields = ('user', 'initial_credit', 'sandbox_credit')

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
