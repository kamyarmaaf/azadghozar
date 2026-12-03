from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('accounts', '0016_authsession')]
    operations = [migrations.AlterField(
        model_name='otpchallenge', name='purpose',
        field=models.CharField(max_length=20, choices=[('signup', 'ثبت‌نام'), ('login', 'ورود'), ('password_reset', 'بازیابی رمز'), ('service_report', 'دریافت گزارش خدمات')]),
    )]
