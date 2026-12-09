# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import PageTemplate, Project
from plane.db.models.project import ROLE
from plane.utils.content_validator import validate_html_content
from plane.utils.page_templates import project_template_memberships, template_assets
from plane.utils.workspace_wiki import wiki_memberships


class PageTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageTemplate
        fields = ("id", "name", "description_html", "project")
        read_only_fields = ("project",)

    def validate_description_html(self, value):
        valid, error, sanitized = validate_html_content(value)
        if not valid:
            raise serializers.ValidationError(error)
        return sanitized if sanitized is not None else value


def template_scope(user, slug, project_id, *, admin=False):
    if project_id:
        project = get_object_or_404(Project.objects, pk=project_id, workspace__slug=slug)
        if not project_template_memberships(user, project.workspace_id, project_id, admin=admin).exists():
            raise PermissionDenied()
        return project.workspace_id
    membership = get_object_or_404(wiki_memberships(user), workspace__slug=slug)
    if admin and membership.role != ROLE.ADMIN.value:
        raise PermissionDenied()
    return membership.workspace_id


class PageTemplatesEndpoint(BaseAPIView):
    def get(self, request, slug, project_id=None):
        workspace_id = template_scope(request.user, slug, project_id)
        templates = PageTemplate.objects.filter(
            Q(project_id__isnull=True) | Q(project_id=project_id), workspace_id=workspace_id
        ).values("id", "name", "project_id")
        return Response(list(templates))

    def post(self, request, slug, project_id=None):
        workspace_id = template_scope(request.user, slug, project_id, admin=True)
        serializer = PageTemplateSerializer(data={"name": request.data.get("name")})
        serializer.is_valid(raise_exception=True)
        serializer.save(workspace_id=workspace_id, project_id=project_id)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PageTemplateEndpoint(BaseAPIView):
    def get(self, request, slug, template_id, project_id=None):
        workspace_id = template_scope(request.user, slug, project_id)
        template = get_object_or_404(
            PageTemplate.objects, workspace_id=workspace_id, project_id=project_id, pk=template_id
        )
        return Response(PageTemplateSerializer(template).data)

    @transaction.atomic
    def patch(self, request, slug, template_id, project_id=None):
        workspace_id = template_scope(request.user, slug, project_id, admin=True)
        template = get_object_or_404(
            PageTemplate.objects.select_for_update(), workspace_id=workspace_id, project_id=project_id, pk=template_id
        )
        serializer = PageTemplateSerializer(template, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if "description_html" in serializer.validated_data:
            template_assets(template, serializer.validated_data["description_html"])
        serializer.save()
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, slug, template_id, project_id=None):
        workspace_id = template_scope(request.user, slug, project_id, admin=True)
        template = get_object_or_404(
            PageTemplate.objects.select_for_update(), workspace_id=workspace_id, project_id=project_id, pk=template_id
        )
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
