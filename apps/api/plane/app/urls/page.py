# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path


from plane.app.views import (
    PageViewSet,
    PageFavoriteViewSet,
    PagesDescriptionViewSet,
    PageVersionEndpoint,
    PageDuplicateEndpoint,
    PageLiveAccessEndpoint,
)

from plane.app.views.page.template import PageTemplateEndpoint, PageTemplatesEndpoint
from plane.app.views.page.wiki import (
    WikiPageDescriptionEndpoint,
    WikiPageEndpoint,
    WikiPageStateEndpoint,
    WikiPageVersionEndpoint,
)

from plane.app.views.page.wiki_collection import (
    WikiCollectionEndpoint,
    WikiCollectionsEndpoint,
    WikiPageCollectionEndpoint,
)

urlpatterns = [
    path("workspaces/<str:slug>/page-templates/", PageTemplatesEndpoint.as_view(), name="workspace-page-templates"),
    path(
        "workspaces/<str:slug>/page-templates/<uuid:template_id>/",
        PageTemplateEndpoint.as_view(),
        name="workspace-page-template",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/page-templates/",
        PageTemplatesEndpoint.as_view(),
        name="project-page-templates",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/page-templates/<uuid:template_id>/",
        PageTemplateEndpoint.as_view(),
        name="project-page-template",
    ),
    path("workspaces/<str:slug>/wiki/collections/", WikiCollectionsEndpoint.as_view(), name="wiki-collections"),
    path(
        "workspaces/<str:slug>/wiki/collections/<uuid:collection_id>/",
        WikiCollectionEndpoint.as_view(),
        name="wiki-collection",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/<uuid:page_id>/collection/",
        WikiPageCollectionEndpoint.as_view(),
        name="wiki-page-collection",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/",
        WikiPageEndpoint.as_view(http_method_names=["get", "post", "head", "options"]),
        name="wiki-pages",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/<uuid:page_id>/",
        WikiPageEndpoint.as_view(http_method_names=["get", "patch", "delete", "head", "options"]),
        name="wiki-page",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/<uuid:page_id>/description/",
        WikiPageDescriptionEndpoint.as_view(),
        name="wiki-page-description",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/<uuid:page_id>/versions/",
        WikiPageVersionEndpoint.as_view(),
        name="wiki-page-versions",
    ),
    path(
        "workspaces/<str:slug>/wiki/pages/<uuid:page_id>/versions/<uuid:pk>/",
        WikiPageVersionEndpoint.as_view(),
        name="wiki-page-version",
    ),
    *[
        path(
            f"workspaces/<str:slug>/wiki/pages/<uuid:page_id>/{action}/",
            WikiPageStateEndpoint.as_view(),
            {"action": action},
            name=f"wiki-page-{action}",
        )
        for action in ("lock", "unlock", "archive", "restore")
    ],
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages-summary/",
        PageViewSet.as_view({"get": "summary"}),
        name="project-pages-summary",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/",
        PageViewSet.as_view({"get": "list", "post": "create"}),
        name="project-pages",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/",
        PageViewSet.as_view({"get": "retrieve", "patch": "partial_update", "delete": "destroy"}),
        name="project-pages",
    ),
    # favorite pages
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/favorite-pages/<uuid:page_id>/",
        PageFavoriteViewSet.as_view({"post": "create", "delete": "destroy"}),
        name="user-favorite-pages",
    ),
    # archived pages
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/archive/",
        PageViewSet.as_view({"post": "archive", "delete": "unarchive"}),
        name="project-page-archive-unarchive",
    ),
    # lock and unlock
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/lock/",
        PageViewSet.as_view({"post": "lock", "delete": "unlock"}),
        name="project-pages-lock-unlock",
    ),
    # private and public page
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/access/",
        PageViewSet.as_view({"post": "access"}),
        name="project-pages-access",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/description/",
        PagesDescriptionViewSet.as_view({"get": "retrieve", "patch": "partial_update"}),
        name="page-description",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/versions/",
        PageVersionEndpoint.as_view(),
        name="page-versions",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/versions/<uuid:pk>/",
        PageVersionEndpoint.as_view(),
        name="page-versions",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/pages/<uuid:page_id>/duplicate/",
        PageDuplicateEndpoint.as_view(),
        name="page-duplicate",
    ),
    # live server per-connection access check
    path(
        "workspaces/<str:slug>/pages/<uuid:page_id>/live-access/",
        PageLiveAccessEndpoint.as_view(),
        name="page-live-access",
    ),
]
