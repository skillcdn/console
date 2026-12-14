---
"@skillcdn/console": patch
---

Breaking: a project's pages no longer read every decision ever raised in it. Opening any page of a project read the whole record, five hundred decisions a request up to ten thousand, each with its context, and read it again after each event. The pages now hold the decisions that wait for their answer; the decisions page reads its record twenty to a page, as its pages are turned, and a decision's page reads an answered one by itself (ADR-0271). `GET /api/v1/projects/<key>/decisions` answers `total`, how many the listing holds over all its pages, and `open=false` keeps only the answered ones, which answered every decision before. `useConsoleData` answers in `decisions` the decisions that wait: a page of your own that showed the answered ones reads them with the client, `client.project(key).decisions({ open: false, limit, offset })`. `DecisionList` takes the record a page at a time as `record`, and `DecisionLog` a page of it with `total`.
