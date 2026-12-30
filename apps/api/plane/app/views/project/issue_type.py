# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response

from plane.app.permissions import ProjectEntityPermission, ProjectAdminPermission, visible_issue_q
from plane.app.views.base import BaseAPIView
from plane.db.models import (
    Issue,
    IssueFieldDefinition,
    IssueFieldOption,
    IssueFieldValue,
    IssueType,
    Project,
    ProjectIssueType,
)
from plane.utils.work_item_types import enable_project_types, fields_for_type, issue_field_values, project_types


class TypeSettingsSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()


class TypeSerializer(serializers.Serializer):
    id = serializers.UUIDField(source="issue_type_id", read_only=True)
    name = serializers.CharField(max_length=255)
    description = serializers.CharField(allow_blank=True, required=False)
    is_active = serializers.BooleanField(required=False)
    is_default = serializers.BooleanField(required=False)
    is_epic = serializers.BooleanField(read_only=True)

    def to_representation(self, instance):
        issue_type = instance.issue_type
        return {
            "id": issue_type.pk,
            "name": instance.name_override or issue_type.name,
            "description": instance.description_override
            if instance.description_override is not None
            else issue_type.description,
            "is_active": instance.is_active and issue_type.is_active,
            "is_default": instance.is_default,
            "is_epic": issue_type.is_epic,
        }


class FieldOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = IssueFieldOption
        fields = ("id", "name", "position", "is_active")


class FieldDefinitionSerializer(serializers.ModelSerializer):
    options = FieldOptionSerializer(many=True, read_only=True)
    type_ids = serializers.ListField(child=serializers.UUIDField(), required=False)

    class Meta:
        model = IssueFieldDefinition
        fields = ("id", "name", "kind", "is_required", "is_active", "position", "type_ids", "options")

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["type_ids"] = [link.issue_type_id for link in instance.types.all()]
        return data

    def validate(self, attrs):
        project = self.context["project"]
        if self.instance and "kind" in attrs and attrs["kind"] != self.instance.kind:
            raise serializers.ValidationError({"kind": "The value type of an existing field cannot be changed."})
        if "type_ids" in attrs:
            requested_ids = set(attrs["type_ids"])
            links = list(project_types(project).filter(issue_type_id__in=requested_ids))
            if len(links) != len(requested_ids):
                raise serializers.ValidationError({"type_ids": "Select work item types in this project."})
            if self.instance and self.instance.values.exists():
                removed = self.instance.types.exclude(pk__in=[link.pk for link in links])
                if removed.exists():
                    raise serializers.ValidationError(
                        {"type_ids": "Archive the field to preserve its existing values."}
                    )
            attrs["type_ids"] = links
        return attrs

    def create(self, validated_data):
        links = validated_data.pop("type_ids", [])
        field = super().create(validated_data)
        field.types.set(links)
        return field

    def update(self, instance, validated_data):
        links = validated_data.pop("type_ids", None)
        field = super().update(instance, validated_data)
        if links is not None:
            field.types.set(links)
        return field


class ProjectTypeSettingsBase(BaseAPIView):
    def get_permissions(self):
        permission = ProjectEntityPermission if self.request.method == "GET" else ProjectAdminPermission
        return [permission()]

    @staticmethod
    def get_project(slug, project_id, *, lock=False):
        projects = Project.objects.select_for_update(no_key=True) if lock else Project.objects
        return get_object_or_404(projects, pk=project_id, workspace__slug=slug)


class ProjectIssueTypesEndpoint(ProjectTypeSettingsBase):
    def get(self, request, slug, project_id):
        return self.settings_response(self.get_project(slug, project_id))

    @staticmethod
    def settings_response(project):
        return Response(
            {
                "enabled": project.is_issue_type_enabled,
                "types": TypeSerializer(
                    project_types(project).order_by("-is_default", "issue_type__name"), many=True
                ).data,
                "fields": FieldDefinitionSerializer(
                    IssueFieldDefinition.objects.filter(project=project).prefetch_related("types", "options"), many=True
                ).data,
            }
        )

    @transaction.atomic
    def patch(self, request, slug, project_id):
        project = self.get_project(slug, project_id, lock=True)
        serializer = TypeSettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data["enabled"]:
            enable_project_types(project)
        elif project.is_issue_type_enabled:
            project.is_issue_type_enabled = False
            project.save(update_fields=["is_issue_type_enabled"])
        return self.settings_response(project)

    @transaction.atomic
    def post(self, request, slug, project_id):
        project = self.get_project(slug, project_id, lock=True)
        if not project.is_issue_type_enabled:
            raise serializers.ValidationError({"enabled": "Enable work item types first."})
        serializer = TypeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        issue_type = IssueType.objects.create(
            workspace_id=project.workspace_id,
            name=serializer.validated_data["name"],
            description=serializer.validated_data.get("description", ""),
        )
        link = ProjectIssueType.objects.create(project=project, issue_type=issue_type)
        return Response(TypeSerializer(link).data, status=status.HTTP_201_CREATED)


class ProjectIssueTypeEndpoint(ProjectTypeSettingsBase):
    @transaction.atomic
    def patch(self, request, slug, project_id, type_id):
        project = self.get_project(slug, project_id, lock=True)
        link = get_object_or_404(project_types(project), issue_type_id=type_id)
        serializer = TypeSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        active = data.get("is_active", link.is_active)
        default = data.get("is_default", link.is_default)
        if link.is_default and not default:
            raise serializers.ValidationError({"is_default": "Select another default work item type first."})
        if default and (not active or not link.issue_type.is_active):
            raise serializers.ValidationError({"is_active": "The default work item type must remain active."})
        if default:
            project_types(project).exclude(pk=link.pk).filter(is_default=True).update(is_default=False)
        link.name_override = data.get("name", link.name_override)
        link.description_override = data.get("description", link.description_override)
        link.is_default = default
        link.is_active = active
        link.save(update_fields=["name_override", "description_override", "is_default", "is_active", "updated_at"])
        return Response(TypeSerializer(link).data)


class ProjectIssueFieldsEndpoint(ProjectTypeSettingsBase):
    @transaction.atomic
    def post(self, request, slug, project_id):
        project = self.get_project(slug, project_id, lock=True)
        serializer = FieldDefinitionSerializer(data=request.data, context={"project": project})
        serializer.is_valid(raise_exception=True)
        serializer.save(project=project)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def patch(self, request, slug, project_id, field_id):
        project = self.get_project(slug, project_id, lock=True)
        field = get_object_or_404(IssueFieldDefinition.objects, project=project, pk=field_id)
        serializer = FieldDefinitionSerializer(field, data=request.data, partial=True, context={"project": project})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class ProjectIssueFieldOptionsEndpoint(ProjectTypeSettingsBase):
    @transaction.atomic
    def post(self, request, slug, project_id, field_id):
        project = self.get_project(slug, project_id, lock=True)
        field = get_object_or_404(
            IssueFieldDefinition.objects, project=project, pk=field_id, kind=IssueFieldDefinition.Kind.SINGLE_SELECT
        )
        serializer = FieldOptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=project, definition=field)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def patch(self, request, slug, project_id, field_id, option_id):
        project = self.get_project(slug, project_id, lock=True)
        option = get_object_or_404(IssueFieldOption.objects, project=project, definition_id=field_id, pk=option_id)
        serializer = FieldOptionSerializer(option, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class WorkItemTypeDetailEndpoint(BaseAPIView):
    permission_classes = [ProjectEntityPermission]

    def get(self, request, slug, project_id, issue_id):
        issue = get_object_or_404(
            Issue.objects.filter(visible_issue_q(request.user)).select_related("project", "type"),
            project_id=project_id,
            workspace__slug=slug,
            pk=issue_id,
        )
        type_id = request.query_params.get("type_id")
        result = {
            "retired_values": list(
                IssueFieldValue.objects.filter(issue=issue, retired_at__isnull=False)
                .order_by("-retired_at", "id")
                .values("definition_id", "value", "retired_at")
            )
        }
        if type_id is not None:
            type_id = serializers.UUIDField().run_validation(type_id)
            get_object_or_404(
                project_types(issue.project), issue_type_id=type_id, is_active=True, issue_type__is_active=True
            )
            fields = fields_for_type(issue.project, type_id)
            destination = {str(field.pk): field for field in fields}
            current = issue_field_values(issue)
            result["preserved_values"] = {key: value for key, value in current.items() if key in destination}
            result["retiring_values"] = {key: value for key, value in current.items() if key not in destination}
        elif issue.type and issue.type.is_epic:
            counts = (
                Issue.issue_objects.filter(visible_issue_q(request.user), parent=issue, project_id=project_id)
                .order_by()
                .values("state__group")
                .annotate(count=Count("pk", distinct=True))
            )
            result["child_counts"] = {row["state__group"]: row["count"] for row in counts}
        return Response(result)
