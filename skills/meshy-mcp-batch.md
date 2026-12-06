---
name: meshy-mcp-batch
description: Run a planned props batch through the Meshy MCP tools with a credit cap, download the same day, then ingest the models into the catalogue.
triggers: [batch generate props, meshy batch, generate assets with meshy, meshy mcp batch, run props batch, meshy credits, ingest meshy downloads]
needs: [Meshy MCP server connected (meshy-mcp-setup), Node 22+]
outputs: [assets/_incoming/meshy/meshy_output/, assets/props/models/*.glb, assets/props/catalog.json]
model: sonnet
cost: medium
capabilities: [props.plan, props.ingest, props.validate, meshy.verify]
---
# meshy-mcp-batch

## When to use
A `props.plan` batch file exists and its credit total has been approved; you now spend credits through the Meshy MCP server and bring the models back.

## Steps
1. `meshy_check_balance` (free): stop if the balance is below the batch `credits.total`.
2. For each prop in `batch-<n>.json`, in order, call each step's `tool` with its `args`, replacing `{{<step>.task_id}}` with the id that step returned; poll `meshy_get_task_status` (free) until SUCCEEDED before the next step.
3. The download step (`meshy_download_model` with `task_id` = resize and `parent_task_id` = generate) saves `model.glb` in the generate folder under `meshy_output/`.
4. Record `results.<id> = {"rootTaskId": "<generate id>", "taskIds": {"resize": "<id>"}}` in the batch file after each download.
5. `props.ingest {catalog, dir:"assets/_incoming/meshy", batch, plan:"<your Meshy plan>"}`, then `props.validate` and `props.sheet`.
6. When `meshy.mcp-intake` is available (feature branch), use it for non-prop models; props go through `props.ingest` so they keep catalogue ids.

## Gotchas
- Every spending tool stays under `permissions.ask`; approval of the plan's total is not approval of a second batch.
- Track spent credits as you go and stop before `credits.maxCredits`; a failed step may be retried once within the 30% allowance.
- Meshy keeps outputs about 3 days: download and ingest the same day.
- `meshy_image_to_3d` needs an absolute `file_path`; the batch stores it project-relative.
- Do not download intermediate stages into the same folder unless you need them; the resize output is the one ingest wants.

## Verification
Every batch prop is `imported` (or listed in `skipped` with a reason), `props.validate` is ok, and `meshy.verify` passes on any GLB you doubt.
