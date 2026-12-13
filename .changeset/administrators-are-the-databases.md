---
"@skillcdn/console": patch
---

Breaking: `ADMINS` is given up. Who administers a console is kept in its database, on the People page, and the first administrator is made with the image's new role `admin`: `admin grant <login>`, run once where the database is reachable, as `migrate` is (`docker compose run --rm --no-deps api admin grant <login>` on the smallest install). `admin revoke <login>` and `admin list` go with it. A console that set `ADMINS` keeps its administrators: those who signed in hold the role already, and the logins nobody has signed in with are made administrators at their first sign-in, once; the `api` then warns at every start until the line is taken out. A sign-in no longer makes an administrator of a login the configuration names, so a role changed on the People page stays changed. `install.sh --admins` and `--github-app` make the first administrator this way after the console is up.
