---
"@skillcdn/console": patch
---

An agent account's manager can be changed on the People page. The field showed the manager with a press that cleared it, and the console refuses an account with no manager (`person.manager_required`), so the press ended on that refusal and the field to choose another in never opened.

- **`Picker` takes `required`**: where something is always chosen, the press on it opens the field in its place and saves nothing. Choosing another saves it; Escape, or moving on, puts back what stood, and choosing what stands already saves nothing. Its button is labelled "Change" (`common.change` in the language packs, "변경" in Korean), where a value that may be none keeps "Remove". The keyboard goes on from the button after a choice or Escape.
- **`PeopleList`** sets it for an agent account's manager, and the field names the manager that stays unless another is chosen. A person's manager, which may be nobody, clears as before.
- **`AgentAccountForm`** sets it for the manager an account is made with, so that the form is never left with none.
