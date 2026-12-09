# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from uuid import NAMESPACE_URL, uuid5

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError

from plane.bgtasks.copy_s3_object import extract_asset_ids, replace_asset_ids
from plane.db.models import FileAsset, Page, PageTemplate, Project, ProjectMember, ProjectPage, Workspace
from plane.db.models.project import ROLE
from plane.settings.storage import S3Storage
from plane.utils.path_validator import sanitize_filename
from plane.utils.workspace_wiki import next_wiki_page_order, wiki_memberships, wiki_page_collection

# Plane's document editor stores uploaded image IDs in the src attribute.
ASSET_TAG = "image-component"


def project_template_memberships(user, workspace_id, project_id, *, admin=False):
    roles = (ROLE.ADMIN.value,) if admin else (ROLE.ADMIN.value, ROLE.MEMBER.value)
    return ProjectMember.objects.filter(
        member=user,
        is_active=True,
        workspace_id=workspace_id,
        project_id=project_id,
        role__in=roles,
        project__archived_at__isnull=True,
        project__deleted_at__isnull=True,
    )


def template_accessible(user, workspace_id, template_id, *, admin=False):
    template = PageTemplate.objects.filter(pk=template_id, workspace_id=workspace_id).first()
    if template is None:
        return False
    if template.project_id:
        return project_template_memberships(user, workspace_id, template.project_id, admin=admin).exists()
    memberships = wiki_memberships(user).filter(workspace_id=workspace_id)
    if admin:
        memberships = memberships.filter(role=ROLE.ADMIN.value)
    return memberships.exists()


def template_assets(template, html):
    asset_ids = set(extract_asset_ids(html, ASSET_TAG))
    assets = list(
        FileAsset.objects.filter(
            page_template=template,
            workspace_id=template.workspace_id,
            id__in=asset_ids,
            is_uploaded=True,
            is_deleted=False,
        )
    )
    if len(assets) != len(asset_ids):
        raise ValidationError({"description_html": "The template contains an unavailable attachment."})
    return assets


class InstantiatePageSerializer(serializers.Serializer):
    template_id = serializers.UUIDField()
    request_id = serializers.UUIDField()
    name = serializers.CharField(required=False, allow_blank=True)
    access = serializers.ChoiceField(choices=Page.ACCESS_CHOICES, default=Page.PUBLIC_ACCESS)
    collection_id = serializers.UUIDField(required=False, allow_null=True)


class TemplateCopyUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Could not copy the template attachment. Retry this page creation."


class TemplateRequestConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The page creation request has already been used."


def copy_template_assets(page, project, template, assets):
    if not assets:
        return template.description_html

    storage = S3Storage()
    replacements = []
    object_keys = []
    try:
        for original in assets:
            asset_id = uuid5(page.id, str(original.id))
            filename = sanitize_filename(original.attributes.get("name")) or "attachment"
            destination_key = f"{page.workspace_id}/{asset_id.hex}-{filename}"
            object_keys.append(destination_key)
            if not storage.copy_object(original.asset.name, destination_key):
                raise TemplateCopyUnavailable()
            FileAsset.objects.create(
                id=asset_id,
                workspace_id=page.workspace_id,
                page=page,
                project=project,
                asset=destination_key,
                attributes=original.attributes,
                size=original.size,
                entity_type=FileAsset.EntityTypeContext.PAGE_DESCRIPTION,
                is_uploaded=True,
                storage_metadata=original.storage_metadata,
            )
            replacements.append({"old_asset_id": str(original.id), "new_asset_id": str(asset_id)})
    except Exception:
        storage.delete_files(object_keys)
        raise
    return replace_asset_ids(template.description_html, ASSET_TAG, replacements)


@transaction.atomic
def instantiate_page_template(user, workspace_id, payload, project_id=None):
    serializer = InstantiatePageSerializer(data=payload)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    page_id = uuid5(NAMESPACE_URL, f"plane:page-template:{workspace_id}:{project_id}:{user.id}:{data['request_id']}")

    # Serializes retries and collection changes. Insert nothing visible until storage copies succeed.
    if project_id:
        project = get_object_or_404(Project.objects.select_for_update(), pk=project_id, workspace_id=workspace_id)
    else:
        Workspace.objects.select_for_update().get(pk=workspace_id)
        project = None

    existing = Page.all_objects.filter(pk=page_id).first()
    if existing is not None:
        if existing.deleted_at or existing.created_from_template_id != data["template_id"]:
            raise TemplateRequestConflict()
        return existing, False

    templates = PageTemplate.objects.select_for_update().filter(workspace_id=workspace_id)
    template = get_object_or_404(
        templates, Q(project_id__isnull=True) | Q(project_id=project_id), pk=data["template_id"]
    )
    assets = template_assets(template, template.description_html)
    collection = None if project else wiki_page_collection(workspace_id, data["access"], data.get("collection_id"))
    page = Page.objects.create(
        id=page_id,
        workspace_id=workspace_id,
        owned_by=user,
        name=data.get("name") or template.name,
        access=data["access"],
        is_workspace_wiki=project is None,
        wiki_collection=collection,
        sort_order=next_wiki_page_order(collection) if collection else Page.DEFAULT_SORT_ORDER,
        created_from_template=template,
    )
    page.description_html = copy_template_assets(page, project, template, assets)
    page.save(update_fields=["description_html", "description_stripped"])
    if project:
        ProjectPage.objects.create(project=project, workspace_id=workspace_id, page=page)
    return page, True
