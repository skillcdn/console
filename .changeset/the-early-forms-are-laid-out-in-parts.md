---
"@skillcdn/console": patch
---

The default console's early pages are laid out in sections built from the parts; nothing they do changed. A task's form, new and in place of its page, gives what the task is first, then its status, its people, its dates and what it is related to, each under a title, in a pane under the task's head; the reviewer's field says what a reviewer does, and the console's refusal of one takes the hint's place. A decision's form, a goal's and a project's are in titled sections the same way, and the categories of a workspace and the way to add one are each a pane under its title. `TaskForm`, `DecisionForm`, `GoalForm` and `ProjectForm` render their fields in titled `sc-form-part` sections; the fields, their order and what they send are as before. A section title's line now runs up to what stands beside it (`sc-section-head`), as it runs to the end of a section that has nothing beside its title.
