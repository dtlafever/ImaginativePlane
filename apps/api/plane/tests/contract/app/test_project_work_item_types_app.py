# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import json
from types import SimpleNamespace
from zipfile import ZipFile
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.db import close_old_connections, transaction
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from plane.db.models import (
    APIToken,
    DraftIssue,
    ExporterHistory,
    Intake,
    IntakeIssue,
    Issue,
    IssueActivity,
    IssueFieldValue,
    Project,
    ProjectIssueType,
    ProjectMember,
    State,
    WorkspaceMember,
)
from plane.tests.factories import UserFactory
from plane.bgtasks.export_task import issue_export_task
from plane.utils.work_item_types import enable_project_types, lock_project, normalize_field_value


def create_project(workspace, user, identifier):
    project = Project.objects.create(name=identifier, identifier=identifier, workspace=workspace)
    ProjectMember.objects.create(project=project, member=user, role=20)
    State.objects.create(name="Todo", group="unstarted", project=project, default=True)
    return project


def project_url(project):
    return f"/api/workspaces/{project.workspace.slug}/projects/{project.pk}/"


@pytest.fixture
def typed_project(session_client, workspace, create_user):
    project = create_project(workspace, create_user, "TYP")
    legacy_parent = Issue.objects.create(project=project, name="Legacy task")
    legacy_child = Issue.objects.create(project=project, name="Legacy subtask", parent=legacy_parent)
    url = f"{project_url(project)}issue-types/"
    first = session_client.patch(url, {"enabled": True}, format="json")
    assert first.status_code == 200, first.data
    assert session_client.patch(url, {"enabled": True}, format="json").data == first.data
    legacy_child.refresh_from_db()
    assert legacy_child.type_id is None
    assert legacy_child.parent_id == legacy_parent.pk
    return project, {item["name"]: str(item["id"]) for item in first.data["types"]}, legacy_parent


@pytest.mark.unit
def test_field_values_distinguish_empty_false_and_zero():
    assert normalize_field_value(SimpleNamespace(kind="checkbox"), False) is False
    assert normalize_field_value(SimpleNamespace(kind="number"), 0) == 0
    assert normalize_field_value(SimpleNamespace(kind="text"), "") == ""
    assert normalize_field_value(SimpleNamespace(kind="number"), None) is None
    with pytest.raises(ValidationError):
        normalize_field_value(SimpleNamespace(kind="number"), False)
    with pytest.raises(ValidationError):
        normalize_field_value(SimpleNamespace(kind="date"), "2026-02-30")


@pytest.mark.contract
@pytest.mark.django_db(transaction=True)
def test_concurrent_enablement_has_one_default(workspace, create_user):
    project = create_project(workspace, create_user, "CNCR")

    def enable():
        close_old_connections()
        try:
            with transaction.atomic():
                enable_project_types(lock_project(project.pk))
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda _: enable(), range(2)))
    links = ProjectIssueType.objects.filter(project=project)
    assert links.count() == 2
    assert links.filter(is_default=True, issue_type__name="Task").count() == 1
    assert links.filter(issue_type__is_epic=True).count() == 1


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize("public", [False, True])
def test_type_and_parent_validation_through_normal_writes(session_client, create_user, typed_project, public):
    project, types, legacy = typed_project
    if public:
        token = APIToken.objects.create(user=create_user, label="Type tests", token="work-item-type-test-key")
        client = APIClient()
        client.credentials(HTTP_X_API_KEY=token.token)
        url = f"/api/v1/workspaces/{project.workspace.slug}/projects/{project.pk}/work-items/"
        parent_key = "parent"
    else:
        client = session_client
        url = f"{project_url(project)}issues/"
        parent_key = "parent_id"

    module = "plane.api.views.issue" if public else "plane.app.views.issue.base"
    with (
        patch(f"{module}.issue_activity"),
        patch(f"{module}.model_activity"),
        patch(f"{module}.issue_description_version_task", create=True),
    ):
        epic = client.post(url, {"name": "An Epic", "type_id": types["Epic"]}, format="json")
        assert epic.status_code == 201, epic.data
        task = client.post(url, {"name": "A Task", parent_key: str(epic.data["id"])}, format="json")
        assert task.status_code == 201, task.data
        assert str(task.data["type_id"]) == types["Task"]
        nested = client.post(url, {"name": "Subtask", parent_key: str(task.data["id"])}, format="json")
        assert nested.status_code == 201, nested.data
        assert (
            client.post(
                url,
                {
                    "name": "Invalid Epic",
                    "type_id": types["Epic"],
                    parent_key: str(task.data["id"]),
                },
                format="json",
            ).status_code
            == 400
        )
        assert client.post(url, {"name": "Bad type", "type_id": str(uuid4())}, format="json").status_code == 400
        assert client.post(url, {"name": "Null type", "type_id": None}, format="json").status_code == 400
        assert (
            client.patch(f"{url}{epic.data['id']}/", {parent_key: str(task.data["id"])}, format="json").status_code
            == 400
        )
        assert client.patch(f"{url}{legacy.pk}/", {"name": "Renamed"}, format="json").status_code in (200, 204)
        legacy.refresh_from_db()
        assert legacy.type_id is None


@pytest.mark.contract
@pytest.mark.django_db
def test_assign_type_and_save_single_select_on_existing_untyped_task(session_client, typed_project):
    project, types, issue = typed_project
    project_path = project_url(project)
    field = session_client.post(
        f"{project_path}issue-fields/",
        {"name": "Severity", "kind": "single_select", "is_required": True, "type_ids": [types["Task"]]},
        format="json",
    )
    assert field.status_code == 201, field.data
    field_id = str(field.data["id"])
    option = session_client.post(f"{project_path}issue-fields/{field_id}/options/", {"name": "High"}, format="json")
    assert option.status_code == 201, option.data
    values = {field_id: str(option.data["id"])}
    issue_url = f"{project_path}issues/{issue.pk}/"
    initial = session_client.get(issue_url)
    assert initial.status_code == 200, initial.data
    assert initial.data["type_id"] is None
    assert initial.data["custom_field_values"] == {}

    preview = session_client.get(f"{issue_url}type-details/?type_id={types['Task']}")
    assert preview.status_code == 200, preview.data
    assert preview.data["retiring_values"] == {}

    updated = session_client.patch(issue_url, {"type_id": types["Task"], "custom_field_values": values}, format="json")
    assert updated.status_code == 204, updated.data
    reloaded = session_client.get(issue_url)
    assert reloaded.status_code == 200, reloaded.data
    assert str(reloaded.data["type_id"]) == types["Task"]
    assert reloaded.data["custom_field_values"] == values


@pytest.mark.contract
@pytest.mark.django_db
def test_custom_fields_round_trip_and_retire(session_client, typed_project):
    project, types, _ = typed_project
    project_path = project_url(project)
    type_url = f"{project_path}issue-types/"
    bug = session_client.post(type_url, {"name": "Bug"}, format="json")
    assert bug.status_code == 201, bug.data
    bug_id = str(bug.data["id"])
    field_url = f"{project_path}issue-fields/"
    field = session_client.post(
        field_url,
        {
            "name": "Severity",
            "kind": "single_select",
            "is_required": True,
            "type_ids": [bug_id],
        },
        format="json",
    )
    assert field.status_code == 201, field.data
    field_id = str(field.data["id"])
    option_url = f"{field_url}{field_id}/options/"
    option = session_client.post(option_url, {"name": "High"}, format="json")
    assert option.status_code == 201, option.data
    option_id = str(option.data["id"])
    url = f"{project_path}issues/"
    saved_filter = {f"customproperty_{field_id}__exact": option_id}
    view = session_client.post(
        f"{project_path}views/",
        {
            "name": "Critical bugs",
            "rich_filters": saved_filter,
            "display_filters": {"order_by": f"custom_field:{field_id}"},
        },
        format="json",
    )
    assert view.status_code == 201, view.data
    with (
        patch("plane.app.views.issue.base.issue_activity"),
        patch("plane.app.views.issue.base.model_activity"),
        patch("plane.app.views.issue.base.issue_description_version_task"),
        patch("plane.app.views.issue.base.recent_visited_task"),
    ):
        payload = {"name": "Bug report", "type_id": bug_id}
        assert session_client.post(url, payload, format="json").status_code == 400
        assert (
            session_client.post(
                url,
                {
                    **payload,
                    "custom_field_values": {field_id: False},
                },
                format="json",
            ).status_code
            == 400
        )
        response = session_client.post(
            url,
            {
                **payload,
                "custom_field_values": {field_id: option_id},
            },
            format="json",
        )
        assert response.status_code == 201, response.data
        issue_id = str(response.data["id"])
        assert response.data["custom_field_values"] == {field_id: option_id}
        assert session_client.patch(f"{option_url}{option_id}/", {"name": "Critical"}, format="json").status_code == 200
        with patch("plane.app.views.view.base.recent_visited_task"):
            saved = session_client.get(f"{project_path}views/{view.data['id']}/")
        assert saved.data["rich_filters"] == saved_filter
        listing = session_client.get(
            url,
            {
                "filters": json.dumps(saved.data["rich_filters"]),
                "order_by": saved.data["display_filters"]["order_by"],
            },
        )
        assert listing.status_code == 200, listing.data
        assert [str(item["id"]) for item in listing.data["results"]] == [issue_id]
        assert IssueActivity.objects.filter(issue_id=issue_id, field="custom_field", new_identifier=field_id).exists()
        export = ExporterHistory.objects.create(
            workspace=project.workspace,
            initiated_by_id=Issue.objects.get(pk=issue_id).created_by_id,
            provider="json",
            token=uuid4(),
            status="queued",
        )
        with patch("plane.bgtasks.export_task.upload_to_s3") as upload:
            issue_export_task(
                "json", project.workspace_id, [str(project.pk)], str(export.token), False, project.workspace.slug
            )
        with ZipFile(upload.call_args.args[0]) as archive:
            data = json.loads(archive.read(archive.namelist()[0]))
        exported_bug = next(item for item in data if item["name"] == "Bug report")
        assert exported_bug["work_item_type"] == "Bug"
        assert exported_bug["custom_fields"] == [
            {"id": field_id, "name": "Severity", "value": option_id, "option": "Critical"}
        ]
        preview = session_client.get(f"{url}{issue_id}/type-details/", {"type_id": types["Task"]})
        assert preview.status_code == 200, preview.data
        assert preview.data["retiring_values"] == {field_id: option_id}
        response = session_client.patch(f"{url}{issue_id}/", {"type_id": types["Task"]}, format="json")
        assert response.status_code == 204, response.data

    row = IssueFieldValue.objects.get(issue_id=issue_id, definition_id=field_id)
    assert row.retired_at is not None
    assert row.value == option_id


@pytest.mark.contract
@pytest.mark.django_db
def test_epic_visibility_archival_and_type_grouping(session_client, typed_project, create_user):
    project, types, _ = typed_project
    project.guest_view_all_features = False
    project.save(update_fields=["guest_view_all_features"])
    guest = UserFactory()
    WorkspaceMember.objects.create(workspace=project.workspace, member=guest, role=5)
    ProjectMember.objects.create(project=project, member=guest, role=5)
    guest_client = APIClient()
    guest_client.force_authenticate(guest)
    epic_type_id = types["Epic"]
    epic = Issue(project=project, name="Epic", type_id=epic_type_id)
    epic.save(created_by_id=guest.id)
    completed = State.objects.create(project=project, name="Done", group="completed")
    Issue(project=project, name="Visible", parent=epic, type_id=types["Task"], state=completed).save(
        created_by_id=guest.id
    )
    Issue(project=project, name="Hidden", parent=epic, type_id=types["Task"]).save(created_by_id=create_user.id)

    project_path = project_url(project)
    type_url = f"{project_path}issue-types/"
    details = f"{project_path}issues/{epic.pk}/type-details/"
    assert guest_client.get(details).data["child_counts"] == {"completed": 1}
    assert session_client.get(details).data["child_counts"] == {"completed": 1, "unstarted": 1}
    assert guest_client.patch(type_url, {"enabled": False}, format="json").status_code == 403
    assert session_client.patch(f"{type_url}{types['Task']}/", {"is_active": False}, format="json").status_code == 400
    assert session_client.patch(f"{type_url}{epic_type_id}/", {"is_active": False}, format="json").status_code == 200

    foreign = create_project(project.workspace, create_user, "FOREIGN")
    foreign_types = session_client.patch(f"{project_url(foreign)}issue-types/", {"enabled": True}, format="json").data[
        "types"
    ]
    foreign_type = next(str(type_["id"]) for type_ in foreign_types if type_["is_epic"])

    with patch("plane.app.views.issue.base.recent_visited_task"):
        grouped = session_client.get(
            f"{project_path}issues/",
            {
                "group_by": "type_id",
                "filters": json.dumps({"type_id__exact": epic_type_id}),
            },
        )
        assert grouped.status_code == 200, grouped.data
        assert str(grouped.data["results"][epic_type_id]["results"][0]["id"]) == str(epic.pk)
        for requested_type in (epic_type_id, foreign_type):
            assert (
                session_client.post(
                    f"{project_path}issues/",
                    {
                        "name": "Unavailable type",
                        "type_id": requested_type,
                    },
                    format="json",
                ).status_code
                == 400
            )
    epic.refresh_from_db()
    assert str(epic.type_id) == epic_type_id


@pytest.fixture
def required_checkbox(session_client, typed_project):
    project, types, _ = typed_project
    result = session_client.post(
        f"{project_url(project)}issue-fields/",
        {"name": "Reviewed", "kind": "checkbox", "is_required": True, "type_ids": [types["Task"]]},
        format="json",
    )
    assert result.status_code == 201, result.data
    return project, types["Task"], str(result.data["id"])


@pytest.mark.contract
@pytest.mark.django_db
def test_title_only_creation_and_unchecked_checkbox_value(session_client, required_checkbox):
    project, task_id, field_id = required_checkbox
    project_path = project_url(project)
    issues_url = f"{project_path}issues/"

    missing_value = session_client.post(issues_url, {"name": "Quick add task"}, format="json")
    assert missing_value.status_code == 400, missing_value.data
    assert field_id in missing_value.data["custom_field_values"]

    unchecked = session_client.post(
        issues_url,
        {"name": "Quick add task", "custom_field_values": {field_id: False}},
        format="json",
    )
    assert unchecked.status_code == 201, unchecked.data
    assert str(unchecked.data["type_id"]) == task_id
    assert unchecked.data["custom_field_values"] == {field_id: False}

    optional = session_client.patch(f"{project_path}issue-fields/{field_id}/", {"is_required": False}, format="json")
    assert optional.status_code == 200, optional.data
    title_only = session_client.post(issues_url, {"name": "Title only"}, format="json")
    assert title_only.status_code == 201, title_only.data
    assert str(title_only.data["type_id"]) == task_id
    assert title_only.data["custom_field_values"] == {}


@pytest.mark.contract
@pytest.mark.django_db
def test_draft_promotion_validates_current_required_fields(session_client, required_checkbox):
    project, task_id, field_id = required_checkbox
    workspace_path = f"/api/workspaces/{project.workspace.slug}"
    drafts = f"{workspace_path}/draft-issues/"
    draft = session_client.post(
        drafts,
        {
            "name": "Draft with no review yet",
            "project_id": str(project.pk),
            "type_id": task_id,
        },
        format="json",
    )
    assert draft.status_code == 201, draft.data
    draft_id = str(draft.data["id"])
    promote = f"{workspace_path}/draft-to-issue/{draft_id}/"
    assert session_client.post(promote, {"name": "Promoted task"}, format="json").status_code == 400
    assert DraftIssue.objects.filter(pk=draft_id).exists()
    draft = session_client.patch(f"{drafts}{draft_id}/", {"custom_field_values": {field_id: False}}, format="json")
    assert draft.status_code in (200, 204), draft.data
    with patch("plane.app.views.workspace.draft.issue_activity"), patch("plane.db.mixins.soft_delete_related_objects"):
        promoted = session_client.post(promote, {"name": "Promoted task"}, format="json")
    assert promoted.status_code == 201, promoted.data
    issue = Issue.objects.get(project=project, name="Promoted task")
    assert str(issue.type_id) == task_id
    assert IssueFieldValue.objects.get(issue=issue, definition_id=field_id).value is False
    assert not DraftIssue.objects.filter(pk=draft_id).exists()


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize("public", [False, True])
def test_intake_acceptance_is_atomic_with_required_fields(session_client, create_user, required_checkbox, public):
    project, task_id, field_id = required_checkbox
    triage = State.objects.create(project=project, name="Triage", group="triage")
    intake = Intake.objects.create(project=project, name="Queue", is_default=True)
    issue = Issue.objects.create(project=project, name="Submitted", state=triage, type_id=task_id)
    submitted = IntakeIssue.objects.create(project=project, issue=issue, intake=intake)
    if public:
        token = APIToken.objects.create(user=create_user, label="Intake type tests", token="typed-intake-test-key")
        client = APIClient()
        client.credentials(HTTP_X_API_KEY=token.token)
        url = f"/api/v1/workspaces/{project.workspace.slug}/projects/{project.pk}/intake-issues/{issue.pk}/"
    else:
        client = session_client
        url = f"{project_url(project)}intake-issues/{issue.pk}/"
    module = "plane.api.views.intake" if public else "plane.app.views.intake.base"
    with patch(f"{module}.issue_activity"), patch(f"{module}.issue_description_version_task", create=True):
        rejected = client.patch(url, {"status": 1, "issue": {"name": "Incomplete"}}, format="json")
        assert rejected.status_code == 400, rejected.data
        submitted.refresh_from_db()
        issue.refresh_from_db()
        assert submitted.status == -2
        assert issue.state_id == triage.pk and issue.name == "Submitted"
        accepted = client.patch(url, {"status": 1, "issue": {"custom_field_values": {field_id: False}}}, format="json")
        assert accepted.status_code == 200, accepted.data
    submitted.refresh_from_db()
    issue.refresh_from_db()
    assert submitted.status == 1
    assert issue.state.group == "unstarted"
    assert IssueFieldValue.objects.get(issue=issue, definition_id=field_id).value is False
