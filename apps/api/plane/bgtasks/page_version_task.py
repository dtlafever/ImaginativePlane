# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Python imports
import json


# Third party imports
from celery import shared_task

# Django imports
from django.utils import timezone

# Module imports
from plane.db.models import Page, PageVersion
from plane.utils.exception_logger import log_exception

PAGE_VERSION_TASK_TIMEOUT = 600

def save_page_version(page, user_id):
    page_version = PageVersion.objects.filter(page=page).order_by("-last_saved_at").first()
    content = {
        "description_html": page.description_html,
        "description_binary": page.description_binary,
        "description_json": page.description_json,
        "description_stripped": page.description_stripped,
    }
    if (
        page_version
        and str(page_version.owned_by_id) == str(user_id)
        and (timezone.now() - page_version.last_saved_at).total_seconds() <= PAGE_VERSION_TASK_TIMEOUT
    ):
        for field, value in content.items():
            setattr(page_version, field, value)
        page_version.save(update_fields=[*content, "updated_at"])
    else:
        PageVersion.objects.create(
            page=page, workspace_id=page.workspace_id, owned_by_id=user_id, **content
        )

    versions = PageVersion.objects.filter(page=page)
    if versions.count() > 20:
        versions.order_by("last_saved_at").first().delete()


@shared_task
def track_page_version(page_id, existing_instance, user_id):
    try:
        page = Page.objects.get(id=page_id)
        previous = json.loads(existing_instance) if existing_instance is not None else {}
        if previous.get("description_html") != page.description_html:
            save_page_version(page, user_id)
    except Page.DoesNotExist:
        return
    except Exception as e:
        log_exception(e)
