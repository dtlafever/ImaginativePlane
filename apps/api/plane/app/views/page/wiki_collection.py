# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.db import transaction
from django.db.models import F, Max
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import Page, WikiCollection, Workspace
from plane.db.models.project import ROLE
from plane.utils.workspace_wiki import (
    can_manage_wiki_page,
    general_wiki_collection,
    next_wiki_page_order,
    visible_wiki_pages,
    wiki_memberships,
    wiki_page_collection,
)


class WikiCollectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = WikiCollection
        fields = ("id", "name", "is_general", "position")
        read_only_fields = ("is_general", "position")


class ReorderWikiCollectionsSerializer(serializers.Serializer):
    collection_ids = serializers.ListField(child=serializers.UUIDField())


class MoveWikiPageSerializer(serializers.Serializer):
    collection_id = serializers.UUIDField()


def collection_workspace(user, slug, *, admin=False):
    membership = get_object_or_404(wiki_memberships(user), workspace__slug=slug)
    if admin and membership.role != ROLE.ADMIN.value:
        raise PermissionDenied()
    return membership


class WikiCollectionsEndpoint(BaseAPIView):
    def get(self, request, slug):
        membership = collection_workspace(request.user, slug)
        general_wiki_collection(membership.workspace_id)
        collections = WikiCollection.objects.filter(workspace_id=membership.workspace_id)
        return Response(WikiCollectionSerializer(collections, many=True).data)

    @transaction.atomic
    def post(self, request, slug):
        membership = collection_workspace(request.user, slug, admin=True)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        general_wiki_collection(membership.workspace_id)
        serializer = WikiCollectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        last_position = WikiCollection.objects.filter(workspace_id=membership.workspace_id).aggregate(
            last=Max("position")
        )["last"]
        serializer.save(workspace_id=membership.workspace_id, position=last_position + 1)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def put(self, request, slug):
        membership = collection_workspace(request.user, slug, admin=True)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        serializer = ReorderWikiCollectionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["collection_ids"]
        collections = WikiCollection.objects.filter(workspace_id=membership.workspace_id, is_general=False)
        if sorted(ids) != sorted(collections.values_list("id", flat=True)):
            raise ValidationError({"collection_ids": "Provide every collection except General exactly once."})
        for position, collection_id in enumerate(ids, start=1):
            collections.filter(pk=collection_id).update(position=position)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WikiCollectionEndpoint(BaseAPIView):
    @transaction.atomic
    def patch(self, request, slug, collection_id):
        membership = collection_workspace(request.user, slug, admin=True)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        collection = get_object_or_404(WikiCollection, workspace_id=membership.workspace_id, pk=collection_id)
        if collection.is_general:
            raise ValidationError({"collection": "General cannot be renamed."})
        serializer = WikiCollectionSerializer(collection, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, slug, collection_id):
        membership = collection_workspace(request.user, slug, admin=True)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        collection = get_object_or_404(WikiCollection, workspace_id=membership.workspace_id, pk=collection_id)
        if collection.is_general:
            raise ValidationError({"collection": "General cannot be deleted."})
        general = general_wiki_collection(membership.workspace_id)
        collection.pages.filter(
            workspace_id=membership.workspace_id, is_workspace_wiki=True, access=Page.PUBLIC_ACCESS
        ).update(wiki_collection=general, sort_order=F("sort_order") + next_wiki_page_order(general))
        collection.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WikiPageCollectionEndpoint(BaseAPIView):
    @transaction.atomic
    def put(self, request, slug, page_id):
        membership = collection_workspace(request.user, slug)
        Workspace.objects.select_for_update().get(pk=membership.workspace_id)
        page = get_object_or_404(
            visible_wiki_pages(request.user, workspace_id=membership.workspace_id).select_for_update(of=("self",)),
            pk=page_id,
        )
        if not can_manage_wiki_page(page, membership):
            raise PermissionDenied()
        serializer = MoveWikiPageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        collection = wiki_page_collection(
            membership.workspace_id, page.access, serializer.validated_data["collection_id"]
        )
        if page.wiki_collection_id != collection.pk:
            Page.objects.filter(pk=page.id).update(
                wiki_collection=collection, sort_order=next_wiki_page_order(collection)
            )
        return Response(status=status.HTTP_204_NO_CONTENT)
