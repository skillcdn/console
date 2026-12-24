---
"@skillcdn/console": patch
---

Breaking: `settings.services.problems.spelling` of a language pack holds the words of a value a service does not take by the field it is in (`organization`, `account`, `workspace`, `server`, `group`, `host`, `form`), and is no longer a function of the field's label.
A pack of your own says there what each may be; the words stand right under the field, whose label is over it.
