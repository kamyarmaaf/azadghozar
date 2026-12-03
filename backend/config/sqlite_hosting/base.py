"""SQLite hosting schema: PostgreSQL search indexes stay in migration state only."""
from django.contrib.postgres.indexes import GinIndex
from django.db.backends.sqlite3.base import DatabaseWrapper as SQLiteWrapper
from django.db.backends.sqlite3.schema import DatabaseSchemaEditor as SQLiteSchemaEditor


class DatabaseSchemaEditor(SQLiteSchemaEditor):
    def _model_indexes_sql(self, model):
        if not model._meta.managed or model._meta.proxy or model._meta.swapped:
            return []
        result = []
        for field in model._meta.local_fields:
            result.extend(self._field_indexes_sql(model, field))
        for index in model._meta.indexes:
            if not isinstance(index, GinIndex) and (not index.contains_expressions or self.connection.features.supports_expression_indexes):
                result.append(index.create_sql(model, self))
        return result

    def add_index(self, model, index):
        if not isinstance(index, GinIndex):
            return super().add_index(model, index)

    def remove_index(self, model, index):
        # Older releases may have created an ordinary index with this name.
        if isinstance(index, GinIndex):
            self.execute('DROP INDEX IF EXISTS %s' % self.quote_name(index.name))
        else:
            return super().remove_index(model, index)


class DatabaseWrapper(SQLiteWrapper):
    SchemaEditorClass = DatabaseSchemaEditor
