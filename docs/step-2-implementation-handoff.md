# Step 2 implementation handoff

The feature checkout starts at fork `preview` commit `df1d5754233e7af4c5dfd5c46028e6d60d1cf086`. The comparison used local `upstream/preview` commit `90f1e75e07af0efb1556374d7a6aeb6f24cf802f`. The upstream references were compared without merging them into the feature checkout.

## Project types and epics

Enable the feature in **Project settings → Work item type**. Enabling locks the project while provisioning Task and Epic and selecting a default. Type names and archival are local to the project link. An archived type remains available for display and filtering on existing items. An existing item with a null type displays **Unspecified** and keeps its original database value, ID, history, and parent.

The app work-item and public work-item serializers share type, parent, and field validation. The same rules apply to ordinary creation and updates, bulk sub-item reassignment, draft promotion, and intake acceptance. Quick add and duplication use the ordinary create endpoint. Spaces and public intake can capture an incomplete item in triage. No existing cross-project work-item transfer endpoint was found. Cycle transfer stays within its current project.

## Custom fields

Fields are project-scoped and attach to one or more types by stable definition ID. Option renames and archival preserve option IDs. Supported value types are text, number, date, checkbox, and single select. Numbers, booleans, empty strings, and null are distinct. Clearing a value stores its prior value in field history. Converting an item keeps values for shared fields and moves incompatible values to the same history. Existing items can receive unrelated updates after an administrator adds a required field.

The web create and detail views expose typed values. Project spreadsheets display active custom fields and sort on their headers. Project views can save type filters, type grouping, and exact custom field filters. Work-item activity records field changes. Exports include the type label and a stable, ordered list of field IDs, labels, raw values, and select option labels.

## Work-item template integration

Use the existing app create route, `POST /api/workspaces/{slug}/projects/{projectId}/issues/`. The public route is `POST /api/v1/workspaces/{slug}/projects/{projectId}/work-items/`. Both accept the same type and custom field payload.

```json
{
  "name": "Investigate staging timeouts",
  "type_id": "681e07f6-fdab-4f5a-93c2-04aeb96acb21",
  "custom_field_values": {
    "c434228f-2daf-42b7-8813-dd9b22c7377f": "71126249-7a36-45af-ad54-9a7620f4675f"
  }
}
```

Omit `type_id` to use the current project default on ordinary creation. An ordinary item in an enabled project requires an available type when a type is explicitly assigned. Use `parent_id` on app writes and `parent` on public API writes. The custom field object is a patch keyed by definition UUID. Use an ISO calendar date, a JSON number or boolean, a string, or a single-select option UUID as appropriate. Use null to clear an optional value.

Resolve template defaults using the destination project's current types, fields, and options. Treat missing IDs, cross-project IDs, archived types or options, and fields absent from the destination type as stale and allow replacement before creation. The normal creation route revalidates those references and required values when it writes the item.

The app settings endpoint is `GET /api/workspaces/{slug}/projects/{projectId}/issue-types/`. The app conversion preview is `GET /api/workspaces/{slug}/projects/{projectId}/issues/{issueId}/type-details/?type_id={destinationTypeId}`. Saved filter keys use `type_id__exact` or `customproperty_{definitionId}__exact`. Custom field sorting uses `custom_field:{definitionId}` with an optional leading minus for descending order.

## Migrations and verification

Migrations `0129_project_work_item_types_and_fields` and `0130_draft_work_item_custom_fields` were generated with the migration lockfile. A Docker PostgreSQL rehearsal applied the Wiki baseline through `0128_page_templates`, seeded a Wiki page, page template, legacy issue hierarchy, and work-item activity, then applied the new migrations and verified the records. The Django migration drift check reported no changes.

The focused Docker run passed 34 tests, including concurrent enablement, app and public work-item writes, guest visibility, typed draft and intake promotion, saved filters after an option rename, export, and the existing page-template contracts. The full `pnpm check` passed all 56 tasks. The browser UI has not been exercised end to end.
