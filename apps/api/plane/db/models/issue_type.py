# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Django imports
from django.db import models
from django.db.models import Q

# Module imports
from .project import ProjectBaseModel
from .base import BaseModel


class IssueType(BaseModel):
    workspace = models.ForeignKey("db.Workspace", related_name="issue_types", on_delete=models.CASCADE)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    logo_props = models.JSONField(default=dict)
    is_epic = models.BooleanField(default=False)
    is_default = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    level = models.FloatField(default=0)
    external_source = models.CharField(max_length=255, null=True, blank=True)
    external_id = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        verbose_name = "Issue Type"
        verbose_name_plural = "Issue Types"
        db_table = "issue_types"

    def __str__(self):
        return self.name


class ProjectIssueType(ProjectBaseModel):
    issue_type = models.ForeignKey("db.IssueType", related_name="project_issue_types", on_delete=models.CASCADE)
    level = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    name_override = models.CharField(max_length=255, blank=True)
    description_override = models.TextField(null=True, blank=True)
    is_default = models.BooleanField(default=False)

    class Meta:
        unique_together = ["project", "issue_type", "deleted_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["project", "issue_type"],
                condition=Q(deleted_at__isnull=True),
                name="project_issue_type_unique_project_issue_type_when_deleted_at_null",
            )
        ]
        verbose_name = "Project Issue Type"
        verbose_name_plural = "Project Issue Types"
        db_table = "project_issue_types"
        ordering = ("project", "issue_type")

    def __str__(self):
        return f"{self.project} - {self.issue_type}"


class IssueFieldDefinition(ProjectBaseModel):
    class Kind(models.TextChoices):
        TEXT = "text"
        NUMBER = "number"
        DATE = "date"
        CHECKBOX = "checkbox"
        SINGLE_SELECT = "single_select"

    name = models.CharField(max_length=255)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    is_required = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    position = models.PositiveIntegerField(default=0)
    types = models.ManyToManyField(ProjectIssueType, related_name="field_definitions")

    class Meta:
        db_table = "issue_field_definitions"
        ordering = ("position", "id")


class IssueFieldOption(ProjectBaseModel):
    definition = models.ForeignKey(IssueFieldDefinition, on_delete=models.CASCADE, related_name="options")
    name = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "issue_field_options"
        ordering = ("position", "id")


class IssueFieldValue(ProjectBaseModel):
    issue = models.ForeignKey("db.Issue", on_delete=models.CASCADE, related_name="field_values")
    definition = models.ForeignKey(IssueFieldDefinition, on_delete=models.CASCADE, related_name="values")
    value = models.JSONField()
    retired_at = models.DateTimeField(null=True)

    class Meta:
        db_table = "issue_field_values"
        constraints = [
            models.UniqueConstraint(
                fields=["issue", "definition"],
                condition=Q(retired_at__isnull=True, deleted_at__isnull=True),
                name="issue_field_value_current_unique",
            )
        ]
