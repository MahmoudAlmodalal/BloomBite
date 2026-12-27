from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="PilotRevision",
            fields=[
                (
                    "revision",
                    models.PositiveBigIntegerField(primary_key=True, serialize=False),
                ),
                ("actor_id", models.PositiveIntegerField()),
                ("grant_id", models.PositiveIntegerField()),
                ("changed_at", models.DateTimeField(auto_now_add=True)),
                ("reason", models.CharField(max_length=200)),
                ("orders", models.BooleanField(default=False)),
                ("payments", models.BooleanField(default=False)),
                ("promotions", models.BooleanField(default=False)),
                ("dispatch", models.BooleanField(default=False)),
                ("customers", models.JSONField(default=list)),
                ("areas", models.JSONField(default=list)),
            ],
        ),
    ]
