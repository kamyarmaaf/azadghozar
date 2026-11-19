import secrets

from django.db import migrations, models
from django.db.models.functions import Trim, Upper


def normalize_existing_codes(apps, schema_editor):
    users = apps.get_model("accounts", "User").objects.using(schema_editor.connection.alias)
    invalid = users.filter(models.Q(referral_code="") | ~models.Q(referral_code=Upper(Trim("referral_code"))))
    for user in invalid.only("id", "referral_code").order_by("id").iterator():
        code = user.referral_code.strip().upper()
        if not code or len(code) > 16 or users.exclude(pk=user.pk).filter(referral_code=code).exists():
            while True:
                code = "AZ-" + "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
                if not users.filter(referral_code=code).exists():
                    break
        users.filter(pk=user.pk).update(referral_code=code)


class Migration(migrations.Migration):
    dependencies = [("accounts", "0012_alter_referral_reward_type_referralpointentry")]

    operations = [
        migrations.RunPython(normalize_existing_codes, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.CheckConstraint(
                condition=models.Q(referral_code=Upper(Trim("referral_code"))) & ~models.Q(referral_code=""),
                name="account_referral_code_canonical",
            ),
        ),
    ]
