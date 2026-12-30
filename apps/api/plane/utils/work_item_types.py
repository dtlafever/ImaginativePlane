# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import json
from datetime import date
from math import isfinite
from uuid import UUID

from crum import get_current_user
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from plane.app.permissions import issue_hidden_from_guest_user
from plane.db.models import (
    Issue,
    IssueActivity,
    IssueFieldDefinition,
    IssueFieldValue,
    IssueType,
    Project,
    ProjectIssueType,
)
from plane.db.models.state import StateGroup


def project_types(project):
    return ProjectIssueType.objects.filter(
        project=project, workspace_id=project.workspace_id, issue_type__workspace_id=project.workspace_id
    ).select_related("issue_type")


def enable_project_types(project):
    """The caller holds the project row lock for the whole settings write."""
    links = project_types(project)
    for name, is_epic in (("Task", False), ("Epic", True)):
        candidates = links.filter(issue_type__is_active=True, issue_type__is_epic=is_epic)
        if not is_epic:
            candidates = candidates.filter(issue_type__is_default=True) | candidates.filter(
                issue_type__name__iexact=name
            )
        if not candidates.exists():
            issue_type = IssueType.objects.create(
                workspace_id=project.workspace_id, name=name, is_epic=is_epic, is_default=not is_epic
            )
            ProjectIssueType.objects.create(project=project, issue_type=issue_type)
    active = links.filter(is_active=True, issue_type__is_active=True)
    default = active.filter(is_default=True).order_by("created_at", "id").first()
    if default is None:
        default = (
            active.filter(issue_type__is_default=True, issue_type__is_epic=False).order_by("created_at", "id").first()
        )
    if default is None:
        default = active.order_by("issue_type__is_epic", "created_at", "id").first()
    if default is None:
        default = links.filter(issue_type__is_active=True).order_by("issue_type__is_epic", "created_at", "id").first()
        default.is_active = True
        default.save(update_fields=["is_active"])
    links.exclude(pk=default.pk).filter(is_default=True).update(is_default=False)
    links.filter(pk=default.pk).update(is_default=True)
    if not project.is_issue_type_enabled:
        project.is_issue_type_enabled = True
        project.save(update_fields=["is_issue_type_enabled"])


def lock_project(project_id):
    # no_key avoids blocking unrelated FK inserts into the project.
    return Project.objects.select_for_update(no_key=True).get(pk=project_id)


def resolve_type(project, issue, attrs, *, incomplete=False, promoting=False):
    current_id = issue.type_id if issue is not None else None
    explicit = "type" in attrs
    links = project_types(project)
    if explicit:
        requested = attrs["type"]
        requested_id = requested.id if requested is not None else None
        if requested_id is None and project.is_issue_type_enabled and not incomplete:
            raise ValidationError({"type_id": "Select a work item type."})
        if requested_id is not None and (requested_id != current_id or promoting):
            if (
                not project.is_issue_type_enabled
                or not links.filter(issue_type_id=requested_id, is_active=True, issue_type__is_active=True).exists()
            ):
                raise ValidationError({"type_id": "This work item type is unavailable in this project."})
        return requested
    if project.is_issue_type_enabled and not incomplete:
        if current_id is None and (issue is None or promoting):
            default = links.filter(is_default=True, is_active=True, issue_type__is_active=True).first()
            if default is None:
                raise ValidationError({"type_id": "This project has no active default work item type."})
            attrs["type"] = default.issue_type
            return default.issue_type
        if (
            promoting
            and not links.filter(issue_type_id=current_id, is_active=True, issue_type__is_active=True).exists()
        ):
            raise ValidationError({"type_id": "This work item type is unavailable in this project."})
    return issue.type if issue is not None else None


def validate_parent(project, issue, issue_type, attrs, *, incomplete=False, promoting=False):
    if "parent" not in attrs and "type" not in attrs and not promoting:
        return
    parent = attrs.get("parent", issue.parent if issue is not None else None)
    if parent is not None:
        candidates = Issue.objects if incomplete or not project.is_issue_type_enabled else Issue.issue_objects
        parent = (
            candidates.filter(pk=parent.pk, project=project, workspace_id=project.workspace_id)
            .select_related("type")
            .first()
        )
        if parent is None:
            raise ValidationError({"parent_id": "Select a parent in this project."})
        user = get_current_user()
        if user and issue_hidden_from_guest_user(user.id, project.id, parent.id):
            raise ValidationError({"parent_id": "Select a parent you can view."})
        if (
            project.is_issue_type_enabled
            and issue_type
            and issue_type.is_epic
            and not (parent.type and parent.type.is_epic)
        ):
            raise ValidationError({"parent_id": "An Epic cannot be a child of a non-Epic work item."})
        if issue is not None:
            visited = {issue.pk}
            ancestor_id = parent.pk
            while ancestor_id is not None:
                if ancestor_id in visited:
                    raise ValidationError({"parent_id": "This parent would create a work item hierarchy cycle."})
                visited.add(ancestor_id)
                ancestor_id = (
                    Issue.objects.filter(pk=ancestor_id, project=project, workspace_id=project.workspace_id)
                    .values_list("parent_id", flat=True)
                    .first()
                )
    if (
        project.is_issue_type_enabled
        and issue is not None
        and "type" in attrs
        and not (issue_type and issue_type.is_epic)
        and Issue.objects.filter(project=project, parent=issue, type__is_epic=True).exists()
    ):
        raise ValidationError({"type_id": "Move the child Epics before changing this work item's type."})


def normalize_field_value(definition, value, *, active_options_only=True):
    if value is None:
        return None
    kind = definition.kind
    if kind == IssueFieldDefinition.Kind.TEXT and isinstance(value, str):
        if len(value) <= 10000 and "\\x00" not in value:
            return value
    if (
        kind == IssueFieldDefinition.Kind.NUMBER
        and type(value) in (int, float)
        and abs(value) <= 1e100
        and isfinite(value)
    ):
        return value
    if kind == IssueFieldDefinition.Kind.DATE and isinstance(value, str):
        try:
            result = date.fromisoformat(value).isoformat()
            if result == value:
                return result
        except ValueError:
            pass
    if kind == IssueFieldDefinition.Kind.CHECKBOX and type(value) is bool:
        return value
    if kind == IssueFieldDefinition.Kind.SINGLE_SELECT and isinstance(value, str):
        try:
            option_id = UUID(value)
        except ValueError:
            option_id = None
        if option_id:
            options = definition.options.all()
            if active_options_only:
                options = options.filter(is_active=True)
            if any(option.pk == option_id for option in options):
                return str(option_id)
    raise ValidationError("Enter a valid value for this field.")


def issue_field_values(issue):
    if hasattr(issue, "custom_field_values"):
        return issue.custom_field_values
    values = getattr(issue, "current_field_values", None)
    if values is None:
        values = issue.field_values.filter(retired_at__isnull=True)
    return {str(row.definition_id): row.value for row in values}


def with_issue_field_values(queryset):
    from django.db.models import Prefetch

    return queryset.prefetch_related(
        Prefetch(
            "field_values",
            queryset=IssueFieldValue.objects.filter(retired_at__isnull=True),
            to_attr="current_field_values",
        )
    )


def fields_for_type(project, issue_type_id):
    return IssueFieldDefinition.objects.filter(
        project=project, is_active=True, types__project=project, types__issue_type_id=issue_type_id
    ).prefetch_related("options")


def prepare_fields(project, issue, issue_type, attrs, values, *, incomplete=False, promoting=False):
    changed = issue is not None and "type" in attrs and issue.type_id != getattr(issue_type, "pk", None)
    if values is None and not changed and issue is not None and not promoting:
        return {}, []
    if not project.is_issue_type_enabled:
        if values:
            raise ValidationError({"custom_field_values": "Custom fields are disabled in this project."})
        return {}, []
    definitions = {str(field.pk): field for field in fields_for_type(project, issue_type.pk if issue_type else None)}
    old = issue_field_values(issue) if issue is not None else {}
    updates = {}
    errors = {}
    for key, value in (values or {}).items():
        if key not in definitions:
            errors[key] = "This field is unavailable on the selected work item type."
            continue
        try:
            updates[key] = normalize_field_value(definitions[key], value)
        except ValidationError as exc:
            errors[key] = exc.detail[0]
    if changed or issue is None or promoting or updates:
        for key, field in definitions.items():
            if incomplete or not field.is_required or key in errors:
                continue
            value = updates.get(key, old.get(key))
            if value is None or (isinstance(value, str) and not value.strip()):
                errors[key] = "This field is required."
            elif field.kind == IssueFieldDefinition.Kind.SINGLE_SELECT:
                try:
                    normalize_field_value(field, value)
                except ValidationError:
                    errors[key] = "Select an active option."
    if errors:
        raise ValidationError({"custom_field_values": errors})
    return updates, [key for key in old if key not in definitions] if changed else []


def save_fields(issue, updates, retired):
    current = IssueFieldValue.objects.filter(issue=issue, retired_at__isnull=True)
    if not updates and not retired:
        return
    actor = get_current_user()
    old_values = issue_field_values(issue)
    changes = {**dict.fromkeys(retired), **updates}
    definitions = IssueFieldDefinition.objects.filter(project_id=issue.project_id, pk__in=changes)
    timestamp = timezone.now()
    if actor and actor.is_authenticated:
        IssueActivity.objects.bulk_create(
            [
                IssueActivity(
                    issue=issue,
                    project_id=issue.project_id,
                    workspace_id=issue.workspace_id,
                    actor=actor,
                    verb="updated",
                    field="custom_field",
                    comment=definition.name,
                    new_identifier=definition.pk,
                    old_value=json.dumps(old_values.get(str(definition.pk)), ensure_ascii=False),
                    new_value=json.dumps(changes[str(definition.pk)], ensure_ascii=False),
                    epoch=timestamp.timestamp(),
                )
                for definition in definitions
                if old_values.get(str(definition.pk)) != changes[str(definition.pk)]
            ]
        )
    if retired:
        current.filter(definition_id__in=retired).update(retired_at=timezone.now())
    for definition_id, value in updates.items():
        if value is None:
            current.filter(definition_id=definition_id).update(retired_at=timezone.now())
        else:
            current.update_or_create(
                issue=issue, definition_id=definition_id, defaults={"value": value, "project_id": issue.project_id}
            )
    if hasattr(issue, "current_field_values"):
        del issue.current_field_values


def validate_work_item(project, issue, attrs, values=None, *, incomplete=False, promoting=False):
    issue_type = resolve_type(project, issue, attrs, incomplete=incomplete, promoting=promoting)
    validate_parent(project, issue, issue_type, attrs, incomplete=incomplete, promoting=promoting)
    return prepare_fields(project, issue, issue_type, attrs, values, incomplete=incomplete, promoting=promoting)


class WorkItemTypeWriteMixin:
    def _incomplete(self, attrs, instance=None):
        state = attrs.get("state", instance.state if instance is not None else None)
        return (
            attrs.get("is_draft", instance.is_draft if instance is not None else False)
            or (state is not None and state.group == StateGroup.TRIAGE.value)
            or (state is None and self.context.get("allow_triage_state", False))
        )

    @transaction.atomic
    def create(self, validated_data):
        project = lock_project(self.context["project_id"])
        values = validated_data.pop("custom_field_values", None)
        updates, retired = validate_work_item(
            project, None, validated_data, values, incomplete=self._incomplete(validated_data)
        )
        issue = self.create_work_item(validated_data)
        save_fields(issue, updates, retired)
        return issue

    @transaction.atomic
    def update(self, instance, validated_data):
        project = lock_project(instance.project_id)
        instance.refresh_from_db()
        values = validated_data.pop("custom_field_values", None)
        promoting = (
            instance.state is not None
            and instance.state.group == StateGroup.TRIAGE.value
            and not self._incomplete(validated_data, instance)
        )
        updates, retired = validate_work_item(
            project,
            instance,
            validated_data,
            values,
            incomplete=self._incomplete(validated_data, instance),
            promoting=promoting,
        )
        issue = self.update_work_item(instance, validated_data)
        save_fields(issue, updates, retired)
        return issue

    def update_work_item(self, instance, attrs):
        return super().update(instance, attrs)


def promote_intake_work_item(issue_id, project_id, default_state):
    project = lock_project(project_id)
    issue = Issue.objects.get(pk=issue_id, project=project)
    attrs = {}
    updates, retired = validate_work_item(project, issue, attrs, promoting=True)
    if "type" in attrs:
        issue.type = attrs["type"]
    issue.state = default_state
    issue.save()
    save_fields(issue, updates, retired)


def attach_issue_field_values(rows):
    rows = list(rows)
    values_by_issue = {}
    for issue_id, definition_id, value in IssueFieldValue.objects.filter(
        issue_id__in={row["id"] for row in rows}, retired_at__isnull=True
    ).values_list("issue_id", "definition_id", "value"):
        values_by_issue.setdefault(issue_id, {})[str(definition_id)] = value
    for row in rows:
        row["custom_field_values"] = values_by_issue.get(row["id"], {})
    return rows
