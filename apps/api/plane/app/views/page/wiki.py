# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers import PageBinaryUpdateSerializer, PageVersionDetailSerializer, PageVersionSerializer
from plane.app.views.base import BaseAPIView
from plane.bgtasks.page_version_task import save_page_version
from plane.db.models import Page, PageVersion, Workspace
from plane.utils.page_templates import instantiate_page_template
from plane.utils.workspace_wiki import (
    can_manage_wiki_page,
    next_wiki_page_order,
    visible_wiki_pages,
    wiki_memberships,
    wiki_page_collection,
)


class WikiPageSerializer(serializers.ModelSerializer):
    can_manage = serializers.SerializerMethodField()
    collection_id = serializers.UUIDField(source="wiki_collection_id", required=False, allow_null=True)

    class Meta:
        model = Page
        fields = (
            "id",
            "name",
            "owned_by",
            "access",
            "workspace",
            "description_html",
            "is_locked",
            "archived_at",
            "logo_props",
            "view_props",
            "can_manage",
            "created_at",
            "updated_at",
            "collection_id",
        )
        read_only_fields = ("owned_by", "workspace", "description_html", "is_locked", "archived_at")

    def get_can_manage(self, page):
        return can_manage_wiki_page(page, self.context["membership"])


class WikiPageEndpoint(BaseAPIView):
    def get(self, request, slug, page_id=None):
        membership = get_object_or_404(wiki_memberships(request.user), workspace__slug=slug)
        pages = visible_wiki_pages(request.user, workspace_id=membership.workspace_id).defer("description_binary")
        if page_id is None:
            # The list and the detail use the same permission policy. Keep document bodies out of the list.
            result = WikiPageSerializer(
                pages.defer("description_html").order_by("sort_order", "created_at").iterator(),
                many=True,
                context={"membership": membership},
            )
            result.child.fields.pop("description_html")
        else:
            result = WikiPageSerializer(get_object_or_404(pages, pk=page_id), context={"membership": membership})
        return Response(result.data)

    @transaction.atomic
    def post(self, request, slug):
        membership = get_object_or_404(wiki_memberships(request.user), workspace__slug=slug)
        if "template_id" in request.data:
            page, created = instantiate_page_template(request.user, membership.workspace_id, request.data)
            return Response(
                WikiPageSerializer(page, context={"membership": membership}).data,
                status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
            )
        serializer = WikiPageSerializer(data=request.data, context={"membership": membership})
        serializer.is_valid(raise_exception=True)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        collection = wiki_page_collection(
            membership.workspace_id,
            serializer.validated_data.get("access", Page.PUBLIC_ACCESS),
            serializer.validated_data.get("wiki_collection_id"),
        )
        serializer.save(
            workspace_id=membership.workspace_id,
            owned_by=request.user,
            is_workspace_wiki=True,
            wiki_collection_id=collection.pk if collection else None,
            sort_order=next_wiki_page_order(collection) if collection else Page.DEFAULT_SORT_ORDER,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def patch(self, request, slug, page_id):
        membership = get_object_or_404(wiki_memberships(request.user), workspace__slug=slug)
        page = get_object_or_404(
            visible_wiki_pages(request.user, workspace_id=membership.workspace_id).select_for_update(of=("self",)),
            pk=page_id,
        )
        if page.is_locked or page.archived_at:
            raise PermissionDenied("This page is read-only.")
        serializer = WikiPageSerializer(page, data=request.data, partial=True, context={"membership": membership})
        # Select visibility when creating a page. Updating content must not change who can receive live updates.
        serializer.fields["access"].read_only = True
        serializer.fields["collection_id"].read_only = True
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, slug, page_id):
        membership = get_object_or_404(wiki_memberships(request.user), workspace__slug=slug)
        page = get_object_or_404(
            visible_wiki_pages(request.user, workspace_id=membership.workspace_id).select_for_update(of=("self",)),
            pk=page_id,
        )
        if not can_manage_wiki_page(page, membership):
            raise PermissionDenied()
        page.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WikiPageStateEndpoint(BaseAPIView):
    @transaction.atomic
    def post(self, request, slug, page_id, action):
        membership = get_object_or_404(wiki_memberships(request.user), workspace__slug=slug)
        page = get_object_or_404(
            visible_wiki_pages(request.user, workspace_id=membership.workspace_id).select_for_update(of=("self",)),
            pk=page_id,
        )
        if not can_manage_wiki_page(page, membership):
            raise PermissionDenied()
        if action in ("lock", "unlock"):
            page.is_locked = action == "lock"
            page.save(update_fields=["is_locked", "updated_at", "updated_by"])
        else:
            page.archived_at = timezone.localdate() if action == "archive" else None
            page.save(update_fields=["archived_at", "updated_at", "updated_by"])
        return Response(WikiPageSerializer(page, context={"membership": membership}).data)


class WikiPageDescriptionEndpoint(BaseAPIView):
    def get(self, request, slug, page_id):
        page = get_object_or_404(visible_wiki_pages(request.user, workspace__slug=slug), pk=page_id)
        return HttpResponse(bytes(page.description_binary or b""), content_type="application/octet-stream")

    @transaction.atomic
    def patch(self, request, slug, page_id):
        # Serialize content writes and recheck current membership even for an already-connected live client.
        page = get_object_or_404(
            visible_wiki_pages(request.user, workspace__slug=slug).select_for_update(of=("self",)), pk=page_id
        )
        if page.is_locked or page.archived_at:
            raise PermissionDenied("This page is read-only.")
        old_html = page.description_html
        serializer = PageBinaryUpdateSerializer(page, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        if old_html != page.description_html:
            save_page_version(page, request.user.id)
        return Response({"message": "Updated successfully"})


class WikiPageVersionEndpoint(BaseAPIView):
    def get(self, request, slug, page_id, pk=None):
        page = get_object_or_404(visible_wiki_pages(request.user, workspace__slug=slug), pk=page_id)
        versions = PageVersion.objects.filter(page=page, workspace_id=page.workspace_id)
        if pk is not None:
            return Response(PageVersionDetailSerializer(get_object_or_404(versions, pk=pk)).data)
        return Response(PageVersionSerializer(versions, many=True).data)
