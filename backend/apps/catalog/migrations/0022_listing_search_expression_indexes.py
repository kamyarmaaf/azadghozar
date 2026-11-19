"""Match Django PostgreSQL icontains/iexact's UPPER(column) expression.

Build replacements before dropping old indexes; concurrent DDL avoids blocking
normal writes. Non-atomic, idempotent steps support retry after interruption.
"""
from django.contrib.postgres.indexes import GinIndex, OpClass
from django.db import migrations
from django.db.models.functions import Upper


FIELDS = ('brand_name', 'model_name', 'trim_name', 'city')
SHORT = ('brand', 'model', 'trim', 'city')


def replace_indexes(apps, schema_editor, reverse=False):
    if schema_editor.connection.vendor != 'postgresql':
        return  # PostgreSQL-only performance indexes, no data/constraint changes.
    for field, short in zip(FIELDS, SHORT):
        new = f'listing_{short}_trgm_idx' if reverse else f'listing_u{short}_trgm_idx'
        old = f'listing_u{short}_trgm_idx' if reverse else f'listing_{short}_trgm_idx'
        # An interrupted concurrent build can leave an invalid index. Repair only
        # this migration's index, so IF NOT EXISTS cannot silently skip it.
        with schema_editor.connection.cursor() as cursor:
            cursor.execute('SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname=%s', [new])
            row = cursor.fetchone()
        if row is not None and not row[0]:
            schema_editor.execute(f'DROP INDEX CONCURRENTLY IF EXISTS "{new}"')
        expression = f'"{field}"' if reverse else f'UPPER("{field}")'
        schema_editor.execute(f'CREATE INDEX CONCURRENTLY IF NOT EXISTS "{new}" ON "catalog_vehiclelisting" USING gin ({expression} gin_trgm_ops)')
        schema_editor.execute(f'DROP INDEX CONCURRENTLY IF EXISTS "{old}"')
    # Expression statistics must exist immediately: otherwise a common first
    # search term may be chosen over a selective second term until auto-analyze.
    schema_editor.execute('ANALYZE "catalog_vehiclelisting"')


def forwards(apps, schema_editor):
    replace_indexes(apps, schema_editor)


def backwards(apps, schema_editor):
    replace_indexes(apps, schema_editor, reverse=True)


class Migration(migrations.Migration):
    atomic = False
    dependencies = [('catalog', '0021_auction_party_confirmations')]
    operations = [migrations.SeparateDatabaseAndState(
        database_operations=[migrations.RunPython(forwards, backwards)],
        state_operations=[
            *[migrations.RemoveIndex('vehiclelisting', f'listing_{short}_trgm_idx') for short in SHORT],
            *[migrations.AddIndex('vehiclelisting', GinIndex(OpClass(Upper(field), name='gin_trgm_ops'),
                name=f'listing_u{short}_trgm_idx')) for field, short in zip(FIELDS, SHORT)],
        ],
    )]
